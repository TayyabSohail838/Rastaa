// Backend tests: run with `npm test` (no Docker needed, uses PGlite + PostGIS).
import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { createDb, as } from './db.mjs'

const ID = {
  ayesha: 'a0000000-0000-4000-8000-000000000001',
  usman: 'a0000000-0000-4000-8000-000000000002',
  sana: 'a0000000-0000-4000-8000-000000000004',
  fatima: 'a0000000-0000-4000-8000-000000000006',
  ali: 'a0000000-0000-4000-8000-000000000007',
}
// The documented demo search (docs/BACKEND.md): Johar Town -> Gulberg
const SEARCH = { p_pickup_lat: 31.4718, p_pickup_lng: 74.2788, p_drop_lat: 31.5058, p_drop_lng: 74.334 }
const AYESHA_DEST = { lat: 31.5104, lng: 74.3416 }

let db
before(async () => {
  db = await createDb()
})

// call an RPC the way supabase-js does (named args) as a given user
async function rpc(userId, fn, args = {}) {
  const keys = Object.keys(args)
  const sql = `select * from public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')})`
  return as(db, userId, async (tx) => (await tx.query(sql, Object.values(args))).rows)
}
const select = (userId, sql, params = []) => as(db, userId, async (tx) => (await tx.query(sql, params)).rows)
const ayeshaTrip = async () =>
  (await db.query(`select id from trips where driver_id = $1 and status = 'scheduled' and origin_label like 'Emporium%'`, [ID.ayesha])).rows[0].id

test('anon cannot read tables but can read community impact', async () => {
  await assert.rejects(select(null, 'select * from trips'), /permission denied/)
  await assert.rejects(select(null, 'select * from profiles'), /permission denied/)
  const [{ community_impact: c }] = await rpc(null, 'community_impact')
  assert.equal(c.rides_shared, 10)
  assert.ok(c.pkr_saved > 0 && c.co2_kg_saved > 0 && c.km_shared > 0)
})

test('match_trips finds overlapping routes in the right direction', async () => {
  const rows = await rpc(ID.fatima, 'match_trips', SEARCH)
  const drivers = rows.map((r) => r.driver_name).sort()
  assert.deepEqual(drivers, ['Ayesha Khan', 'Usman Tariq'])
  for (const r of rows) {
    assert.ok(r.pickup_fraction < r.drop_fraction)
    assert.ok(r.pickup_walk_m <= 500 && r.drop_walk_m <= 500)
    assert.ok(r.shared_distance_m > 5000)
    assert.equal(r.route.type, 'LineString')
    assert.ok(r.pickup_on_route.lat && r.drop_on_route.lng)
  }
})

test('match_trips rejects the opposite direction', async () => {
  const rows = await rpc(ID.fatima, 'match_trips', {
    p_pickup_lat: SEARCH.p_drop_lat, p_pickup_lng: SEARCH.p_drop_lng,
    p_drop_lat: SEARCH.p_pickup_lat, p_drop_lng: SEARCH.p_pickup_lng,
  })
  assert.equal(rows.length, 0)
})

test('radius slider and time window filter results', async () => {
  // pickup ~1 km away from the routes
  const far = { ...SEARCH, p_pickup_lat: SEARCH.p_pickup_lat - 0.009 }
  assert.equal((await rpc(ID.fatima, 'match_trips', { ...far, p_radius_m: 500 })).length, 0)
  assert.ok((await rpc(ID.fatima, 'match_trips', { ...far, p_radius_m: 1500 })).length > 0)
  const later = new Date(Date.now() + 3 * 3600e3).toISOString()
  assert.equal((await rpc(ID.fatima, 'match_trips', { ...SEARCH, p_depart_at: later })).length, 0)
})

test('women-only mode hides male drivers, enforced by the database', async () => {
  await rpc(ID.fatima, 'set_women_only_mode', { p_enabled: true })
  try {
    const rows = await rpc(ID.fatima, 'match_trips', SEARCH)
    assert.deepEqual(rows.map((r) => r.driver_name), ['Ayesha Khan'])
    // not just the function: a raw select can't see male drivers' trips either
    const genders = new Set((await select(ID.fatima, 'select driver_gender from trips')).map((r) => r.driver_gender))
    assert.deepEqual([...genders], ['female'])
    // and requesting a hidden trip pretends it doesn't exist
    const usmanTrip = (await db.query(`select id from trips where driver_id=$1 and status='scheduled' limit 1`, [ID.usman])).rows[0].id
    await assert.rejects(
      rpc(ID.fatima, 'request_seat', { p_trip_id: usmanTrip, p_pickup_lat: SEARCH.p_pickup_lat, p_pickup_lng: SEARCH.p_pickup_lng, p_drop_lat: SEARCH.p_drop_lat, p_drop_lng: SEARCH.p_drop_lng }),
      /Trip not found/,
    )
  } finally {
    await rpc(ID.fatima, 'set_women_only_mode', { p_enabled: false })
  }
})

test("women_only trips are invisible to men; men can't enable women-only mode", async () => {
  const aliSees = await select(ID.ali, `select 1 from trips where women_only`)
  const fatimaSees = await select(ID.fatima, `select 1 from trips where women_only`)
  assert.equal(aliSees.length, 0)
  assert.equal(fatimaSees.length, 1)
  await assert.rejects(rpc(ID.ali, 'set_women_only_mode', { p_enabled: true }), /female riders only/)
})

test('clients cannot write tables directly', async () => {
  await assert.rejects(select(ID.fatima, `update profiles set points = 9999 where id = $1`, [ID.fatima]), /permission denied/)
  await assert.rejects(select(ID.fatima, `update profiles set gender = 'male' where id = $1`, [ID.fatima]), /permission denied/)
  await assert.rejects(select(ID.fatima, `delete from trips`), /permission denied/)
  await assert.rejects(select(ID.fatima, `insert into points_ledger (user_id, delta, reason) values ($1, 5, 'x')`, [ID.fatima]), /permission denied/)
  // allowed: editing own name, but not someone else's
  await select(ID.fatima, `update profiles set full_name = 'Fatima N.' where id = $1`, [ID.fatima])
  await select(ID.fatima, `update profiles set full_name = 'hacked' where id = $1`, [ID.ali])
  const names = (await db.query(`select id, full_name from profiles where id in ($1,$2)`, [ID.fatima, ID.ali])).rows
  assert.equal(names.find((r) => r.id === ID.fatima).full_name, 'Fatima N.')
  assert.equal(names.find((r) => r.id === ID.ali).full_name, 'Ali Hassan')
  await db.query(`update profiles set full_name = 'Fatima Noor' where id = $1`, [ID.fatima])
})

test('full ride: request, accept, live location, share link, complete, points, rating', async () => {
  const tripId = await ayeshaTrip()
  const [req] = await rpc(ID.fatima, 'request_seat', {
    p_trip_id: tripId, p_pickup_lat: SEARCH.p_pickup_lat, p_pickup_lng: SEARCH.p_pickup_lng,
    p_drop_lat: SEARCH.p_drop_lat, p_drop_lng: SEARCH.p_drop_lng,
    p_pickup_label: 'Johar Town', p_dropoff_label: 'Gulberg',
  })
  assert.equal(req.status, 'pending')
  await assert.rejects(
    rpc(ID.fatima, 'request_seat', { p_trip_id: tripId, p_pickup_lat: SEARCH.p_pickup_lat, p_pickup_lng: SEARCH.p_pickup_lng, p_drop_lat: SEARCH.p_drop_lat, p_drop_lng: SEARCH.p_drop_lng }),
    /already have a request/,
  )

  // the driver sees it; another driver doesn't
  assert.equal((await select(ID.ayesha, 'select 1 from ride_requests where id = $1', [req.id])).length, 1)
  assert.equal((await select(ID.usman, 'select 1 from ride_requests where id = $1', [req.id])).length, 0)
  await assert.rejects(rpc(ID.usman, 'respond_to_request', { p_request_id: req.id, p_accept: true }), /Request not found/)

  const [acc] = await rpc(ID.ayesha, 'respond_to_request', { p_request_id: req.id, p_accept: true })
  assert.equal(acc.status, 'accepted')
  assert.equal((await db.query('select seats_available from trips where id=$1', [tripId])).rows[0].seats_available, 2)

  // share link works without login once accepted
  const [{ get_shared_trip: shared }] = await rpc(null, 'get_shared_trip', { p_token: req.share_token })
  assert.equal(shared.driver_name, 'Ayesha')
  assert.equal(shared.realtime_channel, `trip:${tripId}`)
  const [{ get_shared_trip: nothing }] = await rpc(null, 'get_shared_trip', { p_token: 'not-a-token' })
  assert.equal(nothing, null)

  await assert.rejects(rpc(ID.ayesha, 'update_location', { p_trip_id: tripId, p_lat: 31.48, p_lng: 74.29 }), /not in progress/)
  await rpc(ID.ayesha, 'start_trip', { p_trip_id: tripId })
  await assert.rejects(rpc(ID.fatima, 'update_location', { p_trip_id: tripId, p_lat: 31.48, p_lng: 74.29 }), /not in progress/)
  await rpc(ID.ayesha, 'update_location', { p_trip_id: tripId, p_lat: AYESHA_DEST.lat, p_lng: AYESHA_DEST.lng })

  const [{ get_shared_trip: live }] = await rpc(null, 'get_shared_trip', { p_token: req.share_token })
  assert.equal(live.trip_status, 'in_progress')
  assert.ok(Math.abs(live.last_location.lat - AYESHA_DEST.lat) < 1e-6)

  const [{ my_impact: fatimaBefore }] = await rpc(ID.fatima, 'my_impact')
  const pointsBefore = (await db.query('select points from profiles where id=$1', [ID.ayesha])).rows[0].points
  const [{ complete_trip: summary }] = await rpc(ID.ayesha, 'complete_trip', { p_trip_id: tripId })
  assert.equal(summary.riders, 1)
  assert.equal(summary.gps_verified, true)
  assert.ok(summary.points_awarded > 10 && summary.pkr_saved > 0)
  const pointsAfter = (await db.query('select points from profiles where id=$1', [ID.ayesha])).rows[0].points
  assert.equal(pointsAfter - pointsBefore, summary.points_awarded)

  await rpc(ID.fatima, 'rate_ride', { p_request_id: req.id, p_stars: 4, p_comment: 'Safe driver' })
  await assert.rejects(rpc(ID.fatima, 'rate_ride', { p_request_id: req.id, p_stars: 5 }), /already rated/)
  const [{ my_impact: mine }] = await rpc(ID.fatima, 'my_impact')
  assert.equal(mine.rides_taken, fatimaBefore.rides_taken + 1) // seed already has 2 past rides
  assert.ok(mine.pkr_saved > fatimaBefore.pkr_saved)
})

test('no points without GPS proof of reaching the destination', async () => {
  const usmanTrip = (await db.query(`select id from trips where driver_id=$1 and status='scheduled' and origin_label like 'Expo%'`, [ID.usman])).rows[0].id
  const [req] = await rpc(ID.ali, 'request_seat', { p_trip_id: usmanTrip, ...SEARCH })
  await rpc(ID.usman, 'respond_to_request', { p_request_id: req.id, p_accept: true })
  await rpc(ID.usman, 'start_trip', { p_trip_id: usmanTrip }) // never moves
  const [{ complete_trip: s }] = await rpc(ID.usman, 'complete_trip', { p_trip_id: usmanTrip })
  assert.equal(s.gps_verified, false)
  assert.equal(s.points_awarded, 0)
})

test('create_trip validates input; cancelling frees seats', async () => {
  const route = { type: 'LineString', coordinates: [[74.2788, 31.4718], [74.30, 31.49], [74.334, 31.5058]] }
  const depart = new Date(Date.now() + 15 * 60e3).toISOString()
  const base = { p_origin_label: 'A', p_dest_label: 'B', p_route: JSON.stringify(route), p_depart_at: depart }

  await assert.rejects(rpc(ID.ali, 'create_trip', { ...base, p_seats: 2, p_women_only: true }), /Only female drivers/)
  await assert.rejects(rpc(ID.ali, 'create_trip', { ...base, p_seats: 2, p_vehicle_type: 'bike' }), /bike can carry 1/)
  await assert.rejects(rpc(ID.ali, 'create_trip', { ...base, p_seats: 2, p_route: '{"type":"Point","coordinates":[74,31]}' }), /GeoJSON LineString/)

  const [trip] = await rpc(ID.ali, 'create_trip', { ...base, p_seats: 2 })
  assert.ok(trip.route_distance_m > 5000) // computed from geometry when not given
  const [req] = await rpc(ID.fatima, 'request_seat', { p_trip_id: trip.id, p_pickup_lat: 31.4718, p_pickup_lng: 74.2788, p_drop_lat: 31.5058, p_drop_lng: 74.334 })
  await rpc(ID.ali, 'respond_to_request', { p_request_id: req.id, p_accept: true })
  assert.equal((await db.query('select seats_available from trips where id=$1', [trip.id])).rows[0].seats_available, 1)
  await rpc(ID.fatima, 'cancel_request', { p_request_id: req.id })
  assert.equal((await db.query('select seats_available from trips where id=$1', [trip.id])).rows[0].seats_available, 2)
  await rpc(ID.ali, 'cancel_trip', { p_trip_id: trip.id })
})

test('unverified users cannot post or request rides', async () => {
  const id = 'b0000000-0000-4000-8000-000000000001'
  await db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, 'new@saathchalo.test', '{"full_name":"New User","gender":"female"}')`, [id])
  const [p] = (await db.query('select verified, gender from profiles where id=$1', [id])).rows
  assert.deepEqual(p, { verified: false, gender: 'female' })
  const tripId = (await db.query(`select id from trips where status='scheduled' and not women_only limit 1`)).rows[0].id
  await assert.rejects(rpc(id, 'request_seat', { p_trip_id: tripId, ...SEARCH }), /Verify your email/)
  // confirming the email flips the badge
  await db.query('update auth.users set email_confirmed_at = now() where id=$1', [id])
  assert.equal((await db.query('select verified from profiles where id=$1', [id])).rows[0].verified, true)
})
