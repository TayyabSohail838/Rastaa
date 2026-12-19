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
before(async () => { db = await createDb() })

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
  const back = await call(ID.ayesha, 'post_matches', { p_post: await livePost(ID.ayesha, 'going') })
  const mine = back.find((x) => x.post.id === p.id)
  assert.ok(mine && mine.post.from.label === '' && !JSON.stringify(mine).includes('Secret'))
  await call(ID.fatima, 'delete_post', { p_id: p.id })

  const rev = [...part].reverse()
  const q = await call(ID.fatima, 'save_post', { p: newPost({ route: rev, from: at(rev[0], 'x'), to: at(rev.at(-1), 'y') }) })
  assert.equal((await call(ID.fatima, 'post_matches', { p_post: q.id })).length, 0)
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
  const { dp, cid } = await pair(ID.fatima, ID.ayesha)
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
  assert.equal((await conn(ID.fatima, cid)).status, 'live') // within 30 minutes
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
  const { dp, cid } = await pair(ID.fatima, ID.ayesha)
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
  const p = await call(ID.ali, 'save_profile', { p: { bio: 'Hi', places: [{ label: 'Home', lat: 31.5, lng: 74.3 }], emergency: { name: 'Abba', phone: '0300' } } })
  assert.deepEqual([p.name, p.bio, p.places[0].label, p.emergency.name, p.emailStatus], ['Ali Hassan', 'Hi', 'Home', 'Abba', 'none'])
  await sql(`update auth.users set email_change = 'ali@stu.nust.edu.pk' where id=$1`, [ID.ali])
  assert.equal((await call(ID.ali, 'my_profile')).emailStatus, 'pending')
  await sql(`update auth.users set email = 'ali@stu.nust.edu.pk', email_change = '' where id=$1`, [ID.ali])
  const v = await call(ID.ali, 'my_profile')
  assert.deepEqual([v.emailStatus, v.uni], ['verified', 'NUST'])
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
