import { roughRoute, shift, slice } from './geo'
import type { Connection, LatLng, Line, Mode, Other, Person, Post, Prefs } from './types'

// Invented people for the demo. Their start and end points are placed around you or along your route,
// so nothing here depends on one city. Replace this file with backend calls to go live.

const person = (id: string, name: string, gender: Person['gender'], verified: boolean, uni: string | undefined, rides: number, thumbsUp: number, bio: string): Person =>
  ({ id, name, gender, verified, uni, rides, thumbsUp, bio })

export const PEOPLE: Person[] = [
  person('hamza', 'Hamza', 'male', true, 'City University', 31, 97, 'Morning classes. Always a spare helmet.'),
  person('ayesha', 'Ayesha', 'female', true, 'City University', 24, 100, 'Quiet car, good playlist.'),
  person('bilal', 'Bilal', 'male', true, undefined, 12, 92, 'Office run, every weekday.'),
  person('sana', 'Sana', 'female', true, 'State College', 18, 99, 'Never late. Almost never.'),
  person('usman', 'Usman', 'male', false, undefined, 5, 88, 'New here.'),
  person('zara', 'Zara', 'female', true, 'State College', 9, 96, 'Happy to split fuel.'),
  person('ali', 'Ali', 'male', true, 'City University', 40, 95, 'Cricket after class on Fridays.'),
  person('mahnoor', 'Mahnoor', 'female', false, undefined, 3, 100, 'First month of commuting.'),
  person('danish', 'Danish', 'male', true, 'State College', 15, 91, 'Evening shift.'),
  person('iqra', 'Iqra', 'female', true, 'City University', 22, 98, 'Library opens at eight.'),
]
const byId = Object.fromEntries(PEOPLE.map((p) => [p.id, p]))

/** Small seeded random, so the same spot always shows the same people. */
const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

const COSTS: Prefs['cost'][] = [{ type: 'free' }, { type: 'split' }, { type: 'fixed', amount: 150 }, { type: 'split' }, { type: 'free' }]
const NOTES = ['I wait five minutes at the pickup.', 'One small bag is fine.', 'Coming back around six if you need a return ride.', 'Text when you leave home.']

function post(p: Person, mode: Mode, i: number, from: LatLng, to: LatLng, route: Line, time: number): Post {
  const vehicle = mode === 'going' ? (i % 2 ? 'car' : 'bike') : undefined
  return {
    id: `${mode}-${p.id}`, userId: p.id, mode,
    from: { ...from, label: '' }, to: { ...to, label: '' },
    time: new Date(Math.ceil(time / 300000) * 300000).toISOString(),
    flexMin: ([15, 30, 15, 0] as const)[i % 4],
    vehicle, seats: vehicle === 'car' ? 1 + (i % 3) : 1,
    prefs: { gender: p.gender === 'female' && i % 3 === 0 ? 'women' : 'any', verifiedOnly: false, cost: COSTS[i % COSTS.length] },
    notes: NOTES[i % NOTES.length], status: 'live', route,
  }
}

/** People passing by, before you post anything. */
export function nearby(center: LatLng, mode: Mode, now: number): Other[] {
  const rand = rng(mode === 'need' ? 7 : 19)
  return PEOPLE.slice(0, 9).map((p, i) => {
    const angle = (i / 9) * Math.PI * 2 + rand()
    // Three of them start together, so the map has a cluster.
    const far = i < 3 ? 1250 : 900 + rand() * 3000
    const from = i < 3 ? shift(center, 1200 + i * 60, 520 + i * 45) : shift(center, Math.cos(angle) * far, Math.sin(angle) * far)
    const to = shift(from, Math.cos(angle + 1.2 + rand()) * (3500 + rand() * 3000), Math.sin(angle + 1.2 + rand()) * (3500 + rand() * 3000))
    return { person: p, post: post(p, mode === 'need' ? 'going' : 'need', i, from, to, roughRoute(from, to), now + (12 + i * 19) * 60000) }
  })
}

/** [start, end] along your route for each person who shares it, and minutes from your time. */
const SHARES: [number, number, number][] = [[0, 0.96, 4], [0.06, 1, -8], [0.14, 0.9, 11], [0.02, 0.72, 16], [0.3, 1, -14], [0.1, 0.62, 24], [0.04, 0.88, 42]]

/** People along your route. They use slices of your own road, so overlaps are real. */
export function alongRoute(mine: Post): Other[] {
  const turn = mine.mode === 'need' ? 0 : 3
  return SHARES.map(([a, b, gap], i) => {
    const p = PEOPLE[(i + turn) % PEOPLE.length]
    const shared = slice(mine.route, a, b)
    const start = shift({ lng: shared[0][0], lat: shared[0][1] }, (i % 2 ? 1 : -1) * (60 + i * 22), 70 + i * 14)
    const end = { lng: shared[shared.length - 1][0], lat: shared[shared.length - 1][1] }
    const route: Line = [[start.lng, start.lat], ...shared]
    const o = post(p, mine.mode === 'need' ? 'going' : 'need', i, start, end, route, Date.parse(mine.time) + gap * 60000)
    return { person: p, post: { ...o, id: `${o.id}-${mine.id}` } }
  })
}

/** The other half of "Ride again": the same person on exactly your route. */
export const sameRoute = (mine: Post, personId: string): Other => {
  const p = byId[personId]
  const o = post(p, mine.mode === 'need' ? 'going' : 'need', 1, mine.from, mine.to, mine.route, Date.parse(mine.time))
  return { person: p, post: { ...o, id: `again-${mine.id}`, time: mine.time, from: mine.from, to: mine.to, seats: mine.mode === 'need' ? Math.max(1, mine.seats) : 1 } }
}

/** The trips in the demo history where you drove, by position in the list. */
const DROVE = [3]

/** A short demo history, so My rides and Ride again aren't empty. */
export function pastRides(center: LatLng, now: number): Connection[] {
  const home = { ...center, label: 'Home' }
  const campus = { ...shift(center, 4200, 2600), label: 'Campus' }
  const days: [string, number, boolean, boolean][] = [['ayesha', 1, true, false], ['hamza', 3, true, true], ['ayesha', 6, false, true], ['sana', 8, true, true], ['ayesha', 10, true, true]]
  return days.map(([id, ago, out, rated], i) => {
    const from = out ? home : campus
    const to = out ? campus : home
    const when = new Date(now - ago * 86400000)
    when.setHours(out ? 8 : 16, 15, 0, 0)
    const time = when.toISOString()
    const route = roughRoute(from, to)
    const mine: Post = {
      id: `past-${i}`, userId: 'me', mode: 'need', from, to, time, flexMin: 15, seats: 1,
      prefs: { gender: 'any', verifiedOnly: false, cost: { type: 'split' } }, status: 'expired', route,
    }
    const o = post(byId[id], 'going', id === 'hamza' ? 0 : 1, from, to, route, Date.parse(time))
    const theirs: Post = { ...o, id: `past-${i}`, from, to, time }
    const drove = DROVE.includes(i)
    return {
      id: `past-${i}`, room: `past-${i}`, time,
      mine: drove ? { ...mine, mode: 'going', vehicle: 'car' } : mine,
      other: { person: byId[id], post: drove ? { ...theirs, mode: 'need', vehicle: undefined, seats: 1 } : theirs },
      ...(drove ? { driverLocation: { lat: to.lat, lng: to.lng } } : {}),
      status: 'done', theirs: 'up', ...(rated ? { rating: { up: true, tags: [] } } : {}),
    }
  })
}

const REPLIES: [RegExp, string][] = [
  [/on my way/i, 'Great, see you there.'],
  [/5 min/i, 'No rush, I have a few minutes.'],
  [/at the gate/i, 'I see you. Coming over.'],
  [/late/i, 'Okay, thanks for telling me.'],
  [/where|pickup/i, 'Anywhere on the main road works for me.'],
  [/\b(hi|hey|hello|salam)\b/i, 'Hey! Are you going all the way?'],
  [/thank/i, 'Any time.'],
]
export const replyTo = (text: string) => REPLIES.find(([re]) => re.test(text))?.[1] ?? 'Sounds good 👍'
