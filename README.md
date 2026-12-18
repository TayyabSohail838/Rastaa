# Saath Chalo: backend

A free ride-sharing app for Pakistan. Drivers post their road route, and riders whose pickup and drop-off lie along it get a free seat.
The backend is Supabase: Postgres + PostGIS, Auth, Realtime, and an Edge Function.

**Frontend developers: read [docs/BACKEND.md](docs/BACKEND.md).** It covers every API call, the demo accounts and the demo script.

## What's here
| Path | What |
|---|---|
| `supabase/migrations/` | Schema, RLS (women-only rules), and all API functions |
| `supabase/seed.sql` | Demo users, Lahore trips and ride history. Generated, so don't edit it |
| `supabase/functions/route/` | Edge Function: road routes from OSRM, with an offline fallback |
| `supabase/functions/_shared/demo-routes.json` | 6 real Lahore road routes, used by both the seed and the fallback |
| `scripts/build-seed.mjs` | Regenerates `seed.sql` (personas, trips, history) |
| `tests/` | 11 backend tests on in-memory Postgres + PostGIS (no Docker needed) |

## Setup (hosted Supabase, ~10 minutes)
1. Create a free project at supabase.com. Note the **project ref**, the **database password**, and from *Project Settings → API* the **URL** and **anon key**.
2. Push the schema:
   ```bash
   npx supabase login
   npx supabase link --project-ref <project-ref>
   npx supabase db push
   ```
3. Load demo data: open *SQL Editor*, paste the contents of `supabase/seed.sql`, and click Run.
   **Run it again about 10 minutes before the demo** so trip departure times are fresh.
4. Deploy the routing function: `npx supabase functions deploy route`
5. Dashboard settings:
   - *Authentication → Sign In / Providers → Email*: keep it enabled. Then go to *Authentication → Email Templates* and make the magic link template show `{{ .Token }}`, so users receive a 6-digit code.
   - *Realtime → Settings*: make sure public channels are allowed. Live tracking uses broadcast.
   - SQL editor: `update app_settings set petrol_price_pkr = <current price>;`
6. Give your frontend teammate `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` (see `.env.example`).

## Development
```bash
npm install
npm test             # runs migrations + seed + 11 tests in PGlite (in-memory Postgres + PostGIS)
npm run seed:build   # after editing personas/trips in scripts/build-seed.mjs
```
With Docker installed, `npx supabase start` also runs the full stack locally and applies the migrations and seed automatically.
