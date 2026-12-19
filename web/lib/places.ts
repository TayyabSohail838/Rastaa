import { roughRoute, thin } from './geo'
import type { LatLng, Line, Place } from './types'

// Place search: Photon. Roads: OSRM's demo server. Both are free public OpenStreetMap services
// meant for light use, so a real launch needs its own hosted versions.
const PHOTON = 'https://photon.komoot.io'
const OSRM = 'https://router.project-osrm.org'
/** Pakistan, so "Hyderabad" is the one in Sindh. The box also touches its neighbours, so the country is checked too. */
const PAKISTAN = '60.8,23.6,77.9,37.1'

/** Where the map opens until we know where you are. */
export const FALLBACK: LatLng = { lat: 31.5, lng: 74.32 }

type Feature = { properties: Record<string, string>; geometry: { coordinates: [number, number] } }

const toPlace = ({ properties: p, geometry }: Feature): Place & { detail: string } => {
  const name = p.name ?? ([p.housenumber, p.street].filter(Boolean).join(' ') || p.district || p.city || 'Dropped pin')
  const detail = [p.street, p.district, p.city, p.state].filter((x, i, all) => x && x !== name && all.indexOf(x) === i).slice(0, 2).join(', ')
  return { label: name, detail, lng: geometry.coordinates[0], lat: geometry.coordinates[1] }
}

export async function searchPlaces(q: string, near: LatLng, signal: AbortSignal) {
  const ask = async (more = '') => {
    const res = await fetch(`${PHOTON}/api/?q=${encodeURIComponent(q)}&limit=10&lang=en&bbox=${PAKISTAN}&lat=${near.lat.toFixed(2)}&lon=${near.lng.toFixed(2)}${more}`, { signal })
    if (!res.ok) throw new Error('search failed')
    return ((await res.json()) as { features: Feature[] }).features.filter((f) => f.properties.countrycode === 'PK')
  }
  // Nearby places crowd out far cities ("Multan" in Lahore finds Multan Road), so cities are asked for separately.
  const [places, towns] = await Promise.all([ask(), ask('&layer=city').catch(() => [])])
  const cities = towns.filter(({ properties: p }) => /^(city|town)$/.test(p.osm_value) && p.name?.toLowerCase().startsWith(q.toLowerCase())).slice(0, 2)
  const seen = new Set<string>()
  return [...cities, ...places].map(toPlace).filter((p) => {
    const key = `${p.label}|${p.detail}`
    return !seen.has(key) && seen.add(key)
  }).slice(0, 6)
}

export async function nameOf(p: LatLng): Promise<string> {
  try {
    const res = await fetch(`${PHOTON}/reverse?lang=en&lat=${p.lat}&lon=${p.lng}`, { signal: AbortSignal.timeout(4000) })
    const { features } = (await res.json()) as { features: Feature[] }
    return features[0] ? toPlace(features[0]).label : 'Dropped pin'
  } catch {
    return 'Dropped pin'
  }
}

const roads = new Map<string, Promise<Line | null>>()
const askRoad = (a: LatLng, b: LatLng): Promise<Line | null> =>
  fetch(`${OSRM}/route/v1/driving/${a.lng},${a.lat};${b.lng},${b.lat}?overview=full&geometries=geojson`, { signal: AbortSignal.timeout(12000) })
    .then((r) => r.json())
    .then((d) => (d.routes?.[0] ? thin(d.routes[0].geometry.coordinates as Line) : null))
    .catch(() => null)

/** The road between two points. Falls back to a simple curve when the routing service can't answer. */
export async function roadRoute(a: LatLng, b: LatLng): Promise<Line> {
  const key = [a.lat, a.lng, b.lat, b.lng].map((n) => n.toFixed(4)).join()
  let road = roads.get(key)
  if (!road) roads.set(key, (road = askRoad(a, b)))
  const line = await road
  if (line && line.length > 1) return line
  roads.delete(key) // try again next time
  return roughRoute(a, b)
}

/** Asks the browser for the location. Null when refused or unavailable. */
export const locate = () =>
  new Promise<LatLng | null>((done) => {
    if (!navigator.geolocation) return done(null)
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => done({ lat: coords.latitude, lng: coords.longitude }),
      () => done(null),
      { timeout: 10000, maximumAge: 60000 },
    )
  })
