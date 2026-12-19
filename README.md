# Saath Chalo: backend

A free ride-sharing app for Pakistan. Drivers post their road route, and riders whose pickup and drop-off lie along it get a free seat.
The backend is Supabase: Postgres + PostGIS, Auth, Realtime, and an Edge Function.

**Frontend developers: read [docs/BACKEND.md](docs/BACKEND.md).** It covers every API call, the demo accounts and the demo script.

## What's here
| Path | What |
|---|---|
| `supabase/migrations/` | Schema, RLS, and all API functions. The `20261219` files replace the first ride model with posts, connections and chat |
| `supabase/seed.sql` | Demo users, Lahore trips and ride history. Generated, so don't edit it |
| `supabase/functions/route/` | Edge Function: road routes from OSRM, with an offline fallback |
| `supabase/functions/_shared/demo-routes.json` | 6 real Lahore road routes, used by both the seed and the fallback |
| `scripts/build-seed.mjs` | Regenerates `seed.sql` (personas, trips, history) |
| `tests/` | 18 backend tests on in-memory Postgres + PostGIS (no Docker needed) |

## Setup (hosted Supabase, ~10 minutes)
1. Create a free project at supabase.com. Note the **project ref**, the **database password**, and from *Project Settings → API* the **URL** and **anon key**.
2. Push the schema:
   ```bash
   npx supabase login
   npx supabase link --project-ref <project-ref>
   npx supabase db push
   ```
3. Load demo data: open *SQL Editor*, paste the contents of `supabase/seed.sql`, and click Run.
   Demo post times refresh by themselves every 10 minutes (`refresh_demo()`, run by pg_cron). Run the seed again only to wipe test chats and rides.
   The seed also switches on **demo mode**: invented people answer requests by themselves and turn up on any route. Before real users travel with the app, run `update app_settings set demo_mode = false; select refresh_demo();`
4. Deploy the routing function: `npx supabase functions deploy route`
5. Dashboard settings:
   - *Authentication → Sign In / Providers → Email*: keep it enabled. Then go to *Authentication → Email Templates* and make the magic link template show `{{ .Token }}`, so users receive a 6-digit code.
   - *Realtime → Settings*: make sure public channels are allowed. Live tracking uses broadcast.
   - SQL editor: `update app_settings set petrol_price_pkr = <current price>;`
6. Give your frontend teammate `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` (see `.env.example`).

## Development
```bash
npm install
npm test             # runs migrations + seed + 18 tests in PGlite (in-memory Postgres + PostGIS)
npm run seed:build   # after editing personas/trips in scripts/build-seed.mjs
```
With Docker installed, `npx supabase start` also runs the full stack locally and applies the migrations and seed automatically.

## Landing page (`web/`)
Next.js + React Three Fiber, built from [docs/Desgin.md](docs/Desgin.md).
```bash
cd web
npm install
npm run dev      # http://localhost:3000
```
Sign copy and positions live in `web/lib/scenes.ts`; colours are in `web/app/globals.css` and `web/components/landing/ink.tsx`.
Add `?view=flat` to the URL to preview the version for devices that can't run 3D.

### Log in and sign up
`/login` and `/signup` use Supabase email codes (no passwords). To switch on real accounts, copy `.env.example` to `web/.env.local`, fill in the two values, and restart `npm run dev`. The email template must show `{{ .Token }}` (setup step 5).
Without those values, `npm run dev` shows the screens in preview mode: any 6 digits work and nothing is sent. A production build shows "Accounts aren't switched on yet" instead.

### Dashboard
`/dashboard`, `/rides`, `/ride-again`, `/impact` (points and savings) and `/profile`, built from [docs/dashboard.md](docs/dashboard.md). Logging in takes you there.
With the two Supabase values in `web/.env.local`, everything is real: `web/lib/backend.ts` replaces the actions in `web/lib/store.ts` with backend calls and listens for live updates. Without them, `npm run dev` runs a demo with invented people (`web/lib/mock.ts`), saved in this browser only.
Map tiles come from OpenFreeMap, place search from Photon and road routes from the public OSRM server, so those parts need internet.
