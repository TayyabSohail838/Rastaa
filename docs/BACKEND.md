# Saath Chalo backend: guide for the frontend

Everything runs on Supabase. There is no custom server: the Next.js app talks to Supabase with `@supabase/supabase-js`.

- **Reads:** `supabase.from('table').select()`. Row Level Security (RLS) decides what each user can see.
- **Writes:** always `supabase.rpc('function_name', { args })`. Direct inserts, updates and deletes are blocked, except a few profile fields.
- **Errors:** every function raises a human-readable message. Show `error.message` directly in a toast.

```bash
npm i @supabase/supabase-js
```
```ts
// lib/supabase.ts
import { createClient } from '@supabase/supabase-js'
export const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,   // the "anon" / "publishable" key, safe in the browser
)
```

---

## 1. Demo accounts and demo search

The seed creates 7 verified users. All of them use the password **`SaathChalo123!`**.

| Email | Name | Gender | Role in the demo |
|---|---|---|---|
| `fatima@saathchalo.test` | Fatima Noor | female | **Main demo rider** |
| `ali@saathchalo.test` | Ali Hassan | male | Rider (shows that men can't see women-only trips) |
| `ayesha@saathchalo.test` | Ayesha Khan | female | Driver: Emporium Mall, Johar Town → Liberty Market, Gulberg |
| `usman@saathchalo.test` | Usman Tariq | male | Driver: Expo Centre → MM Alam Road (same road as Ayesha) |
| `sana@saathchalo.test` | Sana Malik | female | Driver: Model Town → Fortress Stadium (**women-only trip**) |
| `bilal@saathchalo.test` | Bilal Ahmed | male | Driver: Thokar Niaz Baig → GPO, Mall Road |
| `hamza@saathchalo.test` | Hamza Raza | male | Bike: Liberty Market → LUMS, DHA |

Log demo users in with `supabase.auth.signInWithPassword({ email, password })`.

**Demo search** (logged in as Fatima): pickup `31.4718, 74.2788` (Johar Town), drop-off `31.5058, 74.3340` (Gulberg).
It returns **Ayesha and Usman**. Turn women-only mode on and **Usman disappears**.

> Upcoming trips depart 15–40 minutes after the seed runs, and searches only match within ±30 minutes.
> **Re-run the seed shortly before the demo** (see `README.md`).

---

## 2. Auth (real users)

Sign up and sign in with a 6-digit email code. The same code works for both, so you don't need deep links.

```ts
// step 1: send code (creates the user on first use). Pass name + gender at signup.
await supabase.auth.signInWithOtp({
  email,
  options: { data: { full_name: 'Fatima Noor', gender: 'female' } },  // gender: 'female' | 'male' | 'other'
})
// step 2: verify the code the user typed
const { error } = await supabase.auth.verifyOtp({ email, token: code, type: 'email' })
```

- A database trigger creates the profile automatically. Verifying the code sets `profiles.verified = true`, which is the **verified badge**.
- Users can't post or request rides until they're verified.
- If gender wasn't sent at signup, call `rpc('set_gender', { p_gender })`. It can only be set **once**.
- Phone OTP works the same way (`signInWithOtp({ phone })`). It needs an SMS provider (Twilio) or test numbers configured in the dashboard.

---

## 3. Tables you can read

| Table | Who can read | Useful columns |
|---|---|---|
| `profiles` | any signed-in user | `id, full_name, gender, verified, women_only_mode, points, rating_avg, rating_count, avatar_url` |
| `trips` | signed-in users, **filtered by women-only rules** | `id, driver_id, origin_label, dest_label, depart_at, vehicle_type, vehicle_desc, seats_total, seats_available, women_only, status, last_location, route` |
| `ride_requests` | the rider who made it, and that trip's driver | `id, trip_id, rider_id, pickup_label, dropoff_label, status, shared_distance_m, share_token` |
| `ratings` | any signed-in user | `request_id, rater_id, ratee_id, stars, comment` |
| `points_ledger` | own rows only | `delta, reason, created_at` |
| `app_settings` | everyone | `petrol_price_pkr, car_km_per_litre, max_radius_m, …` |

Enums:
- `trip status`: `scheduled → in_progress → completed`, or `cancelled`
- `request status`: `pending → accepted → completed`, or `rejected` / `cancelled`

Signed-in users may update only `full_name`, `avatar_url` and `women_only_mode` on their own profile. Use the RPC below for the women-only toggle, because it gives a friendly error.

> Geography columns (`route`, `last_location`, …) come back from `.select()` as hex WKB, which isn't usable in the frontend.
> For coordinates, use the RPCs below. They return GeoJSON or `{lat, lng}`.

**"My trips" screens**
```ts
// driver: my trips + incoming requests (with rider names)
supabase.from('trips')
  .select('*, ride_requests(*, rider:profiles!ride_requests_rider_id_fkey(full_name, verified, rating_avg))')
  .eq('driver_id', user.id).order('depart_at')
// rider: my requests + trip + driver
supabase.from('ride_requests')
  .select('*, trip:trips(id, origin_label, dest_label, depart_at, status, vehicle_desc, driver:profiles!trips_driver_id_fkey(full_name, verified, rating_avg))')
  .eq('rider_id', user.id).order('created_at', { ascending: false })
```

---

## 4. RPC functions

Call them all with `const { data, error } = await supabase.rpc(name, args)`.

### Driver: get a road route, then post the trip
```ts
// 1. road route from the Edge Function (OSRM; falls back to cached demo routes offline)
const { data: r } = await supabase.functions.invoke('route', {
  body: { from: { lat, lng }, to: { lat, lng } },
})   // r = { source, geometry: GeoJSON LineString, distance_m, duration_s }

// 2. post it
const { data: trip } = await supabase.rpc('create_trip', {
  p_origin_label: 'Emporium Mall, Johar Town',
  p_dest_label: 'Liberty Market, Gulberg',
  p_route: r.geometry,
  p_route_distance_m: r.distance_m,
  p_route_duration_s: r.duration_s,
  p_depart_at: new Date(Date.now() + 20 * 60e3).toISOString(),
  p_seats: 3,                     // bike must be 1
  p_vehicle_type: 'car',          // 'car' | 'bike'
  p_vehicle_desc: 'White Cultus LEA-2231',
  p_women_only: false,            // only female drivers may set true
})
```
`supabase.functions.invoke('route', { body: { list_demo: true } })` returns the 6 demo routes with labels and endpoints. Use them for a "quick pick" dropdown.

### Rider: search (the showpiece)
```ts
const { data: matches } = await supabase.rpc('match_trips', {
  p_pickup_lat, p_pickup_lng, p_drop_lat, p_drop_lng,
  p_depart_at: new Date().toISOString(),  // optional, default now
  p_radius_m: 500,                         // the slider: 100–2000
  p_window_min: 30,                        // optional, ± minutes
})
```
Each match has:
- `trip_id`, `driver_name`, `driver_gender`, `driver_verified`, `driver_rating`, `driver_rating_count`
- `origin_label`, `dest_label`, `depart_at`, `pickup_eta`, `vehicle_type`, `vehicle_desc`, `seats_available`, `women_only`
- `pickup_walk_m`, `drop_walk_m`: walking distance to the route
- `shared_distance_m`
- `pickup_on_route`, `drop_on_route`: `{lat, lng}`, the exact points to stand
- `route`: GeoJSON to draw

Results are sorted by least walking. A trip only matches if the pickup comes **before** the drop-off along the route.

### Rider: request a seat / cancel
```ts
const { data: req } = await supabase.rpc('request_seat', {
  p_trip_id, p_pickup_lat, p_pickup_lng, p_drop_lat, p_drop_lng,
  p_pickup_label: 'Johar Town', p_dropoff_label: 'Gulberg',
})
await supabase.rpc('cancel_request', { p_request_id })   // frees the seat if it was accepted
```

### Driver: respond, run the trip
| RPC | Args | Notes |
|---|---|---|
| `respond_to_request` | `p_request_id, p_accept` | Decrements seats atomically |
| `start_trip` | `p_trip_id` | Pending requests are auto-rejected |
| `update_location` | `p_trip_id, p_lat, p_lng` | Call about **every 5 s** while driving (see §5) |
| `complete_trip` | `p_trip_id` | Returns `{ riders, km_shared, pkr_saved, co2_kg_saved, points_awarded, gps_verified }`. Show it as the "Ride complete!" card |
| `cancel_trip` | `p_trip_id` | Only before starting |

**Points:** 10 per rider plus 1 per km shared. They're awarded only if the driver's last GPS position is **within 1.5 km of the destination**, as basic anti-fraud.

### After the ride
| RPC | Args | Returns |
|---|---|---|
| `rate_ride` | `p_request_id, p_stars (1-5), p_comment?` | Rider rates driver, or driver rates rider, once each |
| `set_women_only_mode` | `p_enabled` | Female users only. **This is the live demo toggle** |
| `my_impact` | none | `{ points, rating, rides_taken, km_as_rider, pkr_saved, riders_helped, km_shared_as_driver, co2_kg_saved }` |
| `community_impact` | none (**works logged out**) | `{ rides_shared, km_shared, pkr_saved, co2_kg_saved, litres_saved, car_trips_avoided, active_drivers, members, open_trips, petrol_price_pkr }` |
| `leaderboard` | `p_limit?` | `[{ user_id, full_name, points, riders_helped, verified }]` |
| `get_shared_trip` | `p_token` (**works logged out**) | See §6 |

---

## 5. Live tracking (Realtime broadcast)

The channel is **`trip:<trip_id>`** and the event is **`location`**.

**Driver** (after `start_trip`):
```ts
const ch = supabase.channel(`trip:${tripId}`)
ch.subscribe()
// on every GPS update (navigator.geolocation.watchPosition) or simulation tick:
ch.send({ type: 'broadcast', event: 'location',
          payload: { lat, lng, heading, speed_kmh, at: new Date().toISOString() } })
// every ~5 s also persist it (share page + GPS check for points):
supabase.rpc('update_location', { p_trip_id: tripId, p_lat: lat, p_lng: lng })
```

**Rider / share page:**
```ts
supabase.channel(`trip:${tripId}`)
  .on('broadcast', { event: 'location' }, ({ payload }) => moveMarker(payload.lat, payload.lng))
  .subscribe()
```

**Demo tip:** nobody can actually drive during the pitch, so add a **"Simulate drive"** button. It walks the marker along the trip's route coordinates, about 1 point every 300 ms. The route comes from `match_trips().route` or `get_shared_trip().route`. On each step, send the broadcast; on every 10th step, call `update_location`. The last step must be the destination so `complete_trip` awards points.

**DB changes** (new requests, accept/reject) can update in real time too:
```ts
supabase.channel('my-requests')
  .on('postgres_changes', { event: '*', schema: 'public', table: 'ride_requests' }, refetch)
  .subscribe()
```
RLS applies, so each user only receives their own rows.

---

## 6. Share-trip link (no login)

Each request has a `share_token`. Once the driver accepts, the rider shares `https://<app>/share/<share_token>`, for example to WhatsApp:
```ts
const url = `${location.origin}/share/${req.share_token}`
window.open(`https://wa.me/?text=${encodeURIComponent('Track my Saath Chalo ride: ' + url)}`)
```
The `/share/[token]` page works for logged-out family members:
```ts
const { data } = await supabase.rpc('get_shared_trip', { p_token: token })
// null when the link is invalid or the ride hasn't been accepted yet
// { trip_id, realtime_channel, trip_status, request_status, driver_name, driver_verified, driver_rating,
//   rider_name, vehicle_type, vehicle_desc, depart_at, started_at, completed_at,
//   pickup_label, dropoff_label, pickup, dropoff, last_location, last_location_at, route }
```
Subscribe to `data.realtime_channel` for the moving dot. Also poll `get_shared_trip` every 5 s as a fallback.

---

## 7. Impact panel numbers

For each completed ride, the fuel saved is `shared km ÷ km-per-litre` (12 for a car, 40 for a bike).

- **PKR saved** = litres × `petrol_price_pkr`
- **CO₂** = litres × 2.31 kg
- **Car trips avoided** = completed rides

> `petrol_price_pkr` defaults to **265 as a placeholder. Update it to the current price** before the demo:
> `update app_settings set petrol_price_pkr = <price>;` (SQL editor).

---

## 8. TypeScript types (optional)
```bash
npx supabase gen types typescript --linked > lib/database.types.ts
```
Then use `createClient<Database>(…)` to get autocomplete for every table and RPC.

## 9. Known limitations (be honest if judges ask)
- **Verification:** verification is email or phone OTP only. There's no CNIC/NADRA check, which is planned for later.
- **Gender:** gender is self-declared at signup. It can't be changed afterwards, but nothing proves it's true.
- **Realtime privacy:** broadcast channels are public by trip id. The id is an unguessable UUID; private channels with Realtime Authorization are the next step.
- **Points:** points can't be redeemed yet. The sponsor and partner model is the business plan, not built.
