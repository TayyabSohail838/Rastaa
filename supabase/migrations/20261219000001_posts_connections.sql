-- Rastaa v2: backend for the dashboard (docs/dashboard.md).
-- Replaces trips + ride_requests with: posts (riders AND drivers post), connections
-- (both sides accept), rooms/messages, notices, thumbs ratings, blocks and reports.
-- JSON returned by the functions uses the exact shapes in web/lib/types.ts.
set search_path = public, extensions;

-- ---------------------------------------------------------------------------
-- Remove the v1 ride model (demo data only)
-- ---------------------------------------------------------------------------
drop function if exists
  public.create_trip(text, text, jsonb, timestamptz, int, int, int, public.vehicle_t, text, boolean),
  public.match_trips(float8, float8, float8, float8, timestamptz, int, int),
  public.request_seat(uuid, float8, float8, float8, float8, text, text),
  public.respond_to_request(uuid, boolean), public.cancel_request(uuid),
  public.start_trip(uuid), public.update_location(uuid, float8, float8),
  public.complete_trip(uuid), public.cancel_trip(uuid), public._my_trip_for_update(uuid),
  public.rate_ride(uuid, int, text), public.get_shared_trip(text),
  public.community_impact(), public.my_impact(), public.leaderboard(int), public._completed_rides();
drop table public.ratings, public.points_ledger, public.ride_requests, public.trips cascade;
drop function public.is_trip_rider(uuid), public.is_trip_driver(uuid);
drop type public.trip_status, public.request_status;
alter table public.app_settings drop column max_radius_m;

-- ---------------------------------------------------------------------------
-- Profiles: public part gets bio, university and thumbs; the private part is separate
-- ---------------------------------------------------------------------------
alter table public.profiles drop column rating_avg, drop column rating_count;
alter table public.profiles
  add column bio              text not null default '' check (char_length(bio) <= 80),
  add column uni              text,                           -- from a confirmed university email
  add column student_verified boolean generated always as (uni is not null) stored,
  add column rides_count      int not null default 0,
  add column thumbs_up        int not null default 0,
  add column thumbs_total     int not null default 0,
  add constraint name_length check (char_length(full_name) <= 60) not valid;
update public.profiles set points = 0;

create table public.profile_private (
  user_id         uuid primary key references public.profiles (id) on delete cascade,
  prefs           jsonb not null default '{"gender":"any","verifiedOnly":false,"cost":{"type":"split"}}',
  places          jsonb not null default '[]' check (jsonb_typeof(places) = 'array' and jsonb_array_length(places) <= 20),
  emergency_name  text not null default '' check (char_length(emergency_name) <= 60),
  emergency_phone text not null default '' check (char_length(emergency_phone) <= 30),
  constraint private_size check (pg_column_size(prefs) < 4000 and pg_column_size(places) < 8000)
);

-- 'ali@stu.nust.edu.pk' -> 'NUST'. Null when it isn't a university address.
create function public._uni_of(p_email text)
returns text language sql immutable set search_path = '' as $$
  select upper((regexp_match(lower(p_email), '@(?:[a-z0-9-]+\.)*([a-z0-9-]+)\.(?:edu|ac)(?:\.[a-z]{2})?$'))[1]);
$$;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  g text := new.raw_user_meta_data ->> 'gender';
begin
  insert into public.profiles (id, full_name, gender, email_verified, phone_verified, uni)
  values (
    new.id,
    left(coalesce(new.raw_user_meta_data ->> 'full_name', ''), 60),
    case when g in ('female', 'male', 'other') then g::public.gender_t end,
    new.email_confirmed_at is not null,
    new.phone_confirmed_at is not null,
    case when new.email_confirmed_at is not null then public._uni_of(new.email) end
  ) on conflict (id) do nothing;
  insert into public.profile_private (user_id) values (new.id) on conflict do nothing;
  return new;
end;
$$;

create or replace function public.sync_user_verification()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles
     set email_verified = new.email_confirmed_at is not null,
         phone_verified = new.phone_confirmed_at is not null,
         uni = case when new.email_confirmed_at is not null then public._uni_of(new.email) end
   where id = new.id;
  return new;
end;
$$;
-- Supabase only changes auth.users.email once the new address is confirmed.
drop trigger on_auth_user_verified on auth.users;
create trigger on_auth_user_verified
  after update of email, email_confirmed_at, phone_confirmed_at on auth.users
  for each row
  when (old.email is distinct from new.email
     or old.email_confirmed_at is distinct from new.email_confirmed_at
     or old.phone_confirmed_at is distinct from new.phone_confirmed_at)
  execute function public.sync_user_verification();

insert into public.profile_private (user_id) select id from public.profiles on conflict do nothing;
update public.profiles p set uni = public._uni_of(u.email)
  from auth.users u where u.id = p.id and u.email_confirmed_at is not null;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.posts (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references public.profiles (id) on delete cascade,
  mode             text not null check (mode in ('need', 'going')),
  from_label       text not null check (char_length(from_label) <= 200),
  to_label         text not null check (char_length(to_label) <= 200),
  from_pt          geography(Point, 4326) not null,
  to_pt            geography(Point, 4326) not null,
  route            geography(LineString, 4326) not null,
  distance_m       float8 not null,
  depart_at        timestamptz not null,
  flex_min         int not null check (flex_min in (0, 15, 30, 60)),
  repeat_days      int[] not null default '{}' check (repeat_days <@ array[0,1,2,3,4,5,6]), -- 0 = Sunday
  vehicle          public.vehicle_t,
  seats            int not null,
  pref_gender      text not null default 'any' check (pref_gender in ('women', 'men', 'any')),
  verified_only    boolean not null default false,
  same_uni         boolean not null default false,
  cost_type        text not null default 'free' check (cost_type in ('free', 'split', 'fixed')),
  cost_amount      int,
  notes            text check (char_length(notes) <= 140),
  status           text not null default 'live' check (status in ('live', 'paused', 'expired', 'deleted')),
  created_at       timestamptz not null default now(),
  constraint going_has_vehicle check ((mode = 'going') = (vehicle is not null)),
  constraint seat_limits check (seats between 1 and case when mode = 'need' then 3 when vehicle = 'bike' then 1 else 4 end),
  constraint fixed_has_amount check ((cost_type = 'fixed') = (cost_amount is not null) and cost_amount between 1 and 5000)
);
create index posts_route_gix on public.posts using gist (route) where status = 'live';
create index posts_user_idx on public.posts (user_id);

create table public.connections (
  id               uuid primary key default gen_random_uuid(),
  room             uuid not null,                  -- the driver's post, so riders on one trip share a chat
  requester_id     uuid not null references public.profiles (id) on delete cascade,
  rider_id         uuid not null references public.profiles (id) on delete cascade,
  driver_id        uuid not null references public.profiles (id) on delete cascade,
  rider_post       uuid references public.posts (id) on delete cascade,
  driver_post      uuid references public.posts (id) on delete cascade, -- one side is null for "Ride again"
  seats            int not null,
  vehicle          public.vehicle_t,
  shared_m         float8 not null default 0,
  status           text not null default 'pending'
                   check (status in ('pending', 'connected', 'scheduled', 'live', 'done', 'declined', 'cancelled')),
  ride_at          timestamptz not null,
  pickup           geography(Point, 4326),
  pickup_label     text check (char_length(pickup_label) <= 200),
  rider_confirmed  boolean not null default false,
  driver_confirmed boolean not null default false,
  rider_arrival    text check (rider_arrival in ('here', 'late')),
  driver_arrival   text check (driver_arrival in ('here', 'late')),
  started          boolean not null default false,
  auto_closed      boolean not null default false, -- nobody pressed Finish: not counted as a shared ride
  driver_loc       geography(Point, 4326),
  driver_loc_at    timestamptz,
  share_token      text not null unique default replace(gen_random_uuid()::text, '-', ''),
  created_at       timestamptz not null default now(),
  connected_at     timestamptz,
  done_at          timestamptz,
  updated_at       timestamptz not null default now(),
  constraint two_people check (rider_id <> driver_id),
  constraint has_post check (rider_post is not null or driver_post is not null)
);
create unique index connections_open_uq on public.connections (rider_post, driver_post)
  where status in ('pending', 'connected', 'scheduled', 'live');
create index connections_rider_idx on public.connections (rider_id);
create index connections_driver_idx on public.connections (driver_id);
create index connections_room_idx on public.connections (room);
create index connections_driver_post_idx on public.connections (driver_post);
create index connections_rider_post_idx on public.connections (rider_post);

create table public.messages (
  id         uuid primary key default gen_random_uuid(),
  room       uuid not null,
  sender_id  uuid references public.profiles (id) on delete cascade, -- null = system
  body       text not null check (char_length(body) between 1 and 500),
  kind       text check (kind in ('pickup', 'confirm')),
  place      jsonb,
  created_at timestamptz not null default now()
);
create index messages_room_idx on public.messages (room, created_at);

create table public.notices (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  kind       text not null check (kind in ('match', 'request', 'accepted', 'message', 'reminder', 'starting', 'rate')),
  body       text not null,
  open_kind  text check (open_kind in ('person', 'chat')),
  open_id    uuid,
  read       boolean not null default false,
  created_at timestamptz not null default now()
);
create index notices_user_idx on public.notices (user_id, created_at desc);

create table public.ratings (
  connection_id uuid not null references public.connections (id) on delete cascade,
  rater_id      uuid not null references public.profiles (id) on delete cascade,
  ratee_id      uuid not null references public.profiles (id) on delete cascade,
  up            boolean not null,
  tags          text[] not null default '{}' check (cardinality(tags) <= 6),
  created_at    timestamptz not null default now(),
  primary key (connection_id, rater_id)
);

create table public.points_ledger (
  id            bigint generated always as identity primary key,
  user_id       uuid not null references public.profiles (id) on delete cascade,
  delta         int not null,
  reason        text not null,
  connection_id uuid references public.connections (id) on delete set null,
  created_at    timestamptz not null default now()
);

create table public.blocks (
  user_id    uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, blocked_id),
  check (user_id <> blocked_id)
);

create table public.reports (
  id          uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  reported_id uuid not null references public.profiles (id) on delete cascade,
  reason      text not null check (char_length(reason) between 1 and 300),
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Internal helpers
-- ---------------------------------------------------------------------------
create function public._seated(s text) returns boolean
language sql immutable set search_path = '' as $$ select s in ('connected', 'scheduled', 'live') $$;

create function public._welcomes(pref text, g public.gender_t) returns boolean
language sql immutable set search_path = '' as $$
  select pref = 'any' or coalesce((pref = 'women' and g = 'female') or (pref = 'men' and g = 'male'), false)
$$;

-- When a post next leaves. Repeating posts roll to the next chosen weekday (Pakistan time).
create function public._next_at(p public.posts) returns timestamptz
language sql stable set search_path = public, extensions as $$
  select case
    when cardinality(p.repeat_days) = 0 or p.depart_at + make_interval(mins => p.flex_min + 10) > now() then p.depart_at
    else (
      select min(x.at) from (
        select (((now() at time zone 'Asia/Karachi')::date + i) + (p.depart_at at time zone 'Asia/Karachi')::time)
                 at time zone 'Asia/Karachi' as at,
               extract(dow from (now() at time zone 'Asia/Karachi')::date + i)::int as dow
          from generate_series(0, 7) i
      ) x
      where x.dow = any (p.repeat_days) and x.at + make_interval(mins => p.flex_min + 10) > now())
  end
$$;

create function public._is_open(p public.posts) returns boolean
language sql stable set search_path = public, extensions as $$
  select p.status = 'live' and public._next_at(p) + make_interval(mins => p.flex_min + 10) > now()
$$;

create function public._seats_left(p public.posts) returns int
language sql stable security definer set search_path = public, extensions as $$
  select p.seats - coalesce((select sum(c.seats) from public.connections c
                              where c.driver_post = p.id and public._seated(c.status)), 0)::int
$$;

create function public._blocked(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.blocks
                  where (user_id = a and blocked_id = b) or (user_id = b and blocked_id = a))
$$;

-- May this person see this post at all? THE privacy rule: used for the map, matches and connect.
create function public._can_see(viewer public.profiles, p public.posts) returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select p.user_id <> viewer.id
     and public._is_open(p)
     and public._welcomes(p.pref_gender, viewer.gender)
     and (not p.verified_only or viewer.student_verified)
     and (not viewer.women_only_mode or o.gender is not distinct from 'female')
     and (not o.women_only_mode or viewer.gender is not distinct from 'female')
     and (not (p.verified_only and p.same_uni) or coalesce(o.uni = viewer.uni, false))
     and not public._blocked(viewer.id, p.user_id)
     and case p.mode
           when 'going' then public._seats_left(p) > 0
           else not exists (select 1 from public.connections c
                             where c.rider_post = p.id and c.status in ('scheduled', 'live'))
         end
    from public.profiles o where o.id = p.user_id
$$;

-- Longest stretch of the rider's road that follows the driver's road in the same
-- direction (within 350 m), as fractions a..b of the rider's route.
create function public._overlap(rider geography, driver geography, out a float8, out b float8)
returns record
language sql immutable set search_path = public, extensions as $$
  with pts as (
    select i, ST_LineInterpolatePoint(rider::geometry, i / 50.0) as pt from generate_series(0, 50) i
  ), near as (
    select i, ST_DWithin(pt::geography, driver, 350) as ok, ST_LineLocatePoint(driver::geometry, pt) as f from pts
  ), marked as (
    select i, ok, f,
           case when ok and lag(ok) over w and f >= lag(f) over w - 0.02 then 0 else 1 end as brk
      from near window w as (order by i)
  ), runs as (
    select i, f, sum(brk) over (order by i) as run from marked where ok or brk = 1
  ), best as (
    select min(r.i) as lo, max(r.i) as hi
      from runs r join marked m using (i)
     where m.ok
     group by r.run
    having (array_agg(r.f order by r.i desc))[1] > (array_agg(r.f order by r.i))[1]
     order by max(r.i) - min(r.i) desc
     limit 1
  )
  select lo / 50.0, hi / 50.0 from best
$$;

create function public._coords(g geometry) returns jsonb
language sql immutable set search_path = public, extensions as $$
  select ST_AsGeoJSON(g, 5)::jsonb -> 'coordinates'
$$;

-- How much is hidden at each end of a route until both people accept.
create function public._trim(p public.posts) returns float8
language sql immutable set search_path = '' as $$ select least(250 / greatest(p.distance_m, 1), 0.2) $$;

-- web/lib/types.ts Person. First name only.
create function public._person(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', p.id, 'name', coalesce(nullif(split_part(p.full_name, ' ', 1), ''), 'Rider'), 'gender', p.gender,
    'verified', p.student_verified, 'uni', p.uni, 'bio', p.bio, 'rides', p.rides_count,
    'thumbsUp', case when p.thumbs_total > 0 then round(100.0 * p.thumbs_up / p.thumbs_total) end)
    from public.profiles p where p.id = p_id
$$;

-- web/lib/types.ts Post. Locked posts have no labels or notes, and no exact start or end.
create function public._post_json(p public.posts, unlocked boolean) returns jsonb
language sql stable set search_path = public, extensions as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', p.id, 'userId', p.user_id, 'mode', p.mode,
    'from', case when unlocked then public._latlng(p.from_pt) || jsonb_build_object('label', p.from_label)
                 else public._latlng(ST_StartPoint(r.g)::geography) || '{"label":""}' end,
    'to',   case when unlocked then public._latlng(p.to_pt) || jsonb_build_object('label', p.to_label)
                 else public._latlng(ST_EndPoint(r.g)::geography) || '{"label":""}' end,
    'time', public._next_at(p), 'flexMin', p.flex_min, 'repeatDays', to_jsonb(p.repeat_days),
    'vehicle', p.vehicle, 'seats', p.seats,
    'seatsLeft', case when p.mode = 'going' then public._seats_left(p) end,
    'prefs', jsonb_build_object('gender', p.pref_gender, 'verifiedOnly', p.verified_only, 'sameUni', p.same_uni,
                                'cost', jsonb_build_object('type', p.cost_type, 'amount', p.cost_amount)),
    'notes', case when unlocked then p.notes end,
    'status', case when p.status = 'live' and not public._is_open(p) then 'expired' else p.status end,
    'route', public._coords(r.g)))
  from (select case when unlocked then p.route::geometry
                    else ST_LineSubstring(p.route::geometry, public._trim(p), 1 - public._trim(p)) end as g) r
$$;

create function public._notify(p_user uuid, p_kind text, p_body text, p_open_kind text default null, p_open_id uuid default null)
returns void language sql security definer set search_path = '' as $$
  insert into public.notices (user_id, kind, body, open_kind, open_id)
  values (p_user, p_kind, p_body, p_open_kind, p_open_id)
$$;

create function public._name(p_id uuid) returns text
language sql stable security definer set search_path = '' as $$ select public._person(p_id) ->> 'name' $$;

-- The id the dashboard uses to open the other person's card.
create function public._card(c public.connections, viewer uuid) returns uuid
language sql immutable set search_path = '' as $$
  select coalesce(case when viewer = c.rider_id then c.driver_post else c.rider_post end, c.id)
$$;

create function public._say(p_room uuid, p_sender uuid, p_body text, p_kind text default null, p_place jsonb default null)
returns void language sql security definer set search_path = '' as $$
  insert into public.messages (room, sender_id, body, kind, place) values (p_room, p_sender, p_body, p_kind, p_place)
$$;

-- Tells everyone else in the room.
create function public._notify_room(p_room uuid, p_from uuid, p_kind text, p_body text)
returns void language sql security definer set search_path = '' as $$
  select public._notify(u.id, p_kind, p_body, 'chat', p_room)
    from (select rider_id as id from public.connections where room = p_room and public._seated(status)
          union select driver_id from public.connections where room = p_room and public._seated(status)) u
   where u.id <> p_from
     and exists (select 1 from public.connections c
                  where c.room = p_room and public._seated(c.status) and p_from in (c.rider_id, c.driver_id))
$$;

-- ---------------------------------------------------------------------------
-- Row Level Security. Other people's posts are NOT readable as a table: the
-- functions below decide what is visible and hide exact places until both accept.
-- ---------------------------------------------------------------------------
create function public.can_read_message(p_room uuid, p_at timestamptz) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.connections c
     where c.room = p_room and (select auth.uid()) in (c.rider_id, c.driver_id)
       and p_at >= c.connected_at
       and (public._seated(c.status) or (c.status = 'done' and p_at <= c.done_at)))
$$;

alter table public.profile_private enable row level security;
alter table public.posts           enable row level security;
alter table public.connections     enable row level security;
alter table public.messages        enable row level security;
alter table public.notices         enable row level security;
alter table public.ratings         enable row level security;
alter table public.points_ledger   enable row level security;
alter table public.blocks          enable row level security;
alter table public.reports         enable row level security;

drop policy profiles_read on public.profiles;
create policy profiles_read_own on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy connections_read on public.connections for select to authenticated
  using ((select auth.uid()) in (rider_id, driver_id));
create policy messages_read on public.messages for select to authenticated
  using (public.can_read_message(room, created_at));
create policy notices_read on public.notices for select to authenticated using (user_id = (select auth.uid()));
create policy points_read on public.points_ledger for select to authenticated using (user_id = (select auth.uid()));

revoke all on public.profile_private, public.posts, public.connections, public.messages, public.notices,
              public.ratings, public.points_ledger, public.blocks, public.reports
  from anon, authenticated;
revoke update on public.profiles from authenticated;
revoke update (full_name, avatar_url, women_only_mode) on public.profiles from authenticated;
-- select is needed for Realtime; writes only happen inside the functions
grant select on public.connections, public.messages, public.notices, public.points_ledger to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.connections, public.messages, public.notices;
  end if;
end;
$$;
