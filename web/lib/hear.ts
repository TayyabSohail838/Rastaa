import { supabase } from './auth'
import { nameOf, searchPlaces } from './places'
import { hearRide, type Heard } from './rideWords'
import type { App, Draft } from './store'
import type { LatLng, Place, Prefs } from './types'

/** The AI's reading of the sentence, or our own rules when it can't answer. */
async function read(text: string): Promise<{ heard: Heard; ai: boolean }> {
  try {
    const session = (await supabase?.auth.getSession())?.data.session
    if (session) {
      const res = await fetch('/api/ride', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ text }), signal: AbortSignal.timeout(16000),
      })
      if (res.ok) return { heard: (await res.json()) as Heard, ai: true }
    }
  } catch { /* the rules take over */ }
  return { heard: hearRide(text), ai: false }
}

// Named most often, so they don't need a search.
const CITIES: Record<string, [number, number]> = {
  Lahore: [31.5656, 74.3142], Karachi: [24.8607, 67.0104], Islamabad: [33.6938, 73.0652], Rawalpindi: [33.5983, 73.0441], Faisalabad: [31.4187, 73.0791],
  Multan: [30.1978, 71.4711], Peshawar: [34.0123, 71.5787], Quetta: [30.1841, 67.0014], Hyderabad: [25.3924, 68.3737], Sialkot: [32.4945, 74.5229],
  Gujranwala: [32.1617, 74.1883], Bahawalpur: [29.3956, 71.6836], Sukkur: [27.7052, 68.8574], Abbottabad: [34.1495, 73.1995], Murree: [33.9070, 73.3943], Gilgit: [35.9208, 74.3144],
}
const found = new Map<string, Place>()
let skipUntil = 0 // the first search didn't answer, so it is left alone for a minute

/** A second free search, for when the first one is busy. It is only for whole names, not for searching while you type. */
async function backup(name: string, near: LatLng): Promise<Place | undefined> {
  const box = [near.lng - 0.5, near.lat + 0.5, near.lng + 0.5, near.lat - 0.5].map((n) => n.toFixed(2)).join()
  const res = await fetch(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(name)}&format=jsonv2&countrycodes=pk&limit=1&accept-language=en&viewbox=${box}`, { signal: AbortSignal.timeout(5000) })
  const [hit] = (await res.json()) as { name: string; lat: string; lon: string }[]
  return hit && { label: hit.name || name, lat: Number(hit.lat), lng: Number(hit.lon) }
}

/** Takes eight seconds at most. A place that isn't found stays in the form as text, to pick by hand. */
const find = async (name: string | null, near: LatLng): Promise<Place | undefined> => {
  if (!name) return undefined
  const city = Object.keys(CITIES).find((c) => c.toLowerCase() === name.trim().toLowerCase())
  if (city) return { label: city, lat: CITIES[city][0], lng: CITIES[city][1] }
  const key = [name.toLowerCase(), near.lat.toFixed(1), near.lng.toFixed(1)].join()
  const known = found.get(key)
  if (known) return known
  const first = Date.now() < skipUntil ? Promise.reject(new Error('skipped')) : searchPlaces(name, near, AbortSignal.timeout(3000)).then((all) => all[0])
  const hit = await first.catch(() => { skipUntil = Math.max(skipUntil, Date.now() + 60000); return backup(name, near) }).catch(() => undefined)
  if (!hit) return undefined
  const place = { label: hit.label, lat: hit.lat, lng: hit.lng }
  found.set(key, place)
  return place
}

/** Turns a sentence into a filled-in post form, opened at the review, or at the first thing that is missing. */
export async function draftFrom(text: string, { mode, center, location, profile }: App): Promise<Draft | null> {
  const { heard: h, ai } = await read(text)
  if (!h.from && !h.to) return null
  let from = await find(h.from, center)
  // A place in another city is looked for around the start: "Saddar" is in Karachi when you start there.
  const to = await find(h.to, from ?? center)
  if (!h.from && location === 'ok') from = { ...center, label: await nameOf(center) }

  const going = (h.mode ?? mode) === 'going'
  const d = profile.prefs
  const women = h.gender === 'women' && profile.gender === 'female'
  const men = h.gender === 'men' && profile.gender === 'male'
  const prefs: Prefs = {
    ...d,
    gender: women ? 'women' : men ? 'men' : h.gender === 'any' ? 'any' : d.gender,
    verifiedOnly: h.verifiedOnly ?? d.verifiedOnly,
    cost: h.cost === 'fixed' ? (h.amount ? { type: 'fixed', amount: Math.round(h.amount) } : d.cost) : h.cost ? { type: h.cost } : d.cost,
  }
  const vehicle = going ? h.vehicle ?? undefined : undefined
  const at = h.time ? new Date(`${h.date ?? new Date().toLocaleDateString('en-CA')}T${h.time}`) : null
  const missing = [
    !from && (h.from ? `find "${h.from}"` : 'tell where you start'), !to && (h.to ? `find "${h.to}"` : 'tell where you are going'),
    !h.time && 'hear a time, so check it', h.gender && h.gender !== 'any' && !women && !men && `use ${h.gender}-only, because of the gender in your profile`,
  ].filter(Boolean)
  return {
    mode: going ? 'going' : 'need', from, to, time: at && !Number.isNaN(at.getTime()) ? at.toISOString() : undefined,
    flexMin: h.flexMin ?? undefined, repeatDays: h.repeatDays.length ? h.repeatDays : undefined, vehicle,
    seats: h.seats ? Math.max(1, Math.min(going ? (vehicle === 'car' ? 4 : 1) : 3, Math.round(h.seats))) : undefined, prefs,
    startAt: !from || !to ? 0 : !h.time ? 1 : 4,
    said: { text, ai, from: from ? '' : h.from ?? '', to: to ? '' : h.to ?? '', missing: missing.length ? `We couldn't ${missing.join(', or ')}.` : '' },
  }
}
