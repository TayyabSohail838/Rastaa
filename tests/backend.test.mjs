// Backend tests: run with `npm test` (no Docker needed, uses PGlite + PostGIS).
import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createDb, as } from './db.mjs'

const id = (n) => `a0000000-0000-4000-8000-00000000000${n}`
const ID = { ayesha: id(1), usman: id(2), bilal: id(3), sana: id(4), hamza: id(5), fatima: id(6), ali: id(7) }
const { routes } = JSON.parse(readFileSync(new URL('../supabase/functions/_shared/demo-routes.json', import.meta.url), 'utf8'))
const road = routes.find((r) => r.key === 'johar_liberty').geometry.coordinates
const part = road.slice(20, -20)
const at = ([lng, lat], label) => ({ lat, lng, label })
const soon = (min) => new Date(Date.now() + min * 60e3).toISOString()
const newPost = (over = {}) => ({
  mode: 'need', from: at(part[0], 'Secret House 7'), to: at(part.at(-1), 'Secret Office'), time: soon(40), flexMin: 30, repeatDays: [],
  seats: 1, prefs: { gender: 'any', verifiedOnly: false, cost: { type: 'free' } }, notes: 'private note', route: part, ...over,
})

let db
before(async () => {
  db = await createDb()
  await db.query('update app_settings set demo_mode = false') // its own tests switch it on
  await db.query(`update posts set status = 'live' where id::text like 'b0000000%'`)
})

async function call(user, fn, args = {}) {
  const keys = Object.keys(args)
  const vals = Object.values(args).map((v) => (v && typeof v === 'object' && !Array.isArray(v) ? JSON.stringify(v) : v))
  const rows = await as(db, user, async (tx) => (await tx.query(`select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`, vals)).rows)
  return rows[0]?.r
}
const select = (user, sql, params = []) => as(db, user, async (tx) => (await tx.query(sql, params)).rows)
const sql = async (q, p = []) => (await db.query(q, p)).rows
const conn = async (user, cid) => (await call(user, 'my_connections')).find((c) => c.id === cid)
const livePost = async (user, mode, label = '%') =>
  (await sql(`select id from posts where user_id=$1 and mode=$2 and status='live' and from_label like $3 limit 1`, [user, mode, label]))[0].id
/** A new post for each user, connected to each other. Returns ids. */
async function pair(rider, driver, { time = 40 } = {}) {
  const rp = (await call(rider, 'save_post', { p: newPost({ time: soon(time) }) })).id
  const dp = (await call(driver, 'save_post', { p: newPost({ mode: 'going', vehicle: 'car', seats: 2, route: road, from: at(road[0], 'D start'), to: at(road.at(-1), 'D end'), time: soon(time) }) })).id
  const cid = await call(rider, 'connect_posts', { p_my_post: rp, p_their_post: dp })
  return { rp, dp, cid }
}

test('anon and other users cannot read private tables or call helpers', async () => {
  for (const t of ['posts', 'connections', 'messages', 'notices', 'profiles', 'profile_private', 'reports'])
    await assert.rejects(select(null, `select * from ${t}`), /permission denied/, t)
  for (const t of ['posts', 'profile_private', 'reports', 'blocks', 'ratings'])
    await assert.rejects(select(ID.ali, `select * from ${t}`), /permission denied/, t)
  await assert.rejects(select(ID.ali, `select _close(c, false) from connections c`), /permission denied/)
  await assert.rejects(select(ID.ali, `select _notify($1, 'match', 'spam')`, [ID.sana]), /permission denied/)
  await assert.rejects(select(ID.ali, `update profiles set points = 999`), /permission denied/)
  await assert.rejects(select(ID.ali, `insert into messages (room, body) values (gen_random_uuid(), 'x')`), /permission denied/)
  assert.equal((await select(ID.ali, 'select id from profiles')).length, 1)
  await assert.rejects(call(null, 'my_connections'), /permission denied/)
  assert.equal((await call(null, 'community_impact')).rides_shared, 10)
})

test('map shows the other mode and hides exact places, labels and notes', async () => {
  const c = { p_lat: 31.49, p_lng: 74.3 }
  const drivers = await call(ID.fatima, 'nearby_posts', { p_mode: 'need', ...c })
  assert.ok(drivers.length >= 5 && drivers.every((o) => o.post.mode === 'going'))
  const a = drivers.find((o) => o.person.id === ID.ayesha)
  assert.equal(a.person.name, 'Ayesha')
  assert.equal(a.person.thumbsUp, 100)
  assert.equal(a.post.from.label, '')
  assert.equal(a.post.notes, undefined)
  assert.notDeepEqual(a.post.route[0], road[0])
  const riders = await call(ID.ayesha, 'nearby_posts', { p_mode: 'going', ...c })
  assert.ok(riders.length && riders.every((o) => o.post.mode === 'need'))
})

test('women-only posts and women-only mode are enforced by the database', async () => {
  const c = { p_mode: 'need', p_lat: 31.49, p_lng: 74.3 }
  const sees = async (u) => (await call(u, 'nearby_posts', c)).map((o) => o.person.id)
  assert.ok((await sees(ID.fatima)).includes(ID.sana))
  assert.ok(!(await sees(ID.ali)).includes(ID.sana))
  const sanaPost = await livePost(ID.sana, 'going')
  const aliPost = await livePost(ID.ali, 'need')
  await assert.rejects(call(ID.ali, 'connect_posts', { p_my_post: aliPost, p_their_post: sanaPost }), /no longer available/)
  await call(ID.fatima, 'set_women_only_mode', { p_enabled: true })
  const only = await call(ID.fatima, 'nearby_posts', c)
  assert.ok(only.length && only.every((o) => o.person.gender === 'female'))
  // it hides her from men as well
  const aliSeesHer = async () => (await call(ID.ali, 'nearby_posts', { ...c, p_mode: 'going' })).some((o) => o.person.id === ID.fatima)
  assert.equal(await aliSeesHer(), false)
  await call(ID.fatima, 'set_women_only_mode', { p_enabled: false })
  assert.equal(await aliSeesHer(), true)
  await assert.rejects(call(ID.ali, 'set_women_only_mode', { p_enabled: true }), /female/)
  await assert.rejects(call(ID.ali, 'save_post', { p: newPost({ prefs: { gender: 'women', cost: { type: 'free' } } }) }), /own gender/)
})

test('post_matches: score, overlap, direction, time, preferences; owner gets a notice', async () => {
  const p = await call(ID.fatima, 'save_post', { p: newPost() })
  assert.equal(p.from.label, 'Secret House 7')
  assert.equal(p.notes, 'private note')
  const m = await call(ID.fatima, 'post_matches', { p_post: p.id })
  assert.deepEqual(m.map((x) => x.person.name).sort(), ['Ayesha', 'Usman'])
  for (const x of m) {
    assert.ok(x.score > 60 && x.score <= 99 && x.overlapKm > 3 && x.pickupM < 100, JSON.stringify([x.score, x.overlapKm, x.pickupM]))
    assert.ok(x.overlap.length > 2)
  }
  assert.ok((await select(ID.ayesha, `select body from notices where kind='match' and open_id=$1`, [p.id])).length === 1)
  // a driver's view of the same match works too
  const back = await call(ID.ayesha, 'post_matches', { p_post: await livePost(ID.ayesha, 'going', 'Emporium%') })
  const mine = back.find((x) => x.post.id === p.id)
  assert.ok(mine && mine.post.from.label === '' && !JSON.stringify(mine).includes('Secret'))
  await call(ID.fatima, 'delete_post', { p_id: p.id })

  const rev = [...part].reverse()
  const q = await call(ID.fatima, 'save_post', { p: newPost({ route: rev, from: at(rev[0], 'x'), to: at(rev.at(-1), 'y') }) })
  // only people driving the way back, never the two who drive the other way
  assert.ok((await call(ID.fatima, 'post_matches', { p_post: q.id })).every((x) => !['Ayesha', 'Usman'].includes(x.person.name)))
  await call(ID.fatima, 'delete_post', { p_id: q.id })
  const late = await call(ID.fatima, 'save_post', { p: newPost({ time: soon(60 * 6), flexMin: 0 }) })
  assert.equal((await call(ID.fatima, 'post_matches', { p_post: late.id })).length, 0)
  await call(ID.fatima, 'delete_post', { p_id: late.id })
  await assert.rejects(call(ID.ali, 'post_matches', { p_post: late.id }), /not found/)
})

test('same-university posts are only for that university', async () => {
  const p = await call(ID.fatima, 'save_post', { p: newPost({ prefs: { gender: 'any', verifiedOnly: true, sameUni: true, cost: { type: 'free' } } }) })
  const sees = async (u) => (await call(u, 'nearby_posts', { p_mode: 'going', p_lat: 31.49, p_lng: 74.3 })).some((o) => o.post.id === p.id)
  assert.equal(await sees(ID.ayesha), true) // LUMS too
  assert.equal(await sees(ID.usman), false) // UCP
  assert.equal(await sees(ID.ali), false) // not verified
  await call(ID.fatima, 'delete_post', { p_id: p.id })
})

test('save_post rejects bad input and edits safely', async () => {
  const bad = (over, re) => assert.rejects(call(ID.ali, 'save_post', { p: newPost(over) }), re)
  await bad({ mode: 'going', vehicle: 'bike', seats: 2 }, /seats/)
  await bad({ mode: 'going' }, /bike or a car/)
  await bad({ time: soon(-60) }, /time has passed/)
  await bad({ prefs: { cost: { type: 'fixed', amount: 9000 } } }, /1 to 5000/)
  await bad({ route: [[0, 0], [1, 1]] }, /does not match/)
  await bad({ route: 'x' }, /could not read/)
  const p = await call(ID.ali, 'save_post', { p: newPost() })
  const e = await call(ID.ali, 'save_post', { p: newPost({ seats: 2, notes: 'two bags' }), p_id: p.id })
  assert.deepEqual([e.id, e.seats, e.notes], [p.id, 2, 'two bags'])
  await assert.rejects(call(ID.usman, 'save_post', { p: newPost(), p_id: p.id }), /not found/)
  await call(ID.ali, 'set_post_status', { p_id: p.id, p_status: 'paused' })
  assert.equal((await call(ID.ali, 'my_posts')).find((x) => x.id === p.id).status, 'paused')
  await call(ID.ali, 'delete_post', { p_id: p.id })
  assert.ok(!(await call(ID.ali, 'my_posts')).some((x) => x.id === p.id))
})

test('repeating posts roll to the next chosen day; one-time posts expire', async () => {
  const p = await call(ID.ali, 'save_post', { p: newPost({ repeatDays: [0, 1, 2, 3, 4, 5, 6] }) })
  await sql(`update posts set depart_at = now() - interval '3 days 1 hour' where id=$1`, [p.id])
  let r = (await call(ID.ali, 'my_posts')).find((x) => x.id === p.id)
  assert.equal(r.status, 'live')
  const ahead = (Date.parse(r.time) - Date.now()) / 3600e3
  assert.ok(ahead > -1 && ahead <= 24, String(ahead))
  await sql(`update posts set repeat_days='{}' where id=$1`, [p.id])
  r = (await call(ID.ali, 'my_posts')).find((x) => x.id === p.id)
  assert.equal(r.status, 'expired')
})

test('whole ride: ask, accept, chat, pickup, confirm, live, location, share link, finish, rate', async () => {
  const { dp, cid } = await pair(ID.fatima, ID.ayesha, { time: 60 })
  let f = await conn(ID.fatima, cid), a = await conn(ID.ayesha, cid)
  assert.deepEqual([f.status, a.status], ['sent', 'received'])
  assert.equal(a.other.post.from.label, '') // still locked
  assert.equal(a.shareToken, undefined)
  await assert.rejects(call(ID.fatima, 'send_message', { p_room: dp, p_text: 'hi' }), /ended/)
  await assert.rejects(call(ID.fatima, 'answer_connection', { p_id: cid, p_yes: true }), /not found/)
  await assert.rejects(call(ID.ali, 'answer_connection', { p_id: cid, p_yes: true }), /not found/)

  await call(ID.ayesha, 'answer_connection', { p_id: cid, p_yes: true })
  a = await conn(ID.ayesha, cid)
  assert.equal(a.status, 'connected')
  assert.equal(a.other.post.from.label, 'Secret House 7') // unlocked
  assert.equal(a.other.post.notes, 'private note')
  assert.equal(a.room, dp)

  await call(ID.fatima, 'send_message', { p_room: dp, p_text: 'Where do we meet?' })
  await call(ID.ayesha, 'set_pickup', { p_room: dp, p_place: { lat: 31.47, lng: 74.272, label: 'Gate 2' } })
  assert.equal((await select(ID.fatima, 'select * from messages where room=$1', [dp])).length, 3)
  assert.equal((await select(ID.ali, 'select * from messages where room=$1', [dp])).length, 0)
  await assert.rejects(call(ID.ali, 'send_message', { p_room: dp, p_text: 'spy' }), /ended/)
  assert.equal((await conn(ID.fatima, cid)).pickup.label, 'Gate 2')

  assert.equal(await call(ID.fatima, 'confirm_ride', { p_room: dp }), false)
  await assert.rejects(call(ID.fatima, 'confirm_ride', { p_room: dp }), /already confirmed/)
  a = await conn(ID.ayesha, cid)
  assert.deepEqual([a.youConfirmed, a.theyConfirmed], [false, true])
  assert.equal(await call(ID.ayesha, 'confirm_ride', { p_room: dp }), true)
  assert.equal((await conn(ID.fatima, cid)).status, 'scheduled')

  // a new time needs a new yes
  await call(ID.ayesha, 'set_ride_time', { p_room: dp, p_time: soon(20) })
  f = await conn(ID.fatima, cid)
  assert.deepEqual([f.status, f.youConfirmed, f.theyConfirmed], ['connected', false, true])
  await call(ID.fatima, 'confirm_ride', { p_room: dp })
  assert.equal((await conn(ID.fatima, cid)).status, 'live') // within 45 minutes
  assert.equal((await select(ID.ayesha, `select 1 from notices where kind='reminder' and open_id=$1`, [dp])).length, 1)

  await call(ID.fatima, 'set_arrival', { p_room: dp, p_arrival: 'here' })
  assert.equal((await conn(ID.ayesha, cid)).theirArrival, 'here')
  await assert.rejects(call(ID.fatima, 'update_location', { p_room: dp, p_lat: 31.5, p_lng: 74.3 }), /not live/)
  const [lng, lat] = part.at(-1)
  await call(ID.ayesha, 'update_location', { p_room: dp, p_lat: lat, p_lng: lng })
  f = await conn(ID.fatima, cid)
  const shared = await call(null, 'get_shared_ride', { p_token: f.shareToken })
  assert.deepEqual([shared.driver, shared.rider, shared.status], ['Ayesha', 'Fatima', 'live'])
  assert.ok(Math.abs(shared.driverLocation.lat - lat) < 1e-6)
  assert.equal(await call(null, 'get_shared_ride', { p_token: 'nope' }), null)

  const before = (await call(ID.ayesha, 'my_impact')).points
  const sum = await call(ID.ayesha, 'finish_ride', { p_room: dp })
  assert.ok(sum.pointsAwarded > 10 && sum.kmShared > 3 && sum.pkrSaved > 0, JSON.stringify(sum))
  assert.equal((await call(ID.ayesha, 'my_impact')).points, before + sum.pointsAwarded)
  assert.equal((await conn(ID.fatima, cid)).status, 'done')
  await assert.rejects(call(ID.fatima, 'send_message', { p_room: dp, p_text: 'late' }), /ended/)
  assert.ok((await select(ID.fatima, 'select * from messages where room=$1', [dp])).length > 3) // history stays

  await call(ID.fatima, 'rate_ride', { p_id: cid, p_up: false, p_tags: ['Late'] })
  await assert.rejects(call(ID.fatima, 'rate_ride', { p_id: cid, p_up: true }), /already rated/)
  await assert.rejects(call(ID.ali, 'rate_ride', { p_id: cid, p_up: false }), /not found/)
  assert.equal((await conn(ID.fatima, cid)).rating.up, false)
  assert.equal((await call(ID.ayesha, 'my_profile')).thumbsUp, 75) // 3 of 4
})

test('seats: group room, full trips, cancelling frees a seat', async () => {
  const { dp, cid } = await pair(ID.fatima, ID.ayesha, { time: 60 })
  await call(ID.ayesha, 'answer_connection', { p_id: cid, p_yes: true })
  const rider = async (u) => {
    const p = await call(u, 'save_post', { p: newPost() })
    return call(u, 'connect_posts', { p_my_post: p.id, p_their_post: dp })
  }
  const c2 = await rider(ID.hamza), c3 = await rider(ID.ali)
  await call(ID.ayesha, 'answer_connection', { p_id: c2, p_yes: true })
  await assert.rejects(call(ID.ayesha, 'answer_connection', { p_id: c3, p_yes: true }), /seats are taken/)
  // new member reads from when they joined, and the group's time is up to the driver
  assert.equal((await select(ID.hamza, 'select * from messages where room=$1', [dp])).length, 1)
  await assert.rejects(call(ID.hamza, 'set_ride_time', { p_room: dp, p_time: soon(60) }), /Only the driver/)
  await call(ID.fatima, 'cancel_connection', { p_id: cid })
  assert.equal(await conn(ID.fatima, cid), undefined)
  await call(ID.ayesha, 'answer_connection', { p_id: c3, p_yes: true })
  assert.equal((await conn(ID.ali, c3)).status, 'connected')
  // finishing without GPS gives no points
  await call(ID.ayesha, 'confirm_ride', { p_room: dp })
  await call(ID.ali, 'confirm_ride', { p_room: dp })
  await sql(`update connections set ride_at = now() - interval '5 minutes' where id=$1`, [c3])
  await call(ID.ali, 'my_connections')
  await assert.rejects(call(ID.ali, 'cancel_connection', { p_id: c3 }), /no longer be cancelled/)
  assert.equal((await call(ID.ali, 'finish_ride', { p_room: dp })).pointsAwarded, 0)
})

test('crossing requests: asking someone who already asked you accepts', async () => {
  const { rp, dp, cid } = await pair(ID.bilal, ID.usman)
  await assert.rejects(call(ID.bilal, 'connect_posts', { p_my_post: rp, p_their_post: dp }), /already asked/)
  assert.equal(await call(ID.usman, 'connect_posts', { p_my_post: dp, p_their_post: rp }), cid)
  assert.equal((await conn(ID.bilal, cid)).status, 'connected')
})

test('a ride nobody finishes closes itself, without points or impact', async () => {
  const { dp, cid } = await pair(ID.bilal, ID.hamza)
  await call(ID.hamza, 'answer_connection', { p_id: cid, p_yes: true })
  await call(ID.bilal, 'confirm_ride', { p_room: dp })
  await call(ID.hamza, 'confirm_ride', { p_room: dp })
  const rides = (await call(null, 'community_impact')).rides_shared
  await sql(`update connections set ride_at = now() - interval '3 hours' where id=$1`, [cid])
  assert.equal((await conn(ID.bilal, cid)).status, 'done')
  assert.equal((await call(null, 'community_impact')).rides_shared, rides)
})

test('ride again asks a past companion directly, and only them', async () => {
  const p = await call(ID.fatima, 'save_post', { p: newPost() })
  await assert.rejects(call(ID.fatima, 'connect_again', { p_my_post: p.id, p_user: ID.usman }), /ridden with/)
  const cid = await call(ID.fatima, 'connect_again', { p_my_post: p.id, p_user: ID.sana })
  const s = await conn(ID.sana, cid), f = await conn(ID.fatima, cid)
  assert.deepEqual([s.status, s.mine.mode, s.mine.userId, s.other.post.id], ['received', 'going', ID.sana, p.id])
  assert.equal(s.other.post.from.label, '')
  assert.ok(!JSON.stringify(s).includes('Secret'))
  assert.deepEqual([f.other.post.id, f.other.post.mode], [cid, 'going'])
  assert.equal((await select(ID.sana, `select 1 from notices where kind='request' and open_id=$1`, [s.other.post.id])).length, 1)
  await call(ID.sana, 'answer_connection', { p_id: cid, p_yes: true })
  await call(ID.sana, 'send_message', { p_room: cid, p_text: 'Yes!' })
  await call(ID.fatima, 'confirm_ride', { p_room: cid })
  assert.equal(await call(ID.sana, 'confirm_ride', { p_room: cid }), true)
})

test('blocking hides both people and ends their rides; reports are stored', async () => {
  const { dp, cid } = await pair(ID.ali, ID.bilal)
  await call(ID.bilal, 'answer_connection', { p_id: cid, p_yes: true })
  await call(ID.ali, 'report_user', { p_user: ID.bilal, p_reason: "Didn't show up" })
  await assert.rejects(call(ID.sana, 'report_user', { p_user: ID.bilal, p_reason: 'x' }), /connected with/)
  await call(ID.ali, 'block_user', { p_user: ID.bilal })
  assert.equal(await conn(ID.bilal, cid), undefined)
  await assert.rejects(call(ID.bilal, 'send_message', { p_room: dp, p_text: 'hey' }), /ended/)
  const c = { p_lat: 31.49, p_lng: 74.3 }
  assert.ok(!(await call(ID.ali, 'nearby_posts', { p_mode: 'need', ...c })).some((o) => o.person.id === ID.bilal))
  assert.ok(!(await call(ID.bilal, 'nearby_posts', { p_mode: 'going', ...c })).some((o) => o.person.id === ID.ali))
  assert.deepEqual(await call(ID.ali, 'my_blocks'), [{ id: ID.bilal, name: 'Bilal' }])
  await call(ID.ali, 'unblock_user', { p_user: ID.bilal })
  assert.deepEqual(await call(ID.ali, 'my_blocks'), [])
})

test('profile: private details, university badge from a confirmed email', async () => {
  await sql('update app_settings set emails_proven = true')
  const p = await call(ID.ali, 'save_profile', { p: { bio: 'Hi', places: [{ label: 'Home', lat: 31.5, lng: 74.3 }], emergency: { name: 'Abba', phone: '0300' } } })
  assert.deepEqual([p.name, p.bio, p.places[0].label, p.emergency.name, p.emailStatus], ['Ali Hassan', 'Hi', 'Home', 'Abba', 'none'])
  await sql(`update auth.users set email_change = 'ali@stu.nust.edu.pk' where id=$1`, [ID.ali])
  assert.equal((await call(ID.ali, 'my_profile')).emailStatus, 'pending')
  await sql(`update auth.users set email = 'ali@stu.nust.edu.pk', email_change = '' where id=$1`, [ID.ali])
  const v = await call(ID.ali, 'my_profile')
  assert.deepEqual([v.emailStatus, v.uni], ['verified', 'NUST'])
  await sql('update app_settings set emails_proven = false')
  for (const [e, u] of [['a@lums.edu.pk', 'LUMS'], ['a@mit.edu', 'MIT'], ['a@ox.ac.uk', 'OX'], ['a@gmail.com', null], ['a@evil.edu.xyz', null], ['a@edu.pk', null]])
    assert.equal((await sql('select _uni_of($1) u', [e]))[0].u, u, e)
})

test('notices can be marked read; unverified users cannot post', async () => {
  await call(ID.ayesha, 'mark_notices_read')
  assert.equal((await select(ID.ayesha, 'select 1 from notices where not read')).length, 0)
  const u = 'b0000000-0000-4000-8000-000000000001'
  await sql(`insert into auth.users (id, email, raw_user_meta_data) values ($1, 'new@saathchalo.test', '{"full_name":"New User","gender":"female"}')`, [u])
  await assert.rejects(call(u, 'save_post', { p: newPost() }), /Verify/)
  assert.equal((await call(u, 'my_profile')).name, 'New User')
})

test('demo posts always leave soon, whatever happened to them, and real posts are left alone', async () => {
  const mine = (await call(ID.ali, 'save_post', { p: newPost({ time: soon(300) }) }))
  await sql(`update posts set depart_at = now() - interval '9 hours', status = 'deleted' where id::text like 'b0000000%'`)
  await sql('update app_settings set demo_mode = true')
  await sql(`select refresh_demo()`)
  const [r] = await sql(`select count(*)::int n, min(depart_at - now()) > interval '15 min' as lo, max(depart_at - now()) < interval '60 min' as hi, bool_and(status = 'live') as live
                           from posts where id::text like 'b0000000%'`)
  assert.deepEqual(r, { n: 41, lo: true, hi: true, live: true })
  assert.equal((await call(ID.ali, 'my_posts')).find((p) => p.id === mine.id).time.slice(0, 16), mine.time.slice(0, 16))
  await assert.rejects(call(ID.ali, 'refresh_demo'), /permission denied/)
  // Both directions of the demo road have a driver for a post made the default way: in 30 minutes, 15 flexible.
  for (const route of [part, [...part].reverse()]) {
    const p = await call(ID.fatima, 'save_post', { p: newPost({ route, from: at(route[0], 'a'), to: at(route.at(-1), 'b'), time: soon(32), flexMin: 15 }) })
    assert.ok((await call(ID.fatima, 'post_matches', { p_post: p.id })).length >= 1)
  }
})

const later = (s) => sql(`select set_config('x.y', '', false)`).then(async () => {
  // Moves every clock the demo people look at into the past, as if s seconds went by.
  for (const q of ['connections set created_at = created_at - $1::interval, connected_at = connected_at - $1::interval, updated_at = updated_at - $1::interval',
    'messages set created_at = created_at - $1::interval', 'demo_presence set seen_at = seen_at - $1::interval']) await sql('update ' + q, [s + ' seconds'])
  return (await sql('select run_demo() n'))[0].n
})

test('anywhere in the country, demo people match, accept after a moment, chat and confirm', async () => {
  await sql('update app_settings set demo_mode = true')
  await sql('delete from demo_presence') // earlier tests used these accounts
  const [real] = await sql(`insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
    values (gen_random_uuid(), 'someone@gmail.com', now(), '{"full_name":"Someone Real","gender":"male"}') returning id`)
  // a road in Gwadar, where nobody is seeded
  const route = Array.from({ length: 30 }, (_, i) => [62.3 + i * 0.003, 25.13 + i * 0.001])
  const post = await call(real.id, 'save_post', { p: newPost({ route, from: at(route[0], 'Gwadar Port'), to: at(route.at(-1), 'Airport Road'), time: soon(30) }) })
  const m = await call(real.id, 'post_matches', { p_post: post.id })
  assert.equal(m.length, 3)
  assert.ok(m.every((x) => x.person.demo && x.score > 60 && x.post.from.label === ''))
  // they are made for this person only
  assert.equal((await call(ID.ali, 'nearby_posts', { p_mode: 'need', p_lat: 25.14, p_lng: 62.34 })).length, 0)

  const cid = await call(real.id, 'connect_posts', { p_my_post: post.id, p_their_post: m[0].post.id })
  assert.equal((await sql('select run_demo() n'))[0].n, 0, 'not instantly')
  assert.equal((await conn(real.id, cid)).status, 'sent')
  await later(20)
  const c = await conn(real.id, cid)
  assert.equal(c.status, 'connected')
  const chat = () => select(real.id, 'select body, sender_id from messages where room = $1 and sender_id is not null order by created_at, id', [c.room])
  await later(7)
  assert.match((await chat())[0].body, /Salam Someone/)
  assert.equal(await later(10), 0, 'it does not talk to itself')
  await call(real.id, 'send_message', { p_room: c.room, p_text: 'kahan milna hai?' })
  await later(10)
  assert.match((await chat()).at(-1).body, /main road/)
  await call(real.id, 'confirm_ride', { p_room: c.room })
  await later(10)
  const set = await conn(real.id, cid)
  assert.ok(['scheduled', 'live'].includes(set.status))
  await later(10)
  if ((await conn(real.id, cid)).status !== 'live') await sql(`update connections set ride_at = now() + interval '5 minutes' where id = $1`, [cid])
  assert.equal((await conn(real.id, cid)).status, 'live')
  await call(real.id, 'set_arrival', { p_room: c.room, p_arrival: 'here' })
  await later(10)
  assert.equal((await conn(real.id, cid)).theirArrival, 'here')
  await call(real.id, 'finish_ride', { p_room: c.room })
  assert.equal((await conn(real.id, cid)).status, 'done')
})

test('demo people keep quiet while somebody uses their account, and when demo mode is off', async () => {
  await sql('update app_settings set demo_mode = true')
  const p = await call(ID.fatima, 'save_post', { p: newPost({ time: soon(30) }) })
  const ayesha = (await call(ID.fatima, 'post_matches', { p_post: p.id })).find((x) => x.person.id === ID.ayesha)
  const cid = await call(ID.fatima, 'connect_posts', { p_my_post: p.id, p_their_post: ayesha.post.id })
  await sql(`update connections set created_at = now() - interval '1 minute' where id = $1`, [cid])
  await call(ID.ayesha, 'my_connections') // she has the app open on another phone
  await call(ID.fatima, 'my_connections')
  await sql('select run_demo()')
  assert.equal((await conn(ID.fatima, cid)).status, 'sent')
  await call(ID.fatima, 'delete_post', { p_id: p.id })
  assert.equal((await sql(`select count(*)::int n from posts where demo_for = $1`, [p.id]))[0].n, 0)
  await sql('update app_settings set demo_mode = false')
  await sql('select refresh_demo()')
  const q = await call(ID.ali, 'save_post', { p: newPost({ time: soon(30) }) })
  assert.equal((await call(ID.ali, 'post_matches', { p_post: q.id })).filter((x) => x.person.demo && x.post.id.startsWith('b0000000-')).length, 0)
  await assert.rejects(call(ID.ali, 'run_demo'), /permission denied/)
})

test('demo people answer in English, and in Roman Urdu mixed with English when asked that way', async () => {
  for (const [text, want] of [
    ['Where should we meet?', /^Main road near/], ['kahan milna hai?', /^Start ke paas main road/], ['کہاں ملنا ہے', /^Start ke paas/],
    ['Main gate, ok?', /^(Sounds good|Okay, done|Sure|Great)/], ['thanks', /^Any time/], ['shukriya bhai', /^Koi baat nahi/],
    ['What time do you leave?', /^I'll leave on time/], ['kitne baje nikalna hai', /^Time par/], ['paise kitne honge?', /^Paison/],
    ['How much for fuel?', /^We can settle/], ["I'm here", /^Great, I'm almost/], ['main pohanch gaya hoon', /^Great, bas do/],
    ["I'm running late", /^No problem, I'll/], ['mujhe der ho jaye gi', /^No problem, aaram/], ['See you later', /^(Sounds good|Okay, done|Sure|Great)/],
    ['10 min mein aa raha hoon', /^Perfect, phir/], ['Hello', /^Walaikum salam! Where/],
  ]) assert.match((await sql('select _demo_reply($1, 0) r', [text]))[0].r, want, text)
})

test('between cities: somebody halfway is matched on the time the car gets there, and the ride stays open until it arrives', async () => {
  await sql('update app_settings set demo_mode = false')
  // about 290 km, roughly Lahore to Islamabad, and a rider who gets in halfway
  const line = Array.from({ length: 201 }, (_, i) => [74.32 - i * 0.00635, 31.5 + i * 0.01095])
  const far = { mode: 'going', vehicle: 'car', seats: 3, route: line, from: at(line[0], 'Lahore'), to: at(line.at(-1), 'Islamabad'), time: soon(60) }
  const d = await call(ID.ali, 'save_post', { p: newPost(far) })
  const half = line.slice(100)
  const ride = (min, route = half) => call(ID.usman, 'save_post', { p: newPost({ route, from: at(route[0], 'Gujrat'), to: at(route.at(-1), 'Islamabad'), time: soon(min) }) })
  const sees = async (p) => (await call(ID.usman, 'post_matches', { p_post: p.id })).find((m) => m.post.id === d.id)
  const early = await ride(60)
  assert.equal(await sees(early), undefined, 'the car has only just left Lahore')
  const r = await ride(60 + 115)
  const m = await sees(r)
  assert.ok(m.score > 85 && m.timeGapMin <= 15, JSON.stringify([m.score, m.timeGapMin]))
  const back = (await call(ID.ali, 'post_matches', { p_post: d.id })).find((x) => x.post.id === r.id)
  assert.equal(back.timeGapMin, m.timeGapMin, 'the same from both sides')
  // the first 40 % of this rider's road is nowhere near the driver's
  const aside = [[74.9, 32.2], ...half.slice(20)]
  assert.equal(await sees(await ride(60 + 130, aside)), undefined, 'a pickup 60 km away is not a match')

  const cid = await call(ID.usman, 'connect_posts', { p_my_post: r.id, p_their_post: d.id })
  const c = await conn(ID.usman, cid)
  const wait = (Date.parse(c.time) - Date.parse(d.time)) / 60e3
  assert.ok(wait > 100 && wait < 135, `pickup ${wait} min after leaving`)
  await call(ID.ali, 'answer_connection', { p_id: cid, p_yes: true })
  await call(ID.usman, 'confirm_ride', { p_room: c.room })
  await call(ID.ali, 'confirm_ride', { p_room: c.room })
  const after = async (h) => { await sql(`update connections set ride_at = now() - make_interval(mins => $2) where id = $1`, [cid, h * 60]); return (await conn(ID.usman, cid)).status }
  assert.equal(await after(3), 'live', 'still on the motorway')
  assert.equal(await after(5), 'done')
})

test('a demo driver really drives: started at once, on the map, on the share link, until the end', async () => {
  await sql('update app_settings set demo_mode = true')
  await sql('delete from demo_presence')
  const me = 'c0000000-0000-4000-8000-000000000005'
  await sql("insert into auth.users (id, is_anonymous, raw_user_meta_data, created_at) values ($1, true, '{\"full_name\":\"Guest\",\"gender\":\"female\"}', now())", [me])
  const p = await call(me, 'save_post', { p: newPost({ time: soon(26 * 60) }) }) // tomorrow
  const m = (await call(me, 'post_matches', { p_post: p.id })).find((x) => x.person.demo && x.post.from.label === '')
  const cid = await call(me, 'connect_posts', { p_my_post: p.id, p_their_post: m.post.id })
  await later(20)
  const { room, shareToken } = await conn(me, cid)
  await assert.rejects(call(me, 'start_demo_ride', { p_room: room }), /Confirm the ride first/)
  await call(me, 'confirm_ride', { p_room: room })
  await later(10)
  assert.equal((await conn(me, cid)).status, 'scheduled')
  const stranger = [ID.ali, ID.usman].find((id) => id !== m.person.id) // the driver can be either of them
  await assert.rejects(call(stranger, 'start_demo_ride', { p_room: room }), /Confirm the ride first/, 'not your ride')
  await call(me, 'start_demo_ride', { p_room: room })
  await call(me, 'start_demo_ride', { p_room: room }) // asking twice doesn't start over
  const c = await conn(me, cid)
  assert.equal(c.status, 'live')
  assert.ok(Date.parse(c.time) <= Date.now() + 1000)
  assert.ok(c.demoDrive.elapsed < 5 && c.demoDrive.total >= 90)
  const away = async (s) => {
    await sql("update connections set demo_drive_at = now() - make_interval(secs => $2) where id = $1", [cid, s])
    return (await conn(me, cid)).driverLocation
  }
  const route = c.other.post.route
  const near = (x, [lng, lat]) => Math.hypot(x.lng - lng, x.lat - lat) < 0.0005
  assert.ok(near(await away(0), route[0]))
  const half = await away(45)
  assert.ok(!near(half, route[0]) && !near(half, route.at(-1)))
  const shared = await call(null, 'get_shared_ride', { p_token: shareToken })
  assert.ok(shared.demo && near(shared.driverLocation, [half.lng, half.lat]))
  assert.ok(near(await away(9999), route.at(-1)), 'and stays there')
  await call(me, 'finish_ride', { p_room: room })
  await sql('delete from auth.users where id = $1', [me])
})

test('guests: an account each, private chats with demo people, never mixed with real people', async () => {
  await sql('update app_settings set demo_mode = true')
  await sql('delete from demo_presence')
  const g = (n) => 'c0000000-0000-4000-8000-00000000000' + n
  const add = (n, name, guest) => sql('insert into auth.users (id, is_anonymous, email, email_confirmed_at, raw_user_meta_data, created_at) values ($1, $2, $3, $4, $5, now())',
    [g(n), guest, guest ? null : name + '@example.com', guest ? null : new Date().toISOString(), JSON.stringify({ full_name: name, gender: 'female' })])
  await add(1, 'Fatima', true); await add(2, 'Fatima', true); await add(3, 'Ayesha', true); await add(4, 'Real', false)
  assert.equal((await call(g(1), 'my_profile')).guest, true)
  assert.equal((await call(g(4), 'my_profile')).guest, false)
  const going = { mode: 'going', vehicle: 'car', seats: 3, route: road, from: at(road[0], 'A'), to: at(road.at(-1), 'B') }
  const [a, b] = [await call(g(1), 'save_post', { p: newPost() }), await call(g(2), 'save_post', { p: newPost() })]
  const [gd, rd] = [await call(g(3), 'save_post', { p: newPost(going) }), await call(g(4), 'save_post', { p: newPost(going) })]
  const seen = (await call(g(1), 'post_matches', { p_post: a.id })).map((x) => x.post.id)
  assert.ok(seen.includes(gd.id), 'two guests can ride together on two phones')
  assert.ok(!seen.includes(rd.id), 'a guest never sees a real driver')
  assert.ok(!(await call(g(4), 'post_matches', { p_post: rd.id })).some((x) => x.person.guest), 'or the other way round')
  await assert.rejects(call(g(1), 'connect_posts', { p_my_post: a.id, p_their_post: rd.id }), /no longer available/)
  // Both ask the same seeded driver.
  await sql('select refresh_demo()')
  const bus = (await call(g(1), 'nearby_posts', { p_mode: 'need', p_lat: road[0][1], p_lng: road[0][0] })).find((x) => x.person.demo && x.post.id.startsWith('b0000000-') && x.post.seats > 1).post.id
  const rooms = []
  for (const [who, post] of [[g(1), a], [g(2), b]]) {
    const cid = await call(who, 'connect_posts', { p_my_post: post.id, p_their_post: bus })
    rooms.push((await conn(who, cid)).room)
  }
  assert.notEqual(rooms[0], rooms[1])
  // Cleaned up after two days, real people are not.
  await sql("update profiles set created_at = now() - interval '3 days' where id in ($1, $2)", [g(1), g(4)])
  await sql('select refresh_demo()')
  assert.deepEqual((await sql("select id from auth.users where id::text like 'c0000000-%' order by id")).map((x) => x.id), [g(2), g(3), g(4)])
})

test('email and password: a made-up university address gets no badge, and Google takes an address back', async () => {
  const id = (n) => 'd0000000-0000-4000-8000-00000000000' + n
  const add = (n, email, pw) => sql("insert into auth.users (id, email, encrypted_password, raw_user_meta_data, created_at) values ($1, $2, $3, '{\"full_name\":\"Sara\",\"gender\":\"female\"}', now())", [id(n), email, pw])
  const confirm = (n) => sql('update auth.users set email_confirmed_at = now() where id = $1', [id(n)])
  const google = (n, email) => sql("insert into auth.identities (id, provider_id, user_id, identity_data, provider) values (gen_random_uuid(), $1, $2, $3, 'google')", ['g' + n, id(n), JSON.stringify({ email, email_verified: true })])
  const sessions = async (n) => (await sql('select 1 from auth.sessions where user_id = $1', [id(n)])).length
  const badge = async (n) => { const p = await call(id(n), 'my_profile'); return [p.emailStatus, p.uni || null] }

  // Supabase confirms the address by itself when "Confirm email" is off.
  await add(1, 'sara@lums.edu.pk', 'hash'); await confirm(1)
  assert.deepEqual(await badge(1), ['none', null])
  assert.ok((await call(id(1), 'save_post', { p: newPost() })).id, 'can still use the app')
  await sql("update auth.users set email = 'sara@nust.edu.pk' where id = $1", [id(1)])
  assert.deepEqual(await badge(1), ['none', null], 'changing the address does not help')

  // The real owner signs in with Google: the badge appears, the old password and sessions are gone.
  await sql('insert into auth.sessions values (gen_random_uuid(), $1)', [id(1)])
  await google(1, 'sara@nust.edu.pk')
  assert.deepEqual(await badge(1), ['verified', 'NUST'])
  assert.equal((await sql('select encrypted_password p from auth.users where id = $1', [id(1)]))[0].p, '')
  assert.equal(await sessions(1), 0)

  // Somebody new with Google, in the order Supabase does it.
  await add(2, 'omar@lums.edu.pk', ''); await google(2, 'omar@lums.edu.pk'); await confirm(2)
  assert.deepEqual(await badge(2), ['verified', 'LUMS'])
  await sql("delete from auth.users where id::text like 'd0000000-%'")
})
