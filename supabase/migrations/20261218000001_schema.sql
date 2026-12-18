-- Saath Chalo: core schema
-- Free ride sharing: drivers post a road route, riders whose pickup and drop
-- both lie along that route (in the right direction) can request a free seat.

create extension if not exists postgis with schema extensions;
set search_path = public, extensions;

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------
create type public.gender_t as enum ('female', 'male', 'other');
create type public.vehicle_t as enum ('car', 'bike');
create type public.trip_status as enum ('scheduled', 'in_progress', 'completed', 'cancelled');
create type public.request_status as enum ('pending', 'accepted', 'rejected', 'cancelled', 'completed');

-- ---------------------------------------------------------------------------
-- App settings (single row). Used for impact numbers and points.
-- ---------------------------------------------------------------------------
create table public.app_settings (
  id                 boolean primary key default true check (id),
  petrol_price_pkr   numeric not null default 265,  -- PKR per litre: update to the current OGRA price before the demo
  car_km_per_litre   numeric not null default 12,   -- average city car
  bike_km_per_litre  numeric not null default 40,   -- average 70cc/125cc bike
  co2_kg_per_litre   numeric not null default 2.31, -- petrol combustion
  points_per_rider   int     not null default 10,   -- driver reward per completed rider
  points_per_km      numeric not null default 1,    -- driver reward per km shared
  max_radius_m       int     not null default 2000, -- hard cap for the match radius slider
  updated_at         timestamptz not null default now()
);
insert into public.app_settings default values;

-- ---------------------------------------------------------------------------
-- Profiles (1:1 with auth.users, created by trigger)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id               uuid primary key references auth.users (id) on delete cascade,
  full_name        text not null default '',
  gender           public.gender_t,                 -- set once at signup (metadata) or via set_gender()
  avatar_url       text,
  email_verified   boolean not null default false,  -- synced from auth.users
  phone_verified   boolean not null default false,  -- synced from auth.users
  verified         boolean generated always as (email_verified or phone_verified) stored,
  women_only_mode  boolean not null default false,  -- rider preference: only see female drivers
  points           int not null default 0,
  rating_avg       numeric(3, 2),
  rating_count     int not null default 0,
  created_at       timestamptz not null default now(),
  constraint women_only_mode_female check (not women_only_mode or gender = 'female')
);

-- ---------------------------------------------------------------------------
-- Trips (posted by drivers)
-- ---------------------------------------------------------------------------
create table public.trips (
  id               uuid primary key default gen_random_uuid(),
  driver_id        uuid not null references public.profiles (id) on delete cascade,
  driver_gender    public.gender_t,                -- copied from profile at creation (used by RLS)
  origin_label     text not null,
  dest_label       text not null,
  origin           geography(Point, 4326) not null,
  destination      geography(Point, 4326) not null,
  route            geography(LineString, 4326) not null, -- OSRM road geometry
  route_distance_m int not null check (route_distance_m > 0),
  route_duration_s int,
  depart_at        timestamptz not null,
  vehicle_type     public.vehicle_t not null default 'car',
  vehicle_desc     text,                            -- e.g. "White Suzuki Cultus LEA-1234"
  seats_total      int not null check (seats_total between 1 and 6),
  seats_available  int not null,
  women_only       boolean not null default false,  -- driver accepts female riders only
  status           public.trip_status not null default 'scheduled',
  last_location    geography(Point, 4326),          -- persisted every few seconds while in_progress
  last_location_at timestamptz,
  started_at       timestamptz,
  completed_at     timestamptz,
  created_at       timestamptz not null default now(),
  constraint seats_range check (seats_available between 0 and seats_total),
  constraint bike_one_seat check (vehicle_type <> 'bike' or seats_total = 1),
  constraint women_only_female_driver check (not women_only or driver_gender = 'female')
);
create index trips_route_gix on public.trips using gist (route);
create index trips_open_depart_idx on public.trips (depart_at) where status = 'scheduled';
create index trips_driver_idx on public.trips (driver_id);

-- ---------------------------------------------------------------------------
-- Ride requests (a rider asking for a seat on a trip)
-- ---------------------------------------------------------------------------
create table public.ride_requests (
  id                uuid primary key default gen_random_uuid(),
  trip_id           uuid not null references public.trips (id) on delete cascade,
  rider_id          uuid not null references public.profiles (id) on delete cascade,
  pickup_label      text not null,
  dropoff_label     text not null,
  pickup            geography(Point, 4326) not null,
  dropoff           geography(Point, 4326) not null,
  pickup_fraction   float8 not null check (pickup_fraction between 0 and 1),
  drop_fraction     float8 not null check (drop_fraction between 0 and 1),
  shared_distance_m int not null,                   -- distance the rider travels on the driver's route
  status            public.request_status not null default 'pending',
  share_token       text not null unique default replace(gen_random_uuid()::text, '-', ''),
  created_at        timestamptz not null default now(),
  responded_at      timestamptz,
  completed_at      timestamptz,
  constraint direction check (pickup_fraction < drop_fraction)
);
-- one live request per rider per trip
create unique index ride_requests_live_uq on public.ride_requests (trip_id, rider_id)
  where status in ('pending', 'accepted');
create index ride_requests_trip_idx on public.ride_requests (trip_id);
create index ride_requests_rider_idx on public.ride_requests (rider_id);

-- ---------------------------------------------------------------------------
-- Ratings (rider rates driver and driver rates rider, once per request)
-- ---------------------------------------------------------------------------
create table public.ratings (
  id          uuid primary key default gen_random_uuid(),
  request_id  uuid not null references public.ride_requests (id) on delete cascade,
  rater_id    uuid not null references public.profiles (id) on delete cascade,
  ratee_id    uuid not null references public.profiles (id) on delete cascade,
  stars       int not null check (stars between 1 and 5),
  comment     text,
  created_at  timestamptz not null default now(),
  unique (request_id, rater_id)
);

-- ---------------------------------------------------------------------------
-- Points ledger (audit trail behind profiles.points)
-- ---------------------------------------------------------------------------
create table public.points_ledger (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  delta       int not null,
  reason      text not null,
  request_id  uuid references public.ride_requests (id) on delete set null,
  created_at  timestamptz not null default now()
);
create index points_ledger_user_idx on public.points_ledger (user_id);
