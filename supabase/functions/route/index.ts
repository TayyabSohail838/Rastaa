// Edge Function: road route between two points, for create_trip.
//
// POST { from: {lat, lng}, to: {lat, lng} }
//   -> { source: "osrm" | "demo-cache", geometry: GeoJSON LineString, distance_m, duration_s }
// POST { list_demo: true }
//   -> { routes: [{ key, origin_label, dest_label, from, to, distance_m, duration_s }] }
//
// Uses OSRM (OSRM_URL secret, default: the public demo server). If OSRM is down
// or slow (bad venue Wi-Fi), falls back to the precomputed Lahore demo routes
// when both endpoints are within 400 m of a cached route.
import demo from '../_shared/demo-routes.json' with { type: 'json' }

const OSRM_URL = Deno.env.get('OSRM_URL') ?? 'https://router.project-osrm.org'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

type LatLng = { lat: number; lng: number }

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const isLatLng = (p: unknown): p is LatLng =>
  typeof p === 'object' && p !== null &&
  Number.isFinite((p as LatLng).lat) && Number.isFinite((p as LatLng).lng) &&
  Math.abs((p as LatLng).lat) <= 90 && Math.abs((p as LatLng).lng) <= 180

function metres(a: LatLng, b: LatLng) {
  const R = 6371000, rad = Math.PI / 180
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

async function fromOsrm(from: LatLng, to: LatLng) {
  const url = `${OSRM_URL}/route/v1/driving/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson`
  const res = await fetch(url, { signal: AbortSignal.timeout(6000) })
  if (!res.ok) throw new Error(`OSRM HTTP ${res.status}`)
  const data = await res.json()
  const r = data?.routes?.[0]
  if (data.code !== 'Ok' || !r) throw new Error(`OSRM ${data.code ?? 'no route'}`)
  return { source: 'osrm', geometry: r.geometry, distance_m: Math.round(r.distance), duration_s: Math.round(r.duration) }
}

function fromCache(from: LatLng, to: LatLng) {
  const hit = demo.routes.find((r) => metres(r.from, from) < 400 && metres(r.to, to) < 400)
  return hit && { source: 'demo-cache', geometry: hit.geometry, distance_m: hit.distance_m, duration_s: hit.duration_s }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405)

  let body: { from?: unknown; to?: unknown; list_demo?: boolean }
  try {
    body = await req.json()
  } catch {
    return json({ error: 'Body must be JSON' }, 400)
  }

  if (body.list_demo) {
    return json({
      routes: demo.routes.map(({ key, origin_label, dest_label, from, to, distance_m, duration_s }) => ({
        key, origin_label, dest_label, from, to, distance_m, duration_s,
      })),
    })
  }

  const { from, to } = body
  if (!isLatLng(from) || !isLatLng(to)) {
    return json({ error: 'Send { from: {lat, lng}, to: {lat, lng} }' }, 400)
  }

  try {
    return json(await fromOsrm(from, to))
  } catch (e) {
    const cached = fromCache(from, to)
    if (cached) return json(cached)
    console.error('routing failed', e)
    return json({ error: 'Could not get a road route right now. Please try again.' }, 502)
  }
})
