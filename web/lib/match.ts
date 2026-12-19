import { metres, overlap } from './geo'
import type { Gender, Match, Other, Post, Prefs, Profile } from './types'

const welcomes = (pref: Prefs['gender'], g?: Gender | null) => pref === 'any' || (pref === 'women' ? g === 'female' : g === 'male')

/** Can these two see each other at all? Runs in both directions, for the map as well as for matches. */
export const allowed = ({ person, post }: Other, me: Profile) =>
  welcomes(post.prefs.gender, me.gender) && (!post.prefs.verifiedOnly || me.emailStatus === 'verified')

export function findMatches(mine: Post, others: Other[], me: Profile): Match[] {
  const out: Match[] = []
  for (const o of others) {
    const { person, post } = o
    if (post.mode === mine.mode || !allowed(o, me) || !welcomes(mine.prefs.gender, person.gender)) continue
    if (mine.prefs.verifiedOnly && (!person.verified || (mine.prefs.sameUni && person.uni !== me.uni))) continue
    const [rider, driver] = mine.mode === 'need' ? [mine, post] : [post, mine]
    if (driver.seats < rider.seats) continue
    const timeGapMin = Math.round(Math.abs(Date.parse(post.time) - Date.parse(mine.time)) / 60000)
    if (timeGapMin > mine.flexMin + post.flexMin + 5) continue
    const { line, share } = overlap(rider.route, driver.route)
    if (share < 0.4) continue
    const pickupM = Math.min(...driver.route.map(([lng, lat]) => metres({ lat, lng }, rider.from)))
    const score = Math.round(Math.min(0.99, share * 0.72 + Math.max(0, 1 - timeGapMin / 90) * 0.28) * 100)
    const overlapKm = line.slice(1).reduce((d, p, i) => d + metres({ lng: line[i][0], lat: line[i][1] }, { lng: p[0], lat: p[1] }), 0) / 1000
    out.push({ ...o, score, overlapKm, timeGapMin, pickupM, overlap: line })
  }
  return out.sort((a, b) => b.score - a.score)
}
