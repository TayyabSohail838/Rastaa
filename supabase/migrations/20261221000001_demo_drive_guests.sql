-- 1. Demo drivers really drive: a rider can watch them on the map, and so can family on the share link.
-- 2. A ride with a demo person can be started at once, so nobody has to wait for it.
-- 3. Everyone who tries the app gets a guest account of their own (Supabase anonymous sign-in) instead of sharing one.
-- 4. Tracking opens 45 minutes before a ride instead of 30, so a ride posted for the default time can be tracked straight away.
set search_path = public, extensions;

alter table public.profiles add column if not exists guest boolean not null default false;
-- When a demo driver set off. Their position follows from the time that went by, so nothing has to be written while they drive.
alter table public.connections add column if not exists demo_drive_at timestamptz;

-- ---------------------------------------------------------------------------
-- Guests
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  g     text := new.raw_user_meta_data ->> 'gender';
  guest boolean := coalesce((to_jsonb(new) ->> 'is_anonymous')::boolean, false);
begin
  insert into public.profiles (id, full_name, gender, email_verified, phone_verified, uni, guest)
  values (
    new.id,
    left(coalesce(new.raw_user_meta_data ->> 'full_name', ''), 60),
    case when g in ('female', 'male', 'other') then g::public.gender_t end,
    -- a guest has no email to check, and may only try things out while demo mode is on
    new.email_confirmed_at is not null or (guest and (select demo_mode from public.app_settings)),
    new.phone_confirmed_at is not null,
    case when new.email_confirmed_at is not null then public._uni_of(new.email) end,
    guest
  ) on conflict (id) do nothing;
  insert into public.profile_private (user_id) values (new.id) on conflict do nothing;
  return new;
end;
$$;

create or replace function public._person(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', p.id, 'name', coalesce(nullif(split_part(p.full_name, ' ', 1), ''), 'Rider'), 'gender', p.gender,
    'verified', p.student_verified, 'uni', p.uni, 'bio', p.bio, 'rides', p.rides_count,
    'thumbsUp', case when p.thumbs_total > 0 then round(100.0 * p.thumbs_up / p.thumbs_total) end,
    'demo', public._is_demo(p.id), 'guest', p.guest)
    from public.profiles p where p.id = p_id
$$;

create or replace function public._can_see(viewer public.profiles, p public.posts) returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select p.user_id <> viewer.id
     and public._is_open(p)
     and (p.demo_for is null or exists (select 1 from public.posts m where m.id = p.demo_for and m.user_id = viewer.id))
     and public._welcomes(p.pref_gender, viewer.gender)
     and (not p.verified_only or viewer.student_verified)
     and (not viewer.women_only_mode or o.gender is not distinct from 'female')
     and (not o.women_only_mode or viewer.gender is not distinct from 'female')
     and (not (p.verified_only and p.same_uni) or coalesce(o.uni = viewer.uni, false))
     and not public._blocked(viewer.id, p.user_id)
     -- guests are trying the app out, so they never turn up for people with a real account, or the other way round
     and (viewer.guest or public._is_demo(viewer.id)) >= (o.guest)
     and (o.guest or public._is_demo(o.id)) >= (viewer.guest)
     and case p.mode
           when 'going' then public._seats_left(p) > 0
           else not exists (select 1 from public.connections c
                             where c.rider_post = p.id and c.status in ('scheduled', 'live'))
         end
    from public.profiles o where o.id = p.user_id
$$;

create or replace function public.connect_posts(p_my_post uuid, p_their_post uuid) returns uuid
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
    values (case when exists (select 1 from public.profiles g where g.id = rp.user_id and g.guest) and public._is_demo(dp.user_id)
                 then gen_random_uuid() else dp.id end, -- guests don't share a chat with the other guests of a demo driver
            me.id, rp.user_id, dp.user_id, rp.id, dp.id, rp.seats, dp.vehicle,
            coalesce(o.b - o.a, 0) * rp.distance_m, public._next_at(dp) + public._pickup_after(dp, rp.from_pt))
    returning * into c;
  exception when unique_violation then
    raise exception 'You already asked this person';
  end;
  perform public._notify(their.user_id, 'request', public._name(me.id) || ' wants to ride with you', 'person', mine.id);
  return c.id;
end;
$$;

create or replace function public.my_profile() returns jsonb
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
    'womenOnlyMode', p.women_only_mode, 'guest', p.guest, 'points', p.points)
    from public._me() p
    join auth.users u on u.id = p.id
    join public.profile_private x on x.user_id = p.id
$$;

create or replace function public.leaderboard(p_limit int default 10) returns jsonb
language sql stable security definer set search_path = public, extensions as $$
  select coalesce(jsonb_agg(public._person(p.id) || jsonb_build_object('points', p.points) order by p.points desc), '[]')
    from (select id, points from public.profiles where points > 0 and (not guest or id = auth.uid()) order by points desc
           limit least(greatest(coalesce(p_limit, 10), 1), 50)) p
$$;

create or replace function public.refresh_demo() returns int
language plpgsql security definer set search_path = public, extensions as $$
declare
  u uuid;
  n int;
begin
  -- Guests are gone after two days, with everything they made.
  delete from auth.users x using public.profiles p where p.id = x.id and p.guest and p.created_at < now() - interval '2 days';
  if not (select demo_mode from public.app_settings) then
    update public.posts set status = 'paused' where status = 'live' and (demo_for is not null or id::text like 'b0000000-%');
    return 0;
  end if;
  -- Old requests and unfinished rides are closed, so the drivers' seats become free again.
  for u in select id from auth.users where email like '%@saathchalo.test' loop
    perform public._sync_rides(u);
  end loop;
  update public.posts p
     set status = 'live', repeat_days = '{0,1,2,3,4,5,6}',
         depart_at = date_trunc('hour', now()) + interval '5 minutes' * (ceil(extract(minute from now()) / 5)::int + 4 + right(p.id::text, 2)::int % 7)
   where p.id::text like 'b0000000-0000-4000-8000-0000000000__';
  get diagnostics n = row_count;
  if to_regclass('cron.job_run_details') is not null then
    execute $q$delete from cron.job_run_details where start_time < now() - interval '1 hour'$q$;
  end if;
  return n;
end;
$$;

-- ---------------------------------------------------------------------------
-- Demo drives
-- ---------------------------------------------------------------------------
-- Seconds since a demo driver left, and how long the sped-up drive takes: 90 seconds in a city, 3 minutes across the country.
create or replace function public._demo_drive(c public.connections) returns jsonb
language sql stable security definer set search_path = public, extensions as $$
  select jsonb_build_object('elapsed', round(extract(epoch from now() - c.demo_drive_at)::numeric, 1),
                            'total', round(least(180, greatest(90, p.distance_m / 100))))
    from public.posts p where p.id = coalesce(c.driver_post, c.rider_post) and c.demo_drive_at is not null
$$;

create or replace function public._driver_spot(c public.connections) returns geography
language sql stable security definer set search_path = public, extensions as $$
  select case when c.demo_drive_at is null then c.driver_loc else (
    select ST_LineInterpolatePoint(p.route::geometry, least(1, greatest(0, (d ->> 'elapsed')::float8 / (d ->> 'total')::float8)))::geography
      from public.posts p cross join public._demo_drive(c) d where p.id = coalesce(c.driver_post, c.rider_post)) end
$$;

create or replace function public._connection_json(c public.connections, viewer uuid) returns jsonb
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
    'driverLocation', case when c.status = 'live' then public._latlng(public._driver_spot(c)) end,
    'driverLocationAt', case when c.status = 'live' then case when c.demo_drive_at is null then c.driver_loc_at else now() end end,
    'demoDrive', case when c.status = 'live' then public._demo_drive(c) end))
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

create or replace function public.get_shared_ride(p_token text) returns jsonb
language sql stable security definer set search_path = public, extensions as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'room', c.room, 'status', c.status, 'time', c.ride_at, 'vehicle', c.vehicle,
    'driver', public._name(c.driver_id), 'driverVerified', d.student_verified, 'rider', public._name(c.rider_id),
    'from', p.from_label, 'to', p.to_label, 'pickup', c.pickup_label,
    'driverLocation', case when c.status = 'live' then public._latlng(public._driver_spot(c)) end,
    'driverLocationAt', case when c.status = 'live' then case when c.demo_drive_at is null then c.driver_loc_at else now() end end,
    'demo', case when c.demo_drive_at is not null then true end,
    'route', public._coords(p.route::geometry)))
    from public.connections c
    join public.profiles d on d.id = c.driver_id
    join public.posts p on p.id = coalesce(c.rider_post, c.driver_post)
   where c.share_token = p_token
     and (c.status in ('scheduled', 'live') or (c.status = 'done' and c.done_at > now() - interval '1 day'))
$$;

create or replace function public.update_location(p_room uuid, p_lat float8, p_lng float8) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  me public.profiles := public._me();
  pt geography := public._pt(p_lat, p_lng)::geography;
begin
  update public.connections set driver_loc = pt, driver_loc_at = now(), demo_drive_at = null
   where room = p_room and driver_id = me.id and status = 'live';
  if not found then raise exception 'This ride is not live yet'; end if;
end;
$$;

create or replace function public._sync_rides(p_user uuid) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  c    public.connections;
  kind text;
  tail text;
begin
  for c in
    select * from public.connections
     where p_user in (rider_id, driver_id) and status in ('pending', 'connected', 'scheduled', 'live')
       and ride_at < now() + interval '45 minutes'
     order by id for update skip locked
  loop
    kind := null;
    if c.status in ('pending', 'connected') then
      if c.ride_at < now() - interval '60 minutes' then
        update public.connections set status = 'cancelled', updated_at = now() where id = c.id;
      end if;
    elsif c.ride_at + public._travel(c.shared_m) < now() - interval '120 minutes' then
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

-- Starts a confirmed ride with a demo person now, whatever time it was planned for. A demo driver sets off at once.
create or replace function public.start_demo_ride(p_room uuid) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  me    public.profiles := public._me();
  c     public.connections;
  moved boolean := false;
  found_one boolean := false;
begin
  if not (select demo_mode from public.app_settings) then raise exception 'Demo rides are switched off'; end if;
  for c in select * from public.connections
            where room = p_room and me.id in (rider_id, driver_id) and status in ('scheduled', 'live') order by id for update
  loop
    if not public._is_bot(case when me.id = c.rider_id then c.driver_id else c.rider_id end) then
      raise exception 'Only a ride with a demo person can start early';
    end if;
    found_one := true;
    moved := moved or (c.status = 'scheduled' and c.ride_at > now() + interval '1 minute');
    update public.connections
       set status = 'live', started = started or status = 'scheduled', updated_at = now(),
           ride_at = case when status = 'scheduled' then least(ride_at, now()) else ride_at end,
           demo_drive_at = case when me.id = rider_id then coalesce(demo_drive_at, now()) end
     where id = c.id;
  end loop;
  if not found_one then raise exception 'Confirm the ride first'; end if;
  if moved then perform public._say(p_room, null, 'This is a demo ride, so it starts now.'); end if;
end;
$$;

revoke execute on function public._demo_drive(public.connections), public._driver_spot(public.connections), public.start_demo_ride(uuid)
  from public, anon, authenticated;
grant execute on function public.start_demo_ride(uuid) to authenticated;
