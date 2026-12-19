// Generates supabase/seed.sql from supabase/functions/_shared/demo-routes.json
// Run: npm run seed:build
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const { routes } = JSON.parse(readFileSync(join(root, 'supabase/functions/_shared/demo-routes.json'), 'utf8'))
const cities = JSON.parse(readFileSync(join(root, 'scripts/city-routes.json'), 'utf8'))

export const DEMO_PASSWORD = 'SaathChalo123!'
const uid = (n) => `a0000000-0000-4000-8000-${String(n).padStart(12, '0')}`

// Demo personas (all emails use the reserved .test domain, nothing is ever sent)
export const users = [
  { id: uid(1), email: 'ayesha@saathchalo.test', name: 'Ayesha Khan',  gender: 'female' },
  { id: uid(2), email: 'usman@saathchalo.test',  name: 'Usman Tariq',  gender: 'male' },
  { id: uid(3), email: 'bilal@saathchalo.test',  name: 'Bilal Ahmed',  gender: 'male' },
  { id: uid(4), email: 'sana@saathchalo.test',   name: 'Sana Malik',   gender: 'female' },
  { id: uid(5), email: 'hamza@saathchalo.test',  name: 'Hamza Raza',   gender: 'male' },
  { id: uid(6), email: 'fatima@saathchalo.test', name: 'Fatima Noor',  gender: 'female' },
  { id: uid(7), email: 'ali@saathchalo.test',    name: 'Ali Hassan',   gender: 'male' },
  // These drive in the other cities.
  { id: uid(8), email: 'zara@saathchalo.test',    name: 'Zara Siddiqui', gender: 'female' },
  { id: uid(9), email: 'danish@saathchalo.test',  name: 'Danish Iqbal',  gender: 'male' },
  { id: uid(10), email: 'mahnoor@saathchalo.test', name: 'Mahnoor Shah', gender: 'female' },
  { id: uid(11), email: 'omar@saathchalo.test',   name: 'Omar Farooq',   gender: 'male' },
  { id: uid(12), email: 'iqra@saathchalo.test',   name: 'Iqra Baloch',   gender: 'female' },
  { id: uid(13), email: 'hassan@saathchalo.test', name: 'Hassan Mirza',  gender: 'male' },
]
// Demo emails can't be real university addresses, so these get their badge from the seed.
const students = { ayesha: 'LUMS', usman: 'UCP', sana: 'LUMS', fatima: 'LUMS', hamza: 'LUMS', zara: 'NUST', danish: 'NUST', iqra: 'UET', hassan: 'UET' }
const bios = { ayesha: 'Quiet car, good playlist.', usman: 'Office run, every weekday.', bilal: 'Happy to split fuel.', sana: 'Always on time.', hamza: 'Always a spare helmet.', fatima: 'Morning classes.', ali: 'Evening shift.', zara: 'Happy to split fuel.', danish: 'Cricket after class on Fridays.', mahnoor: 'First month of commuting.', omar: 'Office run, every weekday.', iqra: 'Library opens at eight.', hassan: 'Good company, no loud music.' }
const U = Object.fromEntries(users.map((u) => [u.email.split('@')[0], u.id]))

// Live posts. refresh_demo() moves them every 10 minutes, so somebody is always leaving soon.
const posts = [
  // who, mode, route, part of it (1, 0 = the way back), minutes from now, flex, vehicle, seats, gender, cost, amount, notes
  ['ayesha', 'going', 'johar_liberty',      0, 1,       25, 30, 'car',  3, 'any',   'free',  null, 'Coming back around six if you need a return ride.'],
  ['usman',  'going', 'expo_mmalam',        0, 1,       30, 30, 'car',  3, 'any',   'split', null, 'I wait five minutes at the pickup.'],
  ['bilal',  'going', 'thokar_mall',        0, 1,       35, 30, 'car',  2, 'any',   'split', null, null],
  ['sana',   'going', 'modeltown_fortress', 0, 1,       40, 30, 'car',  2, 'women', 'free',  null, 'Women only, please.'],
  ['hamza',  'going', 'liberty_lums',       0, 1,       20, 15, 'bike', 1, 'any',   'free',  null, 'Always a spare helmet.'],
  ['usman',  'going', 'ucp_packages',       0, 1,       55, 30, 'car',  3, 'any',   'fixed', 150,  null],
  ['ali',    'need',  'expo_mmalam',        0.25, 0.85, 30, 30, null,   1, 'any',   'split', null, 'One small bag.'],
  ['hamza',  'need',  'johar_liberty',      0.1, 0.9,   35, 30, null,   1, 'any',   'free',  null, null],
  ['fatima', 'need',  'thokar_mall',        0.1, 0.9,   35, 30, null,   1, 'any',   'split', null, null],
  ['bilal',  'going', 'johar_liberty',      1, 0,       35, 30, 'car',  3, 'any',   'split', null, null],
  ['ali',    'going', 'expo_mmalam',        1, 0,       30, 30, 'car',  3, 'any',   'free',  null, null],
  ['hamza',  'going', 'thokar_mall',        1, 0,       40, 30, 'car',  2, 'any',   'split', null, null],
  ['ayesha', 'going', 'modeltown_fortress', 1, 0,       25, 30, 'car',  3, 'any',   'free',  null, null],
]

// Two people on every road outside Lahore, one each way.
const crew = ['zara', 'danish', 'mahnoor', 'omar', 'iqra', 'hassan']
cities.forEach((r, i) => {
  posts.push([crew[(2 * i) % 6], 'going', r.key, 0, 1, 30, 30, 'car', 3, 'any', i % 2 ? 'split' : 'free', null, null])
  posts.push([crew[(2 * i + 1) % 6], 'going', r.key, 1, 0, 30, 30, 'car', 2, 'any', i % 2 ? 'free' : 'split', null, null])
})

// Finished rides, so ratings, Ride again and the impact numbers have data.
const history = [
  // driver, rider, route, days ago, rider's part of the route, driver's thumbs up?
  ['ayesha', 'fatima', 'johar_liberty',      1, 0.1, 0.95, true],
  ['ayesha', 'fatima', 'johar_liberty',      4, 0.1, 0.95, true],
  ['ayesha', 'sana',   'johar_liberty',      2, 0.05, 0.8, true],
  ['usman',  'ali',    'expo_mmalam',        1, 0.2, 0.9,  true],
  ['usman',  'bilal',  'expo_mmalam',        3, 0.15, 0.7, true],
  ['bilal',  'ali',    'thokar_mall',        2, 0.05, 0.85, false],
  ['bilal',  'hamza',  'thokar_mall',        4, 0.3, 1,    true],
  ['sana',   'fatima', 'modeltown_fortress', 1, 0, 0.75,   true],
  ['sana',   'ayesha', 'modeltown_fortress', 5, 0.2, 0.95, true],
  ['hamza',  'ali',    'liberty_lums',       3, 0.1, 1,    true],
]

const q = (s) => `'${String(s).replace(/'/g, "''")}'`

const sql = `-- Saath Chalo demo seed. GENERATED by scripts/build-seed.mjs: do not edit by hand.
-- Safe to re-run: it deletes and recreates only the demo users (@saathchalo.test)
-- and everything that belongs to them. Post times refresh by themselves every 10 minutes.
-- Demo login (email + password): any of the emails below, password ${DEMO_PASSWORD}
set search_path = public, extensions;

delete from auth.users where email like '%@saathchalo.test';

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change,
  email_change_token_current, phone_change, phone_change_token, reauthentication_token
) values
${users
  .map(
    (u) =>
      `  ('00000000-0000-0000-0000-000000000000', ${q(u.id)}, 'authenticated', 'authenticated', ${q(u.email)},
   extensions.crypt(${q(DEMO_PASSWORD)}, extensions.gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}', ${q(JSON.stringify({ full_name: u.name, gender: u.gender }))},
   now() - interval '14 days', now(), '', '', '', '', '', '', '', '')`,
  )
  .join(',\n')};

insert into auth.identities (id, provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select gen_random_uuid(), u.id::text, u.id,
       jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true),
       'email', now(), now(), now()
  from auth.users u
 where u.email like '%@saathchalo.test';

-- Demo routes: real Lahore road geometry from OSRM (OpenStreetMap data, ODbL)
create temp table demo_routes (
  key text primary key, origin_label text, dest_label text,
  distance_m int, duration_s int, geom geometry
);
insert into demo_routes values
${[...routes, ...cities]
  .map(
    (r) =>
      `  (${q(r.key)}, ${q(r.origin_label)}, ${q(r.dest_label)}, ${r.distance_m}, ${r.duration_s},
   ST_SetSRID(ST_GeomFromGeoJSON(${q(JSON.stringify(r.geometry))}), 4326))`,
  )
  .join(',\n')};

-- Profiles
update public.profiles p set uni = v.uni, bio = v.bio
  from (values
${users.map((u) => { const k = u.email.split('@')[0]; return `    (${q(u.id)}::uuid, ${students[k] ? q(students[k]) : 'null'}, ${q(bios[k])})` }).join(',\n')}
  ) as v(id, uni, bio) where p.id = v.id;

update public.profiles set rides_count = 4 + right(id::text, 2)::int, thumbs_total = 12, thumbs_up = 11
 where id::text ~ '^a0000000-0000-4000-8000-0000000000(08|09|10|11|12|13)$';

-- Live posts
insert into public.posts (id, user_id, mode, from_label, to_label, from_pt, to_pt, route, distance_m, depart_at, flex_min,
                          repeat_days, vehicle, seats, pref_gender, cost_type, cost_amount, notes)
select v.id::uuid, v.who::uuid, v.mode, case when v.a < v.b then r.origin_label else r.dest_label end, case when v.a < v.b then r.dest_label else r.origin_label end, ST_StartPoint(g)::geography, ST_EndPoint(g)::geography, g::geography,
       ST_Length(g::geography), date_trunc('minute', now()) + make_interval(mins => v.mins), v.flex,
       '{0,1,2,3,4,5,6}', v.vehicle::public.vehicle_t, v.seats, v.gender, v.cost, v.amount::int, v.notes
  from (values
${posts.map(([w, m, k, a, b, mins, flex, veh, seats, g, cost, amt, note], i) => `    (${q(`b0000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`)}, ${q(U[w])}, ${q(m)}, ${q(k)}, ${a}::float8, ${b}::float8, ${mins}, ${flex}, ${veh ? q(veh) : 'null'}, ${seats}, ${q(g)}, ${q(cost)}, ${amt ?? 'null'}, ${note ? q(note) : 'null'})`).join(',\n')}
  ) as v(id, who, mode, route_key, a, b, mins, flex, vehicle, seats, gender, cost, amount, notes)
  join demo_routes r on r.key = v.route_key
  cross join lateral (select case when v.a < v.b then ST_LineSubstring(r.geom, v.a, v.b) else ST_Reverse(ST_LineSubstring(r.geom, v.b, v.a)) end as g) x;
-- The demo people answer by themselves. Switch this off before real users travel with the app.
update public.app_settings set demo_mode = true;
select public.refresh_demo();

-- Ride history
do $$
declare
  h   record;
  s   public.app_settings;
  dp  uuid; rp uuid; cid uuid;
  pts int; at_ timestamptz;
begin
  select * into s from public.app_settings;
  for h in
    select v.*, r.geom, r.origin_label, r.dest_label, ST_LineSubstring(r.geom, v.a, v.b) as rg
      from (values
${history.map(([d, r, k, days, a, b, up]) => `        (${q(U[d])}::uuid, ${q(U[r])}::uuid, ${q(k)}, ${days}, ${a}::float8, ${b}::float8, ${up})`).join(',\n')}
      ) as v(driver, rider, route_key, days_ago, a, b, up)
      join demo_routes r on r.key = v.route_key
  loop
    at_ := now() - make_interval(days => h.days_ago);
    insert into public.posts (user_id, mode, from_label, to_label, from_pt, to_pt, route, distance_m, depart_at, flex_min, vehicle, seats, status, created_at)
    values (h.driver, 'going', h.origin_label, h.dest_label, ST_StartPoint(h.geom)::geography, ST_EndPoint(h.geom)::geography, h.geom::geography,
            ST_Length(h.geom::geography), at_, 15, case when h.route_key = 'liberty_lums' then 'bike' else 'car' end::public.vehicle_t, 1, 'expired', at_)
    returning id into dp;
    insert into public.posts (user_id, mode, from_label, to_label, from_pt, to_pt, route, distance_m, depart_at, flex_min, seats, status, created_at)
    values (h.rider, 'need', h.origin_label, h.dest_label, ST_StartPoint(h.rg)::geography, ST_EndPoint(h.rg)::geography, h.rg::geography,
            ST_Length(h.rg::geography), at_, 15, 1, 'expired', at_)
    returning id into rp;
    insert into public.connections (room, requester_id, rider_id, driver_id, rider_post, driver_post, seats, vehicle, shared_m, status,
                                    ride_at, rider_confirmed, driver_confirmed, started, created_at, connected_at, done_at)
    values (dp, h.rider, h.rider, h.driver, rp, dp, 1, case when h.route_key = 'liberty_lums' then 'bike' else 'car' end::public.vehicle_t,
            ST_Length(h.rg::geography), 'done', at_, true, true, true, at_ - interval '1 hour', at_ - interval '50 minutes', at_ + interval '30 minutes')
    returning id into cid;
    insert into public.ratings (connection_id, rater_id, ratee_id, up, tags)
    values (cid, h.rider, h.driver, h.up, case when h.up then '{On time}'::text[] else '{Late}'::text[] end);
    pts := s.points_per_rider + round(s.points_per_km * ST_Length(h.rg::geography) / 1000)::int;
    insert into public.points_ledger (user_id, delta, reason, connection_id) values (h.driver, pts, 'Shared a ride', cid);
    update public.profiles set points = points + pts, thumbs_total = thumbs_total + 1, thumbs_up = thumbs_up + h.up::int where id = h.driver;
    update public.profiles set rides_count = rides_count + 1 where id in (h.driver, h.rider);
  end loop;
end;
$$;

drop table demo_routes;
`

writeFileSync(join(root, 'supabase/seed.sql'), sql)
console.log(`seed.sql written: ${users.length} users, ${posts.length} live posts, ${history.length} past rides`)
