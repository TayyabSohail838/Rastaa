-- Rastaa v2 API: every function the dashboard calls with supabase.rpc(...).
-- Errors carry a message that can be shown to the user as it is.
set search_path = public, extensions;

-- ---------------------------------------------------------------------------
-- Profile
-- ---------------------------------------------------------------------------
create function public.my_profile() returns jsonb
language sql stable security definer set search_path = public, extensions as $$
  select public._person(p.id) || jsonb_build_object(
    'name', p.full_name, 'gender', p.gender, 'bio', p.bio,
    'email', coalesce(u.email, ''), 'uni', coalesce(p.uni, ''),
    'emailStatus', case when p.student_verified then 'verified'
                        when public._uni_of(nullif(u.email_change, '')) is not null then 'pending' else 'none' end,
    'phone', coalesce(nullif(u.phone, ''), nullif(u.phone_change, ''), ''),
    'phoneStatus', case when p.phone_verified then 'verified' when nullif(u.phone_change, '') is not null then 'pending' else 'none' end,
    'prefs', x.prefs, 'places', x.places,
    'emergency', jsonb_build_object('name', x.emergency_name, 'phone', x.emergency_phone),
    'womenOnlyMode', p.women_only_mode, 'points', p.points)
    from public._me() p
    join auth.users u on u.id = p.id
    join public.profile_private x on x.user_id = p.id
$$;

-- Saves only the keys that are sent: name, bio, prefs, places, emergency {name, phone}.
create function public.save_profile(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  me public.profiles := public._me();
begin
  update public.profiles
     set full_name = coalesce(left(trim(p ->> 'name'), 60), full_name),
         bio = coalesce(left(trim(p ->> 'bio'), 80), bio)
   where id = me.id;
  update public.profile_private
     set prefs = coalesce(p -> 'prefs', prefs),
         places = coalesce(p -> 'places', places),
         emergency_name = coalesce(left(p #>> '{emergency,name}', 60), emergency_name),
         emergency_phone = coalesce(left(p #>> '{emergency,phone}', 30), emergency_phone)
   where user_id = me.id;
  return public.my_profile();
end;
$$;

-- ---------------------------------------------------------------------------
-- Posts
-- ---------------------------------------------------------------------------
-- Compares two posts. No row when they don't match. a..b is the shared part of the rider's road.
create function public._match(mine public.posts, theirs public.posts)
returns table (score int, a float8, b float8, gap_min int, pickup_m float8)
language sql stable security definer set search_path = public, extensions as $$
  with r as (
    select case when mine.mode = 'need' then mine.route else theirs.route end as rider,
           case when mine.mode = 'need' then theirs.route else mine.route end as driver,
           case when mine.mode = 'need' then mine.from_pt else theirs.from_pt end as start,
           case when mine.mode = 'need' then mine.seats else theirs.seats end as want,
           case when mine.mode = 'need' then public._seats_left(theirs) else public._seats_left(mine) end as free,
           round(abs(extract(epoch from public._next_at(mine) - public._next_at(theirs))) / 60)::int as gap
  )
  select round(least(0.99, (o.b - o.a) * 0.72 + greatest(0, 1 - r.gap / 90.0) * 0.28) * 100)::int,
         o.a, o.b, r.gap, ST_Distance(r.driver, r.start)
    from r cross join lateral public._overlap(r.rider, r.driver) o
   where mine.mode <> theirs.mode
     and r.gap <= mine.flex_min + theirs.flex_min + 5
     and r.want <= r.free
     and ST_DWithin(r.rider, r.driver, 350)
     and o.b - o.a >= 0.4
$$;

create function public.my_posts() returns jsonb
language sql stable security definer set search_path = public, extensions as $$
  select coalesce(jsonb_agg(public._post_json(p, true) order by p.created_at desc), '[]')
    from public.posts p where p.user_id = (select id from public._me()) and p.status <> 'deleted'
$$;

-- p is the dashboard's NewPost: { mode, from, to, time, flexMin, repeatDays, vehicle, seats, prefs, notes, route }.
-- Pass p_id to edit. People whose live post matches get a notice.
create function public.save_post(p jsonb, p_id uuid default null) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  me   public.profiles := public._me();
  old  public.posts;
  n    public.posts;
  pf   jsonb := coalesce(p -> 'prefs', '{}');
  geom geometry;
  hit  record;
begin
  if not me.verified then raise exception 'Verify your email or phone before posting'; end if;

  n.id := coalesce(p_id, gen_random_uuid());
  n.user_id := me.id;
  n.mode := p ->> 'mode';
  n.from_label := left(coalesce(p #>> '{from,label}', ''), 200);
  n.to_label := left(coalesce(p #>> '{to,label}', ''), 200);
  n.from_pt := public._pt((p #>> '{from,lat}')::float8, (p #>> '{from,lng}')::float8)::geography;
  n.to_pt := public._pt((p #>> '{to,lat}')::float8, (p #>> '{to,lng}')::float8)::geography;
  n.depart_at := (p ->> 'time')::timestamptz;
  n.flex_min := coalesce((p ->> 'flexMin')::int, 15);
  n.repeat_days := coalesce((select array_agg(distinct d::int) from jsonb_array_elements_text(
                     case when jsonb_typeof(p -> 'repeatDays') = 'array' then p -> 'repeatDays' else '[]' end) d), '{}');
  n.vehicle := case when n.mode = 'going' then (p ->> 'vehicle')::public.vehicle_t end;
  n.seats := coalesce((p ->> 'seats')::int, 1);
  n.pref_gender := coalesce(pf ->> 'gender', 'any');
  n.verified_only := coalesce((pf ->> 'verifiedOnly')::boolean, false);
  n.same_uni := n.verified_only and coalesce((pf ->> 'sameUni')::boolean, false);
  n.cost_type := coalesce(pf #>> '{cost,type}', 'free');
  n.cost_amount := case when n.cost_type = 'fixed' then (pf #>> '{cost,amount}')::int end;
  n.notes := nullif(left(trim(p ->> 'notes'), 140), '');
  n.status := 'live';
  n.created_at := now();

  if n.mode is null or n.mode not in ('need', 'going') then raise exception 'Choose whether you need a ride or are going'; end if;
  if n.mode = 'going' and n.vehicle is null then raise exception 'Choose a bike or a car'; end if;
  if n.seats not between 1 and (case when n.mode = 'need' then 3 when n.vehicle = 'bike' then 1 else 4 end) then
    raise exception 'That number of seats is not possible';
  end if;
  if n.depart_at is null or (n.depart_at < now() - interval '5 minutes' and cardinality(n.repeat_days) = 0) then
    raise exception 'That time has passed. Choose a later one.';
  end if;
  if n.depart_at > now() + interval '60 days' then raise exception 'Choose a date in the next 60 days'; end if;
  if ST_Distance(n.from_pt, n.to_pt) < 300 then raise exception 'Start and end are too close together'; end if;
  if n.cost_type = 'fixed' and coalesce(n.cost_amount, 0) not between 1 and 5000 then
    raise exception 'Enter an amount from 1 to 5000';
  end if;
  -- Limiting a ride to one gender is a safety setting, so it only works for your own gender.
  if (n.pref_gender = 'women' and me.gender is distinct from 'female')
     or (n.pref_gender = 'men' and me.gender is distinct from 'male') then
    raise exception 'You can only limit a ride to your own gender';
  end if;
  if n.same_uni and me.uni is null then raise exception 'Verify your university email first'; end if;

  if coalesce(jsonb_typeof(p -> 'route'), '') <> 'array' or jsonb_array_length(p -> 'route') not between 2 and 8000 then
    raise exception 'We could not read that route. Please try again.';
  end if;
  begin
    geom := ST_SetSRID(ST_GeomFromGeoJSON(jsonb_build_object('type', 'LineString', 'coordinates', p -> 'route')::text), 4326);
    n.route := geom::geography;
    n.distance_m := ST_Length(n.route);
  exception when others then
    raise exception 'We could not read that route. Please try again.';
  end;
  if n.distance_m < 200 or not ST_DWithin(ST_StartPoint(geom)::geography, n.from_pt, 3000)
     or not ST_DWithin(ST_EndPoint(geom)::geography, n.to_pt, 3000) then
    raise exception 'The route does not match your start and end';
  end if;

  if p_id is null then
    if (select count(*) from public.posts x where x.user_id = me.id and public._is_open(x)) >= 10 then
      raise exception 'You already have 10 live posts. Delete one first.';
    end if;
    insert into public.posts select n.*;
  else
    select * into old from public.posts where id = p_id and user_id = me.id and status <> 'deleted' for update;
    if old.id is null then raise exception 'Post not found'; end if;
    if old.mode <> n.mode then raise exception 'Make a new post to switch between riding and driving'; end if;
    if exists (select 1 from public.connections c where p_id in (c.rider_post, c.driver_post) and c.status in ('scheduled', 'live', 'done')) then
      raise exception 'This post already has a ride. Make a new post instead.';
    end if;
    if n.mode = 'going' and old.seats - public._seats_left(old) > n.seats then
      raise exception 'More seats than that are already taken';
    end if;
    update public.posts set
      from_label = n.from_label, to_label = n.to_label, from_pt = n.from_pt, to_pt = n.to_pt, route = n.route,
      distance_m = n.distance_m, depart_at = n.depart_at, flex_min = n.flex_min, repeat_days = n.repeat_days,
      vehicle = n.vehicle, seats = n.seats, pref_gender = n.pref_gender, verified_only = n.verified_only,
      same_uni = n.same_uni, cost_type = n.cost_type, cost_amount = n.cost_amount, notes = n.notes, status = 'live'
     where id = p_id;
    -- nobody agreed to the new details yet, so unanswered requests are withdrawn
    update public.connections set status = 'cancelled', updated_at = now()
     where p_id in (rider_post, driver_post) and status = 'pending';
  end if;

  select * into n from public.posts where id = n.id;
  if p_id is null then
    for hit in
      select t.user_id
        from public.posts t join public.profiles o on o.id = t.user_id
       where t.mode <> n.mode and t.status = 'live' and ST_DWithin(t.route, n.route, 350)
         and public._can_see(me, t) and public._can_see(o, n)
         and exists (select 1 from public._match(t, n))
       limit 20
    loop
      perform public._notify(hit.user_id, 'match', public._name(me.id) || ' is going your way', 'person', n.id);
    end loop;
  end if;
  return public._post_json(n, true);
end;
$$;

create function public.set_post_status(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare me public.profiles := public._me();
begin
  if p_status is null or p_status not in ('live', 'paused') then raise exception 'Unknown status'; end if;
  update public.posts set status = p_status where id = p_id and user_id = me.id and status <> 'deleted';
  if not found then raise exception 'Post not found'; end if;
end;
$$;

-- Takes the post down and withdraws unanswered requests. Agreed rides and history stay.
create function public.delete_post(p_id uuid) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare me public.profiles := public._me();
begin
  update public.posts set status = 'deleted' where id = p_id and user_id = me.id;
  if not found then raise exception 'Post not found'; end if;
  update public.connections set status = 'cancelled', updated_at = now()
   where p_id in (rider_post, driver_post) and status = 'pending';
end;
$$;

-- People on the map: Other[]. p_mode is MY mode, so 'need' shows drivers.
create function public.nearby_posts(p_mode text, p_lat float8, p_lng float8, p_km float8 default 15) returns jsonb
language sql stable security definer set search_path = public, extensions as $$
  select coalesce(jsonb_agg(x.j order by x.at), '[]')
    from (
      select jsonb_build_object('person', public._person(p.user_id), 'post', public._post_json(p, false)) as j,
             public._next_at(p) as at
        from public._me() me
        join public.posts p on p.status = 'live' and p.mode = case p_mode when 'need' then 'going' else 'need' end
       where ST_DWithin(p.route, public._pt(p_lat, p_lng)::geography, least(greatest(p_km, 1), 50) * 1000)
         and public._can_see(me, p)
       order by 2 limit 60
    ) x
$$;

-- Who matches my post: Match[], best first. Both people's preferences must fit.
create function public.post_matches(p_post uuid) returns jsonb
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  me   public.profiles := public._me();
  mine public.posts;
begin
  select * into mine from public.posts where id = p_post and user_id = me.id and status <> 'deleted';
  if mine.id is null then raise exception 'Post not found'; end if;
  if not public._is_open(mine) then return '[]'; end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'person', public._person(t.user_id), 'post', public._post_json(t, false),
             'score', m.score, 'overlapKm', round(((m.b - m.a) * r.len / 1000)::numeric, 2),
             'timeGapMin', m.gap_min, 'pickupM', round(m.pickup_m),
             'overlap', public._coords(ST_LineSubstring(r.road, greatest(m.a, r.hide), least(m.b, 1 - r.hide)))
           ) order by m.score desc), '[]')
      from public.posts t
      join public.profiles o on o.id = t.user_id
     cross join lateral public._match(mine, t) m
     -- the rider's road; the hidden ends of somebody else's route are never drawn
     cross join lateral (select case when mine.mode = 'need' then mine.route else t.route end::geometry as road,
                                case when mine.mode = 'need' then mine.distance_m else t.distance_m end as len,
                                case when mine.mode = 'need' then 0 else public._trim(t) end as hide) r
     where t.mode <> mine.mode and t.status = 'live'
       and ST_DWithin(t.route, mine.route, 350)
       and public._can_see(me, t) and public._can_see(o, mine)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Connections
-- ---------------------------------------------------------------------------
create function public._accept(p_id uuid, p_by uuid) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  c  public.connections;
  dp public.posts;
begin
  select * into c from public.connections where id = p_id;
  select * into dp from public.posts where id = c.driver_post for update; -- one accept at a time per trip
  select * into c from public.connections where id = p_id for update;
  if c.status <> 'pending' then raise exception 'This request was already answered'; end if;
  if c.ride_at < now() - interval '60 minutes' then raise exception 'This ride has already left'; end if;
  if dp.id is not null and public._seats_left(dp) < c.seats then raise exception 'All seats are taken on this trip'; end if;
  update public.connections set status = 'connected', connected_at = now(), updated_at = now() where id = c.id;
  perform public._say(c.room, null, public._name(c.rider_id) || ' and ' || public._name(c.driver_id) || ' are connected');
  perform public._notify(c.requester_id, 'accepted', public._name(p_by) || ' accepted. You can chat now.', 'chat', c.room);
end;
$$;

-- Ask to ride together. If they already asked me, this accepts. Returns the connection id.
create function public.connect_posts(p_my_post uuid, p_their_post uuid) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare
  me    public.profiles := public._me();
  mine  public.posts;
  their public.posts;
  owner public.profiles;
  rp    public.posts;
  dp    public.posts;
  c     public.connections;
  o     record;
begin
  if not me.verified then raise exception 'Verify your email or phone before connecting'; end if;
  select * into mine from public.posts where id = p_my_post and user_id = me.id;
  if mine.id is null or not public._is_open(mine) then raise exception 'Set your route first'; end if;

  select * into c from public.connections
   where status in ('pending', 'connected', 'scheduled', 'live')
     and ((rider_post = p_my_post and driver_post = p_their_post) or (rider_post = p_their_post and driver_post = p_my_post));
  if c.id is not null then
    if c.status <> 'pending' or c.requester_id = me.id then raise exception 'You already asked this person'; end if;
    perform public._accept(c.id, me.id);
    return c.id;
  end if;

  select * into their from public.posts where id = p_their_post;
  if their.id is null or their.mode = mine.mode or not coalesce(public._can_see(me, their), false) then
    raise exception 'This post is no longer available';
  end if;
  select * into owner from public.profiles where id = their.user_id;
  if not coalesce(public._can_see(owner, mine), false) then
    raise exception 'Your preferences and theirs do not fit together';
  end if;
  if (select count(*) from public.connections where requester_id = me.id and status = 'pending') >= 10 then
    raise exception 'You have 10 requests waiting. Cancel one first.';
  end if;
  if mine.mode = 'need' then rp := mine; dp := their; else rp := their; dp := mine; end if;
  if public._seats_left(dp) < rp.seats then raise exception 'There are not enough free seats'; end if;

  select * into o from public._overlap(rp.route, dp.route);
  begin
    insert into public.connections (room, requester_id, rider_id, driver_id, rider_post, driver_post, seats, vehicle, shared_m, ride_at)
    values (dp.id, me.id, rp.user_id, dp.user_id, rp.id, dp.id, rp.seats, dp.vehicle,
            coalesce(o.b - o.a, 0) * rp.distance_m, public._next_at(dp))
    returning * into c;
  exception when unique_violation then
    raise exception 'You already asked this person';
  end;
  perform public._notify(their.user_id, 'request', public._name(me.id) || ' wants to ride with you', 'person', mine.id);
  return c.id;
end;
$$;

-- "Ride again": ask someone I have ridden with directly, without a post of theirs.
create function public.connect_again(p_my_post uuid, p_user uuid) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare
  me   public.profiles := public._me();
  mine public.posts;
  them public.profiles;
  nid  uuid := gen_random_uuid();
  need boolean;
begin
  select * into mine from public.posts where id = p_my_post and user_id = me.id for update;
  if mine.id is null or not public._is_open(mine) then raise exception 'Set your route first'; end if;
  need := mine.mode = 'need';
  select * into them from public.profiles where id = p_user;
  if not exists (select 1 from public.connections where status = 'done' and not auto_closed
                  and ((rider_id = me.id and driver_id = p_user) or (rider_id = p_user and driver_id = me.id))) then
    raise exception 'You can only ask people you have ridden with';
  end if;
  if not coalesce(public._can_see(them, mine), false) then raise exception 'This person is not available for this ride'; end if;
  if exists (select 1 from public.connections where p_my_post in (rider_post, driver_post)
              and p_user in (rider_id, driver_id) and status in ('pending', 'connected', 'scheduled', 'live')) then
    raise exception 'You already asked this person';
  end if;
  insert into public.connections (id, room, requester_id, rider_id, driver_id, rider_post, driver_post, seats, vehicle, shared_m, ride_at)
  values (nid, case when need then nid else mine.id end, me.id,
          case when need then me.id else p_user end, case when need then p_user else me.id end,
          case when need then mine.id end, case when need then null else mine.id end,
          case when need then mine.seats else 1 end, mine.vehicle, mine.distance_m, public._next_at(mine));
  perform public._notify(p_user, 'request', public._name(me.id) || ' wants to ride with you again', 'person', mine.id);
  return nid;
end;
$$;

create function public.answer_connection(p_id uuid, p_yes boolean) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  me public.profiles := public._me();
  c  public.connections;
begin
  select * into c from public.connections where id = p_id;
  if c.id is null or me.id not in (c.rider_id, c.driver_id) or me.id = c.requester_id then raise exception 'Request not found'; end if;
  if p_yes then
    perform public._accept(p_id, me.id);
  else
    update public.connections set status = 'declined', updated_at = now() where id = p_id and status = 'pending';
    if not found then raise exception 'This request was already answered'; end if;
    perform public._notify(c.requester_id, 'request', public._name(me.id) || ' can''t make it this time', 'person', public._card(c, c.requester_id));
  end if;
end;
$$;

-- Withdraw a request, or back out of a ride before it starts. Frees the seat.
create function public.cancel_connection(p_id uuid) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  me public.profiles := public._me();
  c  public.connections;
begin
  select * into c from public.connections where id = p_id for update;
  if c.id is null or me.id not in (c.rider_id, c.driver_id) then raise exception 'Ride not found'; end if;
  if c.status = 'pending' and c.requester_id <> me.id then raise exception 'Accept or decline this request instead'; end if;
  if c.status not in ('pending', 'connected', 'scheduled', 'live') or c.started then raise exception 'This ride can no longer be cancelled'; end if;
  update public.connections set status = 'cancelled', updated_at = now() where id = c.id;
  if c.status <> 'pending' then
    perform public._notify(case when me.id = c.rider_id then c.driver_id else c.rider_id end, 'request',
                           public._name(me.id) || ' cancelled the ride');
  end if;
end;
$$;

-- Closes a ride. Points only when the driver's last GPS position is near where the ride ends.
create function public._close(c public.connections, p_auto boolean) returns int
language plpgsql security definer set search_path = public, extensions as $$
declare
  s   public.app_settings;
  pts int := 0;
begin
  update public.connections set status = 'done', auto_closed = p_auto, done_at = now(), updated_at = now() where id = c.id;
  perform public._notify(c.rider_id, 'rate', 'How was the ride with ' || public._name(c.driver_id) || '?', 'person', public._card(c, c.rider_id));
  perform public._notify(c.driver_id, 'rate', 'How was the ride with ' || public._name(c.rider_id) || '?', 'person', public._card(c, c.driver_id));
  -- a one-time post has done its job; repeating posts stay up
  update public.posts x set status = 'expired'
   where x.id in (c.rider_post, c.driver_post) and cardinality(x.repeat_days) = 0 and x.status <> 'deleted'
     and not exists (select 1 from public.connections o where x.id in (o.rider_post, o.driver_post) and public._seated(o.status));
  if p_auto then return 0; end if;

  update public.profiles set rides_count = rides_count + 1 where id in (c.rider_id, c.driver_id);
  if c.shared_m > 0 and exists (select 1 from public.posts x
       where x.id in (c.rider_post, c.driver_post) and ST_DWithin(c.driver_loc, x.to_pt, 1500)) then
    select * into s from public.app_settings;
    pts := s.points_per_rider + round(s.points_per_km * c.shared_m / 1000)::int;
    insert into public.points_ledger (user_id, delta, reason, connection_id) values (c.driver_id, pts, 'Shared a ride', c.id);
    update public.profiles set points = points + pts where id = c.driver_id;
  end if;
  return pts;
end;
$$;

-- Moves my rides along with the clock: live 30 min before, closed 2 h after, reminders on the way.
create function public._sync_rides(p_user uuid) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  c    public.connections;
  kind text;
  tail text;
begin
  for c in
    select * from public.connections
     where p_user in (rider_id, driver_id) and status in ('pending', 'connected', 'scheduled', 'live')
       and ride_at < now() + interval '30 minutes'
     order by id for update skip locked
  loop
    kind := null;
    if c.status in ('pending', 'connected') then
      if c.ride_at < now() - interval '60 minutes' then
        update public.connections set status = 'cancelled', updated_at = now() where id = c.id;
      end if;
    elsif c.ride_at < now() - interval '120 minutes' then
      perform public._close(c, true);
    elsif c.ride_at <= now() and not c.started then
      update public.connections set status = 'live', started = true, updated_at = now() where id = c.id;
      kind := 'starting'; tail := ' is starting';
    elsif c.status = 'scheduled' then
      update public.connections set status = 'live', updated_at = now() where id = c.id;
      kind := 'reminder'; tail := ' is at ' || to_char(c.ride_at at time zone 'Asia/Karachi', 'FMHH12:MI AM');
    end if;
    if kind is not null then
      perform public._notify(c.rider_id, kind, 'Your ride with ' || public._name(c.driver_id) || tail, 'chat', c.room);
      perform public._notify(c.driver_id, kind, 'Your ride with ' || public._name(c.rider_id) || tail, 'chat', c.room);
    end if;
  end loop;
end;
$$;

-- One connection as web/lib/types.ts Connection, seen by one of its two people.
create function public._connection_json(c public.connections, viewer uuid) returns jsonb
language sql stable security definer set search_path = public, extensions as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', c.id, 'room', c.room,
    'mine', case when mp.id is not null then public._post_json(mp, true) else s.j || jsonb_build_object('userId', viewer) end,
    'other', jsonb_build_object('person', public._person(v.other), 'post',
             case when op.id is not null then public._post_json(op, v.open) else s.j || jsonb_build_object('userId', v.other) end),
    'status', case when c.status = 'pending' then case when c.requester_id = viewer then 'sent' else 'received' end else c.status end,
    'pickup', case when c.pickup is not null then public._latlng(c.pickup) || jsonb_build_object('label', c.pickup_label) end,
    'time', c.ride_at, 'seats', c.seats,
    'youConfirmed', case when v.rider then c.rider_confirmed else c.driver_confirmed end,
    'theyConfirmed', case when v.rider then c.driver_confirmed else c.rider_confirmed end,
    'arrival', case when v.rider then c.rider_arrival else c.driver_arrival end,
    'theirArrival', case when v.rider then c.driver_arrival else c.rider_arrival end,
    'rating', (select jsonb_build_object('up', r.up, 'tags', to_jsonb(r.tags)) from public.ratings r where r.connection_id = c.id and r.rater_id = viewer),
    'theirs', (select case when r.up then 'up' else 'down' end from public.ratings r where r.connection_id = c.id and r.rater_id = v.other),
    'started', c.started, 'shareToken', case when v.open then c.share_token end,
    'driverLocation', case when c.status = 'live' then public._latlng(c.driver_loc) end,
    'driverLocationAt', case when c.status = 'live' then c.driver_loc_at end))
  from (select viewer = c.rider_id as rider,
               case when viewer = c.rider_id then c.driver_id else c.rider_id end as other,
               public._seated(c.status) or c.status = 'done' as open) v
  left join public.posts mp on mp.id = case when v.rider then c.rider_post else c.driver_post end
  left join public.posts op on op.id = case when v.rider then c.driver_post else c.rider_post end
  -- "Ride again" has one real post. The other side is shown as the same road in the other mode.
  left join lateral (
    select (public._post_json(x, v.open or mp.id is not null) - 'vehicle' - 'notes' - 'seatsLeft')
           || jsonb_build_object('id', c.id, 'mode', case x.mode when 'need' then 'going' else 'need' end, 'seats', c.seats) as j
      from public.posts x where x.id = coalesce(mp.id, op.id)
  ) s on true
$$;

create function public.my_connections() returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare me public.profiles := public._me();
begin
  perform public._sync_rides(me.id);
  return (
    select coalesce(jsonb_agg(public._connection_json(c, me.id) order by c.created_at desc), '[]')
      from public.connections c
     where me.id in (c.rider_id, c.driver_id) and c.status <> 'cancelled'
       and not (c.status = 'declined' and c.updated_at < now() - interval '1 day')
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Room: chat, pickup, time, confirm, arrival, finish
-- ---------------------------------------------------------------------------
create function public._check_room(p_room uuid, p_user uuid) returns void
language plpgsql stable security definer set search_path = public, extensions as $$
begin
  if not exists (select 1 from public.connections where room = p_room and p_user in (rider_id, driver_id) and public._seated(status)) then
    raise exception 'This chat has ended';
  end if;
end;
$$;

create function public.send_message(p_room uuid, p_text text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  me public.profiles := public._me();
  t  text := left(trim(p_text), 500);
begin
  perform public._check_room(p_room, me.id);
  if coalesce(t, '') = '' then raise exception 'Write a message first'; end if;
  perform public._say(p_room, me.id, t);
  perform public._notify_room(p_room, me.id, 'message', public._name(me.id) || ': ' || left(t, 80));
end;
$$;

-- A rider sets their own pickup; the driver sets it for everyone in the car.
create function public.set_pickup(p_room uuid, p_place jsonb) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  me  public.profiles := public._me();
  pt  geography := public._pt((p_place ->> 'lat')::float8, (p_place ->> 'lng')::float8)::geography;
  lbl text := coalesce(nullif(left(trim(p_place ->> 'label'), 200), ''), 'Dropped pin');
begin
  perform public._check_room(p_room, me.id);
  update public.connections set pickup = pt, pickup_label = lbl, updated_at = now()
   where room = p_room and me.id in (rider_id, driver_id) and public._seated(status);
  perform public._say(p_room, me.id, lbl, 'pickup', public._latlng(pt) || jsonb_build_object('label', lbl));
  perform public._notify_room(p_room, me.id, 'message', public._name(me.id) || ' suggested a pickup point');
end;
$$;

-- A new time needs a new yes from the others, so a confirmed ride goes back to "connected".
create function public.set_ride_time(p_room uuid, p_time timestamptz) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare me public.profiles := public._me();
begin
  perform public._check_room(p_room, me.id);
  if p_time is null or p_time < now() then raise exception 'That time has passed. Choose a later one.'; end if;
  if p_time > now() + interval '60 days' then raise exception 'Choose a date in the next 60 days'; end if;
  if exists (select 1 from public.connections where room = p_room and public._seated(status) and started) then
    raise exception 'This ride has already started';
  end if;
  if exists (select 1 from public.connections where room = p_room and public._seated(status) and me.id not in (rider_id, driver_id)) then
    raise exception 'Only the driver can change the time of a group ride';
  end if;
  update public.connections
     set ride_at = p_time, status = 'connected', updated_at = now(),
         rider_confirmed = (rider_id = me.id), driver_confirmed = (driver_id = me.id)
   where room = p_room and public._seated(status);
  perform public._say(p_room, null, public._name(me.id) || ' moved the ride to ' || to_char(p_time at time zone 'Asia/Karachi', 'FMHH12:MI AM'));
  perform public._notify_room(p_room, me.id, 'message', public._name(me.id) || ' changed the ride time. Please confirm again.');
end;
$$;

-- Both sides press Confirm. The second one schedules the ride. Returns true when a ride got scheduled.
create function public.confirm_ride(p_room uuid) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
declare
  me      public.profiles := public._me();
  c       public.connections;
  is_set  boolean := false;
  changed boolean := false;
begin
  perform public._check_room(p_room, me.id);
  for c in select * from public.connections
            where room = p_room and me.id in (rider_id, driver_id) and status = 'connected' order by id for update
  loop
    continue when case when me.id = c.rider_id then c.rider_confirmed else c.driver_confirmed end;
    changed := true;
    if (case when me.id = c.rider_id then c.driver_confirmed else c.rider_confirmed end) then
      perform 1 from public.posts where id = c.rider_post for update;
      if exists (select 1 from public.connections o
                  where o.rider_post = c.rider_post and o.id <> c.id and o.status in ('scheduled', 'live')) then
        raise exception 'This rider already has a confirmed ride';
      end if;
      update public.connections set status = 'scheduled', rider_confirmed = true, driver_confirmed = true, updated_at = now() where id = c.id;
      is_set := true;
      perform public._say(p_room, null, public._name(c.rider_id) || ' and ' || public._name(c.driver_id) || ' confirmed. See you at '
                          || to_char(c.ride_at at time zone 'Asia/Karachi', 'FMHH12:MI AM') || '.');
      perform public._notify(case when me.id = c.rider_id then c.driver_id else c.rider_id end, 'accepted',
                             public._name(me.id) || ' confirmed the ride', 'chat', p_room);
    else
      update public.connections
         set rider_confirmed = rider_confirmed or me.id = rider_id, driver_confirmed = driver_confirmed or me.id = driver_id, updated_at = now()
       where id = c.id;
    end if;
  end loop;
  if not changed then raise exception 'You already confirmed. Waiting for the others.'; end if;
  if not is_set then
    perform public._say(p_room, me.id, 'Confirm this ride?', 'confirm');
    perform public._notify_room(p_room, me.id, 'message', public._name(me.id) || ' wants to confirm the ride');
  end if;
  return is_set;
end;
$$;

create function public.set_arrival(p_room uuid, p_arrival text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare me public.profiles := public._me();
begin
  if p_arrival is null or p_arrival not in ('here', 'late') then raise exception 'Unknown status'; end if;
  update public.connections
     set rider_arrival = case when rider_id = me.id then p_arrival else rider_arrival end,
         driver_arrival = case when driver_id = me.id then p_arrival else driver_arrival end, updated_at = now()
   where room = p_room and me.id in (rider_id, driver_id) and status = 'live';
  if not found then raise exception 'This ride is not live yet'; end if;
  perform public.send_message(p_room, case p_arrival when 'here' then 'I''m here' else 'Running late, sorry' end);
end;
$$;

-- Driver's position while the ride is live: call about every 5 s, next to the Realtime
-- broadcast on channel `ride:<room>`. Used by the share page and the points check.
create function public.update_location(p_room uuid, p_lat float8, p_lng float8) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  me public.profiles := public._me();
  pt geography := public._pt(p_lat, p_lng)::geography;
begin
  update public.connections set driver_loc = pt, driver_loc_at = now()
   where room = p_room and driver_id = me.id and status = 'live';
  if not found then raise exception 'This ride is not live yet'; end if;
end;
$$;

-- A rider finishes their own ride; the driver finishes it for everyone in the car.
create function public.finish_ride(p_room uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  me     public.profiles := public._me();
  s      public.app_settings;
  c      public.connections;
  n      int := 0;
  pts    int := 0;
  km     float8 := 0;
  litres float8 := 0;
begin
  select * into s from public.app_settings;
  for c in select * from public.connections
            where room = p_room and me.id in (rider_id, driver_id) and status = 'live' order by id for update
  loop
    n := n + 1;
    km := km + c.shared_m / 1000;
    litres := litres + c.shared_m / 1000 / case c.vehicle when 'bike' then s.bike_km_per_litre else s.car_km_per_litre end;
    pts := pts + public._close(c, false);
  end loop;
  if n = 0 then raise exception 'This ride is not live yet'; end if;
  return jsonb_build_object('rides', n, 'kmShared', round(km::numeric, 1), 'pkrSaved', round(litres * s.petrol_price_pkr),
                            'co2KgSaved', round((litres * s.co2_kg_per_litre)::numeric, 1), 'pointsAwarded', pts);
end;
$$;

create function public.rate_ride(p_id uuid, p_up boolean, p_tags text[] default '{}') returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  me   public.profiles := public._me();
  c    public.connections;
  them uuid;
begin
  select * into c from public.connections where id = p_id;
  if c.id is null or me.id not in (c.rider_id, c.driver_id) then raise exception 'Ride not found'; end if;
  if c.status <> 'done' then raise exception 'You can rate a ride after it is finished'; end if;
  if p_up is null then raise exception 'Choose thumbs up or down'; end if;
  if not coalesce(p_tags, '{}') <@ array['On time', 'Good company', 'Safe driving', 'Late', 'No-show', 'Unsafe'] then
    raise exception 'Unknown tag';
  end if;
  them := case when me.id = c.rider_id then c.driver_id else c.rider_id end;
  begin
    insert into public.ratings (connection_id, rater_id, ratee_id, up, tags) values (c.id, me.id, them, p_up, coalesce(p_tags, '{}'));
  exception when unique_violation then
    raise exception 'You already rated this ride';
  end;
  update public.profiles set thumbs_total = thumbs_total + 1, thumbs_up = thumbs_up + p_up::int where id = them;
  update public.notices set read = true where user_id = me.id and kind = 'rate' and open_id = public._card(c, me.id);
end;
$$;

-- ---------------------------------------------------------------------------
-- Safety and notices
-- ---------------------------------------------------------------------------
create function public.block_user(p_user uuid) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare me public.profiles := public._me();
begin
  if p_user = me.id or not exists (select 1 from public.profiles where id = p_user) then raise exception 'Person not found'; end if;
  insert into public.blocks (user_id, blocked_id) values (me.id, p_user) on conflict do nothing;
  update public.connections set status = 'cancelled', updated_at = now()
   where me.id in (rider_id, driver_id) and p_user in (rider_id, driver_id) and status in ('pending', 'connected', 'scheduled', 'live');
end;
$$;

create function public.unblock_user(p_user uuid) returns void
language sql security definer set search_path = public, extensions as $$
  delete from public.blocks where user_id = (select id from public._me()) and blocked_id = p_user
$$;

create function public.my_blocks() returns jsonb
language sql stable security definer set search_path = public, extensions as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', b.blocked_id, 'name', public._name(b.blocked_id)) order by b.created_at desc), '[]')
    from public.blocks b where b.user_id = (select id from public._me())
$$;

create function public.report_user(p_user uuid, p_reason text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare me public.profiles := public._me();
begin
  if p_user = me.id or not exists (select 1 from public.connections where me.id in (rider_id, driver_id) and p_user in (rider_id, driver_id)) then
    raise exception 'You can report people you have connected with';
  end if;
  insert into public.reports (reporter_id, reported_id, reason)
  values (me.id, p_user, coalesce(nullif(left(trim(p_reason), 300), ''), 'Something else'));
end;
$$;

create function public.mark_notices_read(p_ids uuid[] default null) returns void
language sql security definer set search_path = public, extensions as $$
  update public.notices set read = true
   where user_id = (select id from public._me()) and not read and (p_ids is null or id = any (p_ids))
$$;

-- ---------------------------------------------------------------------------
-- Share link (no login) and impact numbers
-- ---------------------------------------------------------------------------
create function public.get_shared_ride(p_token text) returns jsonb
language sql stable security definer set search_path = public, extensions as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'room', c.room, 'status', c.status, 'time', c.ride_at, 'vehicle', c.vehicle,
    'driver', public._name(c.driver_id), 'driverVerified', d.student_verified, 'rider', public._name(c.rider_id),
    'from', p.from_label, 'to', p.to_label, 'pickup', c.pickup_label,
    'driverLocation', case when c.status = 'live' then public._latlng(c.driver_loc) end,
    'driverLocationAt', case when c.status = 'live' then c.driver_loc_at end,
    'route', public._coords(p.route::geometry)))
    from public.connections c
    join public.profiles d on d.id = c.driver_id
    join public.posts p on p.id = coalesce(c.rider_post, c.driver_post)
   where c.share_token = p_token
     and (c.status in ('scheduled', 'live') or (c.status = 'done' and c.done_at > now() - interval '1 day'))
$$;

create function public._shared_rides() returns table (id uuid, rider_id uuid, driver_id uuid, km float8, litres float8)
language sql stable security definer set search_path = public, extensions as $$
  select c.id, c.rider_id, c.driver_id, c.shared_m / 1000,
         c.shared_m / 1000 / case c.vehicle when 'bike' then s.bike_km_per_litre else s.car_km_per_litre end
    from public.connections c cross join public.app_settings s
   where c.status = 'done' and not c.auto_closed
$$;

create function public.community_impact() returns jsonb
language sql stable security definer set search_path = public, extensions as $$
  select jsonb_build_object(
    'rides_shared', count(r.id), 'km_shared', round(coalesce(sum(r.km), 0)::numeric, 1),
    'litres_saved', round(coalesce(sum(r.litres), 0)::numeric, 1),
    'pkr_saved', round(coalesce(sum(r.litres), 0) * max(s.petrol_price_pkr)),
    'co2_kg_saved', round((coalesce(sum(r.litres), 0) * max(s.co2_kg_per_litre))::numeric, 1),
    'active_drivers', count(distinct r.driver_id),
    'members', (select count(*) from public.profiles),
    'open_trips', (select count(*) from public.posts p where p.mode = 'going' and public._is_open(p)))
    from public.app_settings s left join public._shared_rides() r on true
$$;

create function public.my_impact() returns jsonb
language sql stable security definer set search_path = public, extensions as $$
  select jsonb_build_object(
    'points', me.points, 'rides_taken', count(*) filter (where r.rider_id = me.id),
    'riders_helped', count(*) filter (where r.driver_id = me.id),
    'km_shared', round(coalesce(sum(r.km), 0)::numeric, 1),
    'pkr_saved', round(coalesce(sum(r.litres), 0) * max(s.petrol_price_pkr)),
    'co2_kg_saved', round((coalesce(sum(r.litres), 0) * max(s.co2_kg_per_litre))::numeric, 1))
    from public._me() me cross join public.app_settings s
    left join public._shared_rides() r on me.id in (r.rider_id, r.driver_id)
   group by me.id, me.points
$$;

create function public.leaderboard(p_limit int default 10) returns jsonb
language sql stable security definer set search_path = public, extensions as $$
  select coalesce(jsonb_agg(public._person(p.id) || jsonb_build_object('points', p.points) order by p.points desc), '[]')
    from (select id, points from public.profiles where points > 0 order by points desc
           limit least(greatest(coalesce(p_limit, 10), 1), 50)) p
$$;

-- ---------------------------------------------------------------------------
-- Who may call what. Helpers starting with _ are never callable from the app.
-- ---------------------------------------------------------------------------
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function
  public.can_read_message(uuid, timestamptz),
  public.my_profile(), public.save_profile(jsonb), public.set_gender(public.gender_t), public.set_women_only_mode(boolean),
  public.my_posts(), public.save_post(jsonb, uuid), public.set_post_status(uuid, text), public.delete_post(uuid),
  public.nearby_posts(text, float8, float8, float8), public.post_matches(uuid),
  public.connect_posts(uuid, uuid), public.connect_again(uuid, uuid), public.answer_connection(uuid, boolean),
  public.cancel_connection(uuid), public.my_connections(),
  public.send_message(uuid, text), public.set_pickup(uuid, jsonb), public.set_ride_time(uuid, timestamptz),
  public.confirm_ride(uuid), public.set_arrival(uuid, text), public.update_location(uuid, float8, float8),
  public.finish_ride(uuid), public.rate_ride(uuid, boolean, text[]),
  public.block_user(uuid), public.unblock_user(uuid), public.my_blocks(), public.report_user(uuid, text),
  public.mark_notices_read(uuid[]), public.my_impact(), public.leaderboard(int)
to authenticated;
grant execute on function public.get_shared_ride(text), public.community_impact() to anon, authenticated;
