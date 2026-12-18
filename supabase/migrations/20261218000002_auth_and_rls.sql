-- Saath Chalo: auth sync, Row Level Security, grants, realtime
set search_path = public, extensions;

-- ---------------------------------------------------------------------------
-- Profile creation and verified-badge sync from auth.users
-- Signup metadata: { "full_name": "...", "gender": "female" | "male" | "other" }
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  g text := new.raw_user_meta_data ->> 'gender';
begin
  insert into public.profiles (id, full_name, gender, email_verified, phone_verified)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    case when g in ('female', 'male', 'other') then g::public.gender_t end,
    new.email_confirmed_at is not null,
    new.phone_confirmed_at is not null
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.sync_user_verification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles
     set email_verified = new.email_confirmed_at is not null,
         phone_verified = new.phone_confirmed_at is not null
   where id = new.id;
  return new;
end;
$$;

create trigger on_auth_user_verified
  after update of email_confirmed_at, phone_confirmed_at on auth.users
  for each row execute function public.sync_user_verification();

-- ---------------------------------------------------------------------------
-- RLS helpers (security definer so policies don't recurse into each other)
-- ---------------------------------------------------------------------------
create or replace function public.is_trip_rider(p_trip_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.ride_requests r
     where r.trip_id = p_trip_id
       and r.rider_id = auth.uid()
  );
$$;

create or replace function public.is_trip_driver(p_trip_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.trips t
     where t.id = p_trip_id
       and t.driver_id = auth.uid()
  );
$$;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.app_settings  enable row level security;
alter table public.profiles      enable row level security;
alter table public.trips         enable row level security;
alter table public.ride_requests enable row level security;
alter table public.ratings       enable row level security;
alter table public.points_ledger enable row level security;

create policy app_settings_read on public.app_settings
  for select to anon, authenticated using (true);

-- Public profile fields (name, gender, badge, rating, points) are visible to signed-in users.
create policy profiles_read on public.profiles
  for select to authenticated using (true);

create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- Trips: the women-only rules are enforced HERE, in the database.
--  * a women_only trip is invisible to anyone who is not female
--  * a rider with women_only_mode = true sees only trips driven by women
-- Drivers always see their own trips; riders always see trips they requested.
create policy trips_read on public.trips
  for select to authenticated
  using (
    driver_id = (select auth.uid())
    or public.is_trip_rider(id)
    or (
      (not women_only
        or (select p.gender from public.profiles p where p.id = (select auth.uid())) = 'female')
      and
      (not coalesce((select p.women_only_mode from public.profiles p where p.id = (select auth.uid())), false)
        or driver_gender = 'female')
    )
  );

create policy ride_requests_read on public.ride_requests
  for select to authenticated
  using (rider_id = (select auth.uid()) or public.is_trip_driver(trip_id));

create policy ratings_read on public.ratings
  for select to authenticated using (true);

create policy points_ledger_read_own on public.points_ledger
  for select to authenticated using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Grants: clients only READ tables directly. All writes go through the RPC
-- functions in the next migration, which validate everything.
-- Exception: profiles has a few self-editable columns.
-- ---------------------------------------------------------------------------
revoke all on public.app_settings, public.profiles, public.trips, public.ride_requests,
              public.ratings, public.points_ledger
  from anon, authenticated;

grant select on public.app_settings to anon, authenticated;
grant select on public.profiles, public.trips, public.ride_requests, public.ratings,
                public.points_ledger
  to authenticated;
grant update (full_name, avatar_url, women_only_mode) on public.profiles to authenticated;

-- ---------------------------------------------------------------------------
-- Realtime: postgres_changes on trips and requests (RLS still applies).
-- Driver location itself goes over a Broadcast channel, not the database.
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.trips, public.ride_requests;
  end if;
end;
$$;
