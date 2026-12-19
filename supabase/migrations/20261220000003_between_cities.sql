-- Trips between cities. A ride from Lahore to Islamabad takes four hours, so:
-- 1. it isn't closed two hours after it starts, 2. somebody who gets in halfway is matched on the time the car
-- gets there, not on the time it leaves, and 3. a pickup far from the driver's road is not a match.
set search_path = public, extensions;

-- Rough driving time: about 30 km/h inside a city, up to 75 km/h between cities.
create or replace function public._travel(p_m float8) returns interval
language sql immutable set search_path = '' as $$
  select make_interval(secs => coalesce(p_m, 0) / 1000 / least(75, 25 + coalesce(p_m, 0) / 2000) * 3600)
$$;

-- How long after leaving the driver reaches this point. Zero when it is under 15 minutes, as in most city trips.
create or replace function public._pickup_after(p_driver public.posts, p_at geography) returns interval
language sql stable set search_path = public, extensions as $$
  select case when x.s < 900 then interval '0' else make_interval(mins => (round(x.s / 300) * 5)::int) end
    from (select extract(epoch from public._travel(p_driver.distance_m))::float8 * ST_LineLocatePoint(p_driver.route::geometry, p_at::geometry) as s) x
$$;

create or replace function public._match(mine public.posts, theirs public.posts)
returns table (score int, a float8, b float8, gap_min int, pickup_m float8)
language sql stable security definer set search_path = public, extensions as $$
  with r as (
    select case when mine.mode = 'need' then mine.route else theirs.route end as rider,
           case when mine.mode = 'need' then theirs.route else mine.route end as driver,
           case when mine.mode = 'need' then mine.from_pt else theirs.from_pt end as start,
           case when mine.mode = 'need' then mine.distance_m else theirs.distance_m end as len,
           case when mine.mode = 'need' then mine.seats else theirs.seats end as want,
           case when mine.mode = 'need' then public._seats_left(theirs) else public._seats_left(mine) end as free,
           round(abs(extract(epoch from case when mine.mode = 'need' then public._next_at(mine) - public._next_at(theirs) - public._pickup_after(theirs, mine.from_pt)
                                          else public._next_at(theirs) - public._next_at(mine) - public._pickup_after(mine, theirs.from_pt) end)) / 60)::int as gap
  )
  select round(least(0.99, (o.b - o.a) * 0.72 + greatest(0, 1 - r.gap / 90.0) * 0.28) * 100)::int,
         o.a, o.b, r.gap, ST_Distance(r.driver, r.start)
    from r cross join lateral public._overlap(r.rider, r.driver) o
   where mine.mode <> theirs.mode
     and r.gap <= mine.flex_min + theirs.flex_min + 5
     and r.want <= r.free
     and ST_DWithin(r.rider, r.driver, 350)
     and ST_DWithin(r.driver, r.start, greatest(5000, least(15000, r.len * 0.1))) -- a pickup you can get to
     and o.b - o.a >= 0.4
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
    values (dp.id, me.id, rp.user_id, dp.user_id, rp.id, dp.id, rp.seats, dp.vehicle,
            coalesce(o.b - o.a, 0) * rp.distance_m, public._next_at(dp) + public._pickup_after(dp, rp.from_pt))
    returning * into c;
  exception when unique_violation then
    raise exception 'You already asked this person';
  end;
  perform public._notify(their.user_id, 'request', public._name(me.id) || ' wants to ride with you', 'person', mine.id);
  return c.id;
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
       and ride_at < now() + interval '30 minutes'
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

create or replace function public.set_ride_time(p_room uuid, p_time timestamptz) returns void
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
     set ride_at = p_time + (ride_at - (select min(o.ride_at) from public.connections o where o.room = p_room and public._seated(o.status))), -- later pickups stay later
         status = 'connected', updated_at = now(),
         rider_confirmed = (rider_id = me.id), driver_confirmed = (driver_id = me.id)
   where room = p_room and public._seated(status);
  perform public._say(p_room, null, public._name(me.id) || ' moved the ride to ' || to_char(p_time at time zone 'Asia/Karachi', 'FMHH12:MI AM'));
  perform public._notify_room(p_room, me.id, 'message', public._name(me.id) || ' changed the ride time. Please confirm again.');
end;
$$;

revoke execute on function public._travel(float8), public._pickup_after(public.posts, geography) from public, anon, authenticated;
