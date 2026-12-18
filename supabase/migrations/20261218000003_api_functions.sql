-- Saath Chalo: API (Postgres functions called with supabase.rpc(...))
-- All writes go through these functions. Errors are raised with a readable
-- message that the frontend can show directly (error.message).
set search_path = public, extensions;

-- ---------------------------------------------------------------------------
-- Internal helpers
-- ---------------------------------------------------------------------------
create or replace function public._me()
returns public.profiles
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
declare
  me public.profiles;
begin
  select * into me from public.profiles where id = auth.uid();
  if me.id is null then
    raise exception 'Please sign in first';
  end if;
  return me;
end;
$$;

create or replace function public._pt(p_lat float8, p_lng float8)
returns geometry
language plpgsql
immutable
set search_path = public, extensions
as $$
begin
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'Invalid coordinates';
  end if;
  return ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326);
end;
$$;

create or replace function public._latlng(g geography)
returns jsonb
language sql
immutable
set search_path = public, extensions
as $$
  select case when g is null then null
              else jsonb_build_object('lat', ST_Y(g::geometry), 'lng', ST_X(g::geometry)) end;
$$;

-- ---------------------------------------------------------------------------
-- Profile
-- ---------------------------------------------------------------------------
-- Gender can be set once (if it was not given in signup metadata).
create or replace function public.set_gender(p_gender public.gender_t)
returns public.profiles
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  me public.profiles := public._me();
begin
  if me.gender is not null then
    raise exception 'Gender is already set. Contact support to change it.';
  end if;
  update public.profiles set gender = p_gender where id = me.id returning * into me;
  return me;
end;
$$;

-- Women-only mode: when on, the database hides every trip driven by a man.
create or replace function public.set_women_only_mode(p_enabled boolean)
returns public.profiles
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  me public.profiles := public._me();
begin
  if p_enabled and me.gender is distinct from 'female' then
    raise exception 'Women-only mode is available to female riders only';
  end if;
  update public.profiles set women_only_mode = p_enabled where id = me.id returning * into me;
  return me;
end;
$$;

-- ---------------------------------------------------------------------------
-- Driver: post a trip
-- p_route is a GeoJSON LineString, e.g. the `geometry` of an OSRM route
-- (use the `route` Edge Function, or OSRM with geometries=geojson).
-- ---------------------------------------------------------------------------
create or replace function public.create_trip(
  p_origin_label     text,
  p_dest_label       text,
  p_route            jsonb,
  p_depart_at        timestamptz,
  p_seats            int,
  p_route_distance_m int default null,
  p_route_duration_s int default null,
  p_vehicle_type     public.vehicle_t default 'car',
  p_vehicle_desc     text default null,
  p_women_only       boolean default false
)
returns public.trips
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  me   public.profiles := public._me();
  geom geometry;
  t    public.trips;
begin
  if not me.verified then
    raise exception 'Verify your email or phone before offering rides';
  end if;
  if p_women_only and me.gender is distinct from 'female' then
    raise exception 'Only female drivers can post women-only trips';
  end if;
  if p_vehicle_type = 'bike' and p_seats <> 1 then
    raise exception 'A bike can carry 1 rider';
  end if;
  if p_seats is null or p_seats not between 1 and 6 then
    raise exception 'Seats must be between 1 and 6';
  end if;
  if p_depart_at is null or p_depart_at < now() - interval '10 minutes' then
    raise exception 'Departure time is in the past';
  end if;

  begin
    geom := ST_SetSRID(ST_GeomFromGeoJSON(p_route::text), 4326);
  exception when others then
    raise exception 'Route must be a GeoJSON LineString';
  end;
  if GeometryType(geom) <> 'LINESTRING' or ST_NPoints(geom) < 2 then
    raise exception 'Route must be a GeoJSON LineString';
  end if;

  insert into public.trips (
    driver_id, driver_gender, origin_label, dest_label, origin, destination, route,
    route_distance_m, route_duration_s, depart_at, vehicle_type, vehicle_desc,
    seats_total, seats_available, women_only
  ) values (
    me.id, me.gender, p_origin_label, p_dest_label,
    ST_StartPoint(geom)::geography, ST_EndPoint(geom)::geography, geom::geography,
    coalesce(p_route_distance_m, round(ST_Length(geom::geography))::int), p_route_duration_s,
    p_depart_at, p_vehicle_type, p_vehicle_desc,
    p_seats, p_seats, p_women_only
  )
  returning * into t;
  return t;
end;
$$;

-- ---------------------------------------------------------------------------
-- Rider: find trips whose route passes near BOTH pickup and drop-off,
-- in the right direction (pickup before drop-off along the route).
-- SECURITY INVOKER on purpose: trips RLS (women-only rules) applies here.
-- ---------------------------------------------------------------------------
create or replace function public.match_trips(
  p_pickup_lat float8,
  p_pickup_lng float8,
  p_drop_lat   float8,
  p_drop_lng   float8,
  p_depart_at  timestamptz default now(),
  p_radius_m   int default 500,
  p_window_min int default 30
)
returns table (
  trip_id             uuid,
  driver_id           uuid,
  driver_name         text,
  driver_gender       public.gender_t,
  driver_verified     boolean,
  driver_rating       numeric,
  driver_rating_count int,
  origin_label        text,
  dest_label          text,
  depart_at           timestamptz,
  pickup_eta          timestamptz,
  vehicle_type        public.vehicle_t,
  vehicle_desc        text,
  seats_available     int,
  women_only          boolean,
  pickup_walk_m       int,
  drop_walk_m         int,
  pickup_fraction     float8,
  drop_fraction       float8,
  shared_distance_m   int,
  pickup_on_route     jsonb,
  drop_on_route       jsonb,
  route               jsonb
)
language sql
stable
set search_path = public, extensions
as $$
  with q as (
    select public._pt(p_pickup_lat, p_pickup_lng) as pu,
           public._pt(p_drop_lat,   p_drop_lng)   as dr,
           least(greatest(coalesce(p_radius_m, 500), 100),
                 (select s.max_radius_m from public.app_settings s)) as r,
           make_interval(mins => greatest(coalesce(p_window_min, 30), 0)) as w,
           coalesce(p_depart_at, now()) as at
  ),
  cand as (
    select t.*,
           ST_LineLocatePoint(t.route::geometry, q.pu) as pf,
           ST_LineLocatePoint(t.route::geometry, q.dr) as df,
           ST_Distance(t.route, q.pu::geography)        as pd,
           ST_Distance(t.route, q.dr::geography)        as dd,
           q.at
      from public.trips t, q
     where t.status = 'scheduled'
       and t.seats_available > 0
       and t.driver_id is distinct from auth.uid()
       and t.depart_at between q.at - q.w and q.at + q.w
       and ST_DWithin(t.route, q.pu::geography, q.r)
       and ST_DWithin(t.route, q.dr::geography, q.r)
  )
  select c.id, c.driver_id, p.full_name, p.gender, p.verified, p.rating_avg, p.rating_count,
         c.origin_label, c.dest_label, c.depart_at,
         c.depart_at + make_interval(secs => c.pf * coalesce(c.route_duration_s, 0)),
         c.vehicle_type, c.vehicle_desc, c.seats_available, c.women_only,
         round(c.pd)::int, round(c.dd)::int,
         c.pf, c.df,
         round((c.df - c.pf) * c.route_distance_m)::int,
         public._latlng(ST_LineInterpolatePoint(c.route::geometry, c.pf)::geography),
         public._latlng(ST_LineInterpolatePoint(c.route::geometry, c.df)::geography),
         ST_AsGeoJSON(c.route)::jsonb
    from cand c
    join public.profiles p on p.id = c.driver_id
   where c.pf < c.df
   order by c.pd + c.dd, abs(extract(epoch from c.depart_at - c.at));
$$;

-- ---------------------------------------------------------------------------
-- Rider: request a seat
-- ---------------------------------------------------------------------------
create or replace function public.request_seat(
  p_trip_id       uuid,
  p_pickup_lat    float8,
  p_pickup_lng    float8,
  p_drop_lat      float8,
  p_drop_lng      float8,
  p_pickup_label  text default 'Pickup',
  p_dropoff_label text default 'Drop-off'
)
returns public.ride_requests
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  me   public.profiles := public._me();
  t    public.trips;
  pu   geometry := public._pt(p_pickup_lat, p_pickup_lng);
  dr   geometry := public._pt(p_drop_lat, p_drop_lng);
  maxr int;
  pf   float8;
  df   float8;
  req  public.ride_requests;
begin
  if not me.verified then
    raise exception 'Verify your email or phone before requesting rides';
  end if;

  select * into t from public.trips where id = p_trip_id;
  -- same visibility rules as trips RLS (don't reveal hidden trips)
  if t.id is null
     or (t.women_only and me.gender is distinct from 'female')
     or (me.women_only_mode and t.driver_gender is distinct from 'female') then
    raise exception 'Trip not found';
  end if;
  if t.driver_id = me.id then
    raise exception 'You cannot request a seat on your own trip';
  end if;
  if t.status <> 'scheduled' then
    raise exception 'This trip is no longer taking riders';
  end if;
  if t.seats_available < 1 then
    raise exception 'This trip is full';
  end if;

  select max_radius_m into maxr from public.app_settings;
  if not ST_DWithin(t.route, pu::geography, maxr) or not ST_DWithin(t.route, dr::geography, maxr) then
    raise exception 'Your pickup or drop-off is too far from this route';
  end if;

  pf := ST_LineLocatePoint(t.route::geometry, pu);
  df := ST_LineLocatePoint(t.route::geometry, dr);
  if pf >= df then
    raise exception 'This trip is going the other way';
  end if;

  begin
    insert into public.ride_requests (
      trip_id, rider_id, pickup_label, dropoff_label, pickup, dropoff,
      pickup_fraction, drop_fraction, shared_distance_m
    ) values (
      t.id, me.id, coalesce(p_pickup_label, 'Pickup'), coalesce(p_dropoff_label, 'Drop-off'),
      pu::geography, dr::geography, pf, df, round((df - pf) * t.route_distance_m)::int
    )
    returning * into req;
  exception when unique_violation then
    raise exception 'You already have a request on this trip';
  end;
  return req;
end;
$$;

-- ---------------------------------------------------------------------------
-- Driver: accept or reject a request (atomic seat count)
-- ---------------------------------------------------------------------------
create or replace function public.respond_to_request(p_request_id uuid, p_accept boolean)
returns public.ride_requests
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  me  public.profiles := public._me();
  tid uuid;
  t   public.trips;
  req public.ride_requests;
begin
  select trip_id into tid from public.ride_requests where id = p_request_id;
  -- lock order everywhere: trip first, then request
  select * into t from public.trips where id = tid for update;
  select * into req from public.ride_requests where id = p_request_id for update;

  if req.id is null or t.driver_id <> me.id then
    raise exception 'Request not found';
  end if;
  if req.status <> 'pending' then
    raise exception 'This request was already handled';
  end if;

  if p_accept then
    if t.status <> 'scheduled' then
      raise exception 'This trip is no longer taking riders';
    end if;
    if t.seats_available < 1 then
      raise exception 'No seats left on this trip';
    end if;
    update public.trips set seats_available = seats_available - 1 where id = t.id;
    update public.ride_requests set status = 'accepted', responded_at = now()
     where id = req.id returning * into req;
  else
    update public.ride_requests set status = 'rejected', responded_at = now()
     where id = req.id returning * into req;
  end if;
  return req;
end;
$$;

-- ---------------------------------------------------------------------------
-- Rider: cancel own request (frees the seat if it was accepted)
-- ---------------------------------------------------------------------------
create or replace function public.cancel_request(p_request_id uuid)
returns public.ride_requests
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  me  public.profiles := public._me();
  tid uuid;
  t   public.trips;
  req public.ride_requests;
begin
  select trip_id into tid from public.ride_requests where id = p_request_id;
  select * into t from public.trips where id = tid for update;
  select * into req from public.ride_requests where id = p_request_id for update;

  if req.id is null or req.rider_id <> me.id then
    raise exception 'Request not found';
  end if;
  if req.status not in ('pending', 'accepted') then
    raise exception 'This request can no longer be cancelled';
  end if;

  if req.status = 'accepted' and t.status in ('scheduled', 'in_progress') then
    update public.trips set seats_available = seats_available + 1 where id = t.id;
  end if;
  update public.ride_requests set status = 'cancelled', responded_at = coalesce(responded_at, now())
   where id = req.id returning * into req;
  return req;
end;
$$;

-- ---------------------------------------------------------------------------
-- Driver: trip lifecycle
-- ---------------------------------------------------------------------------
create or replace function public._my_trip_for_update(p_trip_id uuid)
returns public.trips
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  me public.profiles := public._me();
  t  public.trips;
begin
  select * into t from public.trips where id = p_trip_id for update;
  if t.id is null or t.driver_id <> me.id then
    raise exception 'Trip not found';
  end if;
  return t;
end;
$$;

create or replace function public.start_trip(p_trip_id uuid)
returns public.trips
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  t public.trips := public._my_trip_for_update(p_trip_id);
begin
  if t.status <> 'scheduled' then
    raise exception 'Only a scheduled trip can be started';
  end if;
  -- riders still waiting for an answer are turned down
  update public.ride_requests set status = 'rejected', responded_at = now()
   where trip_id = t.id and status = 'pending';
  update public.trips
     set status = 'in_progress', started_at = now(),
         last_location = origin, last_location_at = now()
   where id = t.id returning * into t;
  return t;
end;
$$;

-- Persist the driver's position (call every ~5 s while driving, alongside the
-- Realtime broadcast). Used by the share-trip page and by complete_trip's GPS check.
create or replace function public.update_location(p_trip_id uuid, p_lat float8, p_lng float8)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  me public.profiles := public._me();
  pt geometry := public._pt(p_lat, p_lng);
begin
  update public.trips
     set last_location = pt::geography, last_location_at = now()
   where id = p_trip_id and driver_id = me.id and status = 'in_progress';
  if not found then
    raise exception 'Trip is not in progress';
  end if;
end;
$$;

-- Completes the trip and awards points. Points are only awarded when the last
-- known GPS position is within 1.5 km of the destination (basic anti-fraud).
create or replace function public.complete_trip(p_trip_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  t            public.trips := public._my_trip_for_update(p_trip_id);
  s            public.app_settings;
  gps_ok       boolean;
  r            record;
  pts          int;
  total_pts    int := 0;
  riders       int := 0;
  shared_m     bigint := 0;
  kmpl         numeric;
begin
  if t.status <> 'in_progress' then
    raise exception 'Start the trip before completing it';
  end if;
  select * into s from public.app_settings;
  kmpl := case t.vehicle_type when 'bike' then s.bike_km_per_litre else s.car_km_per_litre end;
  gps_ok := t.last_location is not null and ST_DWithin(t.last_location, t.destination, 1500);

  update public.trips set status = 'completed', completed_at = now() where id = t.id;

  for r in
    update public.ride_requests
       set status = 'completed', completed_at = now()
     where trip_id = t.id and status = 'accepted'
    returning id, shared_distance_m
  loop
    riders   := riders + 1;
    shared_m := shared_m + r.shared_distance_m;
    if gps_ok then
      pts := s.points_per_rider + round(s.points_per_km * r.shared_distance_m / 1000.0)::int;
      insert into public.points_ledger (user_id, delta, reason, request_id)
      values (t.driver_id, pts, 'Shared a free ride', r.id);
      total_pts := total_pts + pts;
    end if;
  end loop;

  if total_pts > 0 then
    update public.profiles set points = points + total_pts where id = t.driver_id;
  end if;

  return jsonb_build_object(
    'trip_id',        t.id,
    'riders',         riders,
    'km_shared',      round(shared_m / 1000.0, 1),
    'pkr_saved',      round(shared_m / 1000.0 / kmpl * s.petrol_price_pkr),
    'co2_kg_saved',   round(shared_m / 1000.0 / kmpl * s.co2_kg_per_litre, 1),
    'points_awarded', total_pts,
    'gps_verified',   gps_ok
  );
end;
$$;

create or replace function public.cancel_trip(p_trip_id uuid)
returns public.trips
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  t public.trips := public._my_trip_for_update(p_trip_id);
begin
  if t.status <> 'scheduled' then
    raise exception 'Only a scheduled trip can be cancelled';
  end if;
  update public.ride_requests set status = 'cancelled', responded_at = coalesce(responded_at, now())
   where trip_id = t.id and status in ('pending', 'accepted');
  update public.trips set status = 'cancelled', seats_available = seats_total
   where id = t.id returning * into t;
  return t;
end;
$$;

-- ---------------------------------------------------------------------------
-- Ratings (after a completed ride; rider rates driver, driver rates rider)
-- ---------------------------------------------------------------------------
create or replace function public.rate_ride(p_request_id uuid, p_stars int, p_comment text default null)
returns public.ratings
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  me     public.profiles := public._me();
  req    public.ride_requests;
  driver uuid;
  ratee  uuid;
  rt     public.ratings;
begin
  select * into req from public.ride_requests where id = p_request_id;
  select driver_id into driver from public.trips where id = req.trip_id;

  if req.id is null or me.id not in (req.rider_id, driver) then
    raise exception 'Ride not found';
  end if;
  if req.status <> 'completed' then
    raise exception 'You can rate a ride after it is completed';
  end if;
  if p_stars is null or p_stars not between 1 and 5 then
    raise exception 'Stars must be between 1 and 5';
  end if;
  ratee := case when me.id = req.rider_id then driver else req.rider_id end;

  begin
    insert into public.ratings (request_id, rater_id, ratee_id, stars, comment)
    values (req.id, me.id, ratee, p_stars, p_comment)
    returning * into rt;
  exception when unique_violation then
    raise exception 'You already rated this ride';
  end;

  update public.profiles p
     set rating_avg   = agg.avg_stars,
         rating_count = agg.n
    from (select round(avg(stars), 2) as avg_stars, count(*)::int as n
            from public.ratings where ratee_id = ratee) agg
   where p.id = ratee;
  return rt;
end;
$$;

-- ---------------------------------------------------------------------------
-- Share-trip link (works WITHOUT login: family opens /share/<token>)
-- Returns null when the token is unknown or the ride is not active/finished.
-- Live position: subscribe to Realtime broadcast channel `trip:<trip_id>`,
-- and fall back to polling this function every ~5 s.
-- ---------------------------------------------------------------------------
create or replace function public.get_shared_trip(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = public, extensions
as $$
  select jsonb_build_object(
    'trip_id',          t.id,
    'realtime_channel', 'trip:' || t.id,
    'trip_status',      t.status,
    'request_status',   r.status,
    'driver_name',      split_part(d.full_name, ' ', 1),
    'driver_verified',  d.verified,
    'driver_rating',    d.rating_avg,
    'rider_name',       split_part(rp.full_name, ' ', 1),
    'vehicle_type',     t.vehicle_type,
    'vehicle_desc',     t.vehicle_desc,
    'depart_at',        t.depart_at,
    'started_at',       t.started_at,
    'completed_at',     t.completed_at,
    'pickup_label',     r.pickup_label,
    'dropoff_label',    r.dropoff_label,
    'pickup',           public._latlng(r.pickup),
    'dropoff',          public._latlng(r.dropoff),
    'last_location',    public._latlng(t.last_location),
    'last_location_at', t.last_location_at,
    'route',            ST_AsGeoJSON(t.route)::jsonb
  )
    from public.ride_requests r
    join public.trips t     on t.id = r.trip_id
    join public.profiles d  on d.id = t.driver_id
    join public.profiles rp on rp.id = r.rider_id
   where r.share_token = p_token
     and r.status in ('accepted', 'completed');
$$;

-- ---------------------------------------------------------------------------
-- Impact panel
-- ---------------------------------------------------------------------------
-- Per completed ride: the rider did not drive alone, so the fuel for the shared
-- distance is saved. Fuel economy depends on the vehicle type of the trip.
create or replace function public._completed_rides()
returns table (request_id uuid, rider_id uuid, driver_id uuid, km numeric, litres numeric)
language sql
stable
security definer
set search_path = public, extensions
as $$
  select r.id, r.rider_id, t.driver_id,
         r.shared_distance_m / 1000.0,
         r.shared_distance_m / 1000.0
           / case t.vehicle_type when 'bike' then s.bike_km_per_litre else s.car_km_per_litre end
    from public.ride_requests r
    join public.trips t on t.id = r.trip_id
   cross join public.app_settings s
   where r.status = 'completed';
$$;

-- Whole-community numbers for the landing page / impact panel (no login needed).
create or replace function public.community_impact()
returns jsonb
language sql
stable
security definer
set search_path = public, extensions
as $$
  select jsonb_build_object(
    'rides_shared',     count(c.request_id),
    'km_shared',        round(coalesce(sum(c.km), 0), 1),
    'pkr_saved',        round(coalesce(sum(c.litres), 0) * s.petrol_price_pkr),
    'co2_kg_saved',     round(coalesce(sum(c.litres), 0) * s.co2_kg_per_litre, 1),
    'litres_saved',     round(coalesce(sum(c.litres), 0), 1),
    'car_trips_avoided', count(c.request_id),
    'active_drivers',   count(distinct c.driver_id),
    'members',          (select count(*) from public.profiles),
    'open_trips',       (select count(*) from public.trips
                          where status = 'scheduled' and depart_at > now() - interval '30 minutes'),
    'petrol_price_pkr', s.petrol_price_pkr
  )
    from public.app_settings s
    left join public._completed_rides() c on true
   group by s.petrol_price_pkr, s.co2_kg_per_litre;
$$;

-- The signed-in user's own numbers, as a rider and as a driver.
create or replace function public.my_impact()
returns jsonb
language sql
stable
security definer
set search_path = public, extensions
as $$
  with me as (select (public._me()).*),
       c as (select * from public._completed_rides())
  select jsonb_build_object(
    'points',             me.points,
    'rating',             me.rating_avg,
    'rides_taken',        (select count(*) from c where c.rider_id = me.id),
    'km_as_rider',        (select round(coalesce(sum(km), 0), 1) from c where c.rider_id = me.id),
    'pkr_saved',          (select round(coalesce(sum(litres), 0) * s.petrol_price_pkr) from c where c.rider_id = me.id),
    'riders_helped',      (select count(*) from c where c.driver_id = me.id),
    'km_shared_as_driver',(select round(coalesce(sum(km), 0), 1) from c where c.driver_id = me.id),
    'co2_kg_saved',       (select round(coalesce(sum(litres), 0) * s.co2_kg_per_litre, 1)
                             from c where c.rider_id = me.id or c.driver_id = me.id)
  )
    from me cross join public.app_settings s;
$$;

-- Top drivers by points (for a leaderboard card).
create or replace function public.leaderboard(p_limit int default 10)
returns table (user_id uuid, full_name text, points int, riders_helped bigint, verified boolean)
language sql
stable
security definer
set search_path = public, extensions
as $$
  select p.id, p.full_name, p.points,
         (select count(*) from public._completed_rides() c where c.driver_id = p.id),
         p.verified
    from public.profiles p
   where p.points > 0
   order by p.points desc, p.full_name
   limit least(greatest(coalesce(p_limit, 10), 1), 50);
$$;

-- ---------------------------------------------------------------------------
-- Execute permissions
-- ---------------------------------------------------------------------------
revoke execute on all functions in schema public from public, anon, authenticated;

-- used inside RLS policies, so the querying role needs them
grant execute on function public.is_trip_rider(uuid), public.is_trip_driver(uuid) to authenticated;

grant execute on function
  public.set_gender(public.gender_t),
  public.set_women_only_mode(boolean),
  public.create_trip(text, text, jsonb, timestamptz, int, int, int, public.vehicle_t, text, boolean),
  public.match_trips(float8, float8, float8, float8, timestamptz, int, int),
  public.request_seat(uuid, float8, float8, float8, float8, text, text),
  public.respond_to_request(uuid, boolean),
  public.cancel_request(uuid),
  public.start_trip(uuid),
  public.update_location(uuid, float8, float8),
  public.complete_trip(uuid),
  public.cancel_trip(uuid),
  public.rate_ride(uuid, int, text),
  public.my_impact(),
  public.leaderboard(int),
  -- match_trips is security invoker, so its helpers must be callable too
  public._pt(float8, float8),
  public._latlng(geography)
to authenticated;

grant execute on function public.get_shared_trip(text), public.community_impact()
  to anon, authenticated;
