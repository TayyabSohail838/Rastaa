# Rastaa backend: guide for the frontend

The backend is Supabase. It now follows `docs/dashboard.md`, and functions return JSON in the shapes of `web/lib/types.ts`, and the dashboard already uses it: `web/lib/backend.ts` makes the calls below and puts the answers in the store. Live tracking is in `web/lib/track.ts`, and points and savings are on `/impact`. Still without a screen: the share page.

- Call everything with `supabase.rpc(name, args)`. Tables can't be written directly.
- Every error has a message you can show as it is: `toast(error.message)`.
- The client already exists: `supabase` in `web/lib/auth.ts`.

## 1. Store action → backend call

| In `store.ts` | Call | Notes |
|---|---|---|
| load profile | `my_profile()` | Returns `Profile`, plus `points`, `womenOnlyMode`, `rides`, `thumbsUp` |
| `setProfile` | `save_profile({ p })` | Send only what changed: `name, bio, prefs, places, emergency`. Debounce typing |
| gender | `set_gender({ p_gender })` | Once only |
| load posts | `my_posts()` | `Post[]` |
| `publish` | `save_post({ p, p_id? })` | `p` is `NewPost` unchanged, including `route`. `p_id` edits. Returns the `Post` |
| `publish` with `direct` | `save_post`, then `connect_again({ p_my_post, p_user })` | Only for people they have finished a ride with |
| `patchPost` (pause) | `set_post_status({ p_id, p_status })` | `'live'` or `'paused'` |
| `deletePost` | `delete_post({ p_id })` | |
| `nearby()` in mock | `nearby_posts({ p_mode, p_lat, p_lng, p_km? })` | `Other[]`. `p_mode` is the user's own mode |
| `alongRoute()` + `findMatches()` | `post_matches({ p_post })` | `Match[]`, best first |
| load connections | `my_connections()` | `Connection[]`. Also moves rides to `live` / `done` and sends reminders |
| `connect` | `connect_posts({ p_my_post, p_their_post })` | Returns the connection id. Accepts if they had already asked |
| `answer` | `answer_connection({ p_id, p_yes })` | |
| `cancel` | `cancel_connection({ p_id })` | Also backs out of an accepted ride before it starts |
| `send` | `send_message({ p_room, p_text })` | |
| `setPickup` | `set_pickup({ p_room, p_place })` | `p_place` is a `Place` |
| `setTime` | `set_ride_time({ p_room, p_time })` | The others must confirm again |
| `confirm` | `confirm_ride({ p_room })` | `true` when a ride got scheduled |
| `arrive` | `set_arrival({ p_room, p_arrival })` | Also posts the chat message |
| `finish` | `finish_ride({ p_room })` | `{ rides, kmShared, pkrSaved, co2KgSaved, pointsAwarded }` |
| `rate` | `rate_ride({ p_id, p_up, p_tags })` | `p_id` is the connection id |
| `block` / unblock | `block_user({ p_user })`, `unblock_user({ p_user })`, `my_blocks()` | |
| report | `report_user({ p_user, p_reason })` | |
| mark notices read | `mark_notices_read({ p_ids? })` | No ids marks all |

New, no screen yet: `my_impact()`, `leaderboard({ p_limit })`, `community_impact()` (works logged out, good for the landing page), `set_women_only_mode({ p_enabled })`.

## 2. Chat and notices

These two are read as tables. RLS returns only what the user may see.

```ts
const { data } = await supabase.from('messages').select('*').eq('room', room).order('created_at')
// → Message: from = sender_id === myId ? 'me' : sender_id ?? 'system', text = body, at = Date.parse(created_at), kind, place

const { data } = await supabase.from('notices').select('*').order('created_at', { ascending: false }).limit(40)
// → Notice: text = body, at = Date.parse(created_at), open = open_kind ? { kind: open_kind, id: open_id } : undefined
```

## 3. Live updates

```ts
supabase.channel('me')
  .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, addMessage)
  .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notices' }, addNoticeAndToast)
  .on('postgres_changes', { event: '*', schema: 'public', table: 'connections' }, reloadConnections)
  .subscribe()
```

Other people's posts are private, so they have no live feed. Refresh `nearby_posts`, `post_matches` and `my_connections` in the existing 15 second `tick()`, and when a `match` notice arrives.

**Driver's moving dot.** While a ride is `live`, the driver sends the position to channel `ride:<room>` and saves it about every 5 seconds:

```ts
const ch = supabase.channel(`ride:${room}`)
ch.send({ type: 'broadcast', event: 'location', payload: { lat, lng } })
supabase.rpc('update_location', { p_room: room, p_lat: lat, p_lng: lng })
```

The rider listens with `.on('broadcast', { event: 'location' }, …)`. For the pitch, add a "Simulate drive" button that walks the route; end it at the rider's destination, or the driver earns no points.

**Share link.** `connection.shareToken` opens `/share/<token>` without login: `get_shared_ride({ p_token })`. It works once the ride is scheduled, and returns null otherwise.

## 4. What differs from the mock

- `person.thumbsUp` is missing until someone has been rated. Show "New" instead of a percentage.
- `person.name` is the first name only. `person.verified` means a confirmed university email.
- Before both accept, the other person's post has empty labels, no notes, and about 250 m cut off each end of the route. After that it is complete.
- `pref.gender` can only be the user's own gender: only women can choose "Women only", only men "Men only". Hide the other option.
- A post that already has a scheduled or finished ride can't be edited. Offer a new post.
- Extra fields on `Connection`: `theyConfirmed`, `theirArrival`, `seats`, `shareToken`, `driverLocation`. Extra on `Post`: `seatsLeft`.
- An unfinished ride closes 2 hours after its start. It can be rated, but earns no points and doesn't count in the impact numbers.

## 5. University email and phone

**Now (no mail service):** "Confirm email" is off, so an address can be made up. The university badge is therefore only given when Google proves the address: the person signs in with their university's Google account. If somebody already made a password account with that address, its password stops working and it is signed out.

**Later (with SMTP):** switch "Confirm email" on, put `{{ .Token }}` in the "Confirm signup" template, and run `update app_settings set emails_proven = true;`. Confirmed addresses then count, and the app shows the code steps by itself. Accounts made before that were never checked, so look through them first. Supabase sends the code:

```ts
await supabase.auth.updateUser({ email: 'me@nust.edu.pk' })                      // sends a code
await supabase.auth.verifyOtp({ email: 'me@nust.edu.pk', token, type: 'email_change' })
await supabase.rpc('my_profile')                                                 // emailStatus: 'verified', uni: 'NUST'
```

This becomes the user's login email. The "Change email address" template must show `{{ .Token }}`. With "Secure email change" switched on in Supabase, the old address has to confirm as well.

Phone works the same way (`updateUser({ phone })`, type `phone_change`), but needs a paid SMS provider. Hide that row until there is one.

## 6. Demo accounts

Password for all: `SaathChalo123!`, with `supabase.auth.signInWithPassword`. They also work on the login page.

| Email | Who |
|---|---|
| `fatima@saathchalo.test` | Rider, LUMS |
| `ayesha@saathchalo.test` | Drives Johar Town → Liberty |
| `usman@saathchalo.test` | Drives Expo Centre → MM Alam Road, mostly the same road as Ayesha |
| `sana@saathchalo.test` | Drives Model Town → Fortress, women only |
| `bilal@`, `hamza@`, `ali@saathchalo.test` | More drivers and riders |

Demo search: as Fatima, post a request from `31.4718, 74.2788` to `31.5058, 74.3340`, leaving in about 30 minutes. Ayesha and Usman match. With women-only mode on, Usman disappears.

## 7. Limits to know

- Gender is what the user says at signup.
- Anyone who knows a ride's room id can listen to its live location. The id can't be guessed.
- Reports are stored in the `reports` table; there is no admin screen.
- Points can't be redeemed yet.

## Demo drivers, guests and spoken rides

- **Demo drive.** `start_demo_ride({ p_room })` starts a confirmed ride with a demo person now, whatever time it was planned for. A demo driver then follows their road in 90 seconds to 3 minutes. `connection.demoDrive` is `{ elapsed, total }` in seconds; the app moves the car itself and the server works out the same place for the share page.
- **Guests.** The demo buttons call `signInAnonymously`, so every visitor has a private account (`my_profile().guest`). Switch on *Authentication → Sign In / Providers → Allow anonymous sign-ins*; without it everyone shares the two demo accounts. Guests see demo people and each other, never real members, and are deleted after two days.
- **Tracking** opens 45 minutes before a ride.
- **Say it.** `web/app/api/ride` sends the sentence to Gemini (`GEMINI_API_KEY`) or, without that key, Claude (`ANTHROPIC_API_KEY`) (server only, signed-in users, 30 an hour each). Without a key or an answer, `web/lib/rideWords.ts` reads it with rules.
