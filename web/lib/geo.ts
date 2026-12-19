import type { LatLng, Line } from './types'

const RAD = Math.PI / 180
export const metres = (a: LatLng, b: LatLng) => {
  const x = (b.lng - a.lng) * RAD * Math.cos(((a.lat + b.lat) / 2) * RAD)
  const y = (b.lat - a.lat) * RAD
  return Math.hypot(x, y) * 6371000
}
const at = (p: [number, number]): LatLng => ({ lng: p[0], lat: p[1] })

/** Moves a point by metres east and north. */
export const shift = (p: LatLng, east: number, north: number): LatLng => ({
  lat: p.lat + north / 111320,
  lng: p.lng + east / (111320 * Math.cos(p.lat * RAD)),
})

export const bearing = (a: LatLng, b: LatLng) =>
  (Math.atan2((b.lng - a.lng) * Math.cos(a.lat * RAD), b.lat - a.lat) / RAD + 360) % 360

export const lengthM = (line: Line) => {
  let sum = 0
  for (let i = 1; i < line.length; i++) sum += metres(at(line[i - 1]), at(line[i]))
  return sum
}

/** The part of a line between two fractions (0..1) of its length. */
export function slice(line: Line, from: number, to: number): Line {
  const total = lengthM(line)
  const a = from * total
  const b = to * total
  const out: Line = []
  let run = 0
  for (let i = 1; i < line.length; i++) {
    const p = line[i - 1]
    const q = line[i]
    const len = metres(at(p), at(q))
    const mix = (d: number): [number, number] => {
      const t = len ? (d - run) / len : 0
      return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]
    }
    if (run + len >= a && run <= b) {
      if (!out.length) out.push(mix(Math.max(a, run)))
      out.push(run + len > b ? mix(b) : q)
    }
    run += len
  }
  return out
}

/** How far along a line its closest point to `p` is, in metres from the start. */
export function along(line: Line, p: LatLng) {
  let best = Infinity
  let out = 0
  let run = 0
  const k = Math.cos(p.lat * RAD)
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]]
    const [dx, dy] = [(b[0] - a[0]) * k, b[1] - a[1]]
    const t = Math.min(1, Math.max(0, ((p.lng - a[0]) * k * dx + (p.lat - a[1]) * dy) / (dx * dx + dy * dy || 1)))
    const d = metres(p, { lng: a[0] + (b[0] - a[0]) * t, lat: a[1] + dy * t })
    const len = metres(at(a), at(b))
    if (d < best) { best = d; out = run + len * t }
    run += len
  }
  return out
}

/** Drops points that stay within `tol` metres of the line. A road across the country has 20,000 points and needs far fewer. */
export function thin(line: Line, tol = Math.max(10, lengthM(line) / 20000)): Line {
  const keep = new Set([0, line.length - 1])
  const todo: [number, number][] = [[0, line.length - 1]]
  for (let part = todo.pop(); part; part = todo.pop()) {
    const [a, b] = part
    const k = Math.cos(line[a][1] * RAD)
    const xy = (i: number) => [(line[i][0] - line[a][0]) * RAD * k * 6371000, (line[i][1] - line[a][1]) * RAD * 6371000]
    const [bx, by] = xy(b)
    const len = bx * bx + by * by
    let far = tol
    let at = -1
    for (let i = a + 1; i < b; i++) {
      const [x, y] = xy(i)
      const f = len ? Math.max(0, Math.min(1, (x * bx + y * by) / len)) : 0
      const d = Math.hypot(x - f * bx, y - f * by)
      if (d > far) { far = d; at = i }
    }
    if (at > 0) { keep.add(at); todo.push([a, at], [at, b]) }
  }
  return line.filter((_, i) => keep.has(i))
}

/** Points every `step` metres, so routes drawn with few points compare fairly. */
function sample(line: Line, step: number): Line {
  const n = Math.max(2, Math.min(160, Math.round(lengthM(line) / step)))
  const total = lengthM(line)
  const out: Line = [line[0]]
  let run = 0
  let next = total / n
  for (let i = 1; i < line.length; i++) {
    const len = metres(at(line[i - 1]), at(line[i]))
    while (len && run + len >= next && out.length <= n) {
      const t = (next - run) / len
      out.push([line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t])
      next += total / n
    }
    run += len
  }
  return out
}

/** The longest stretch of `rider` that runs along `driver` in the same direction. */
export function overlap(rider: Line, driver: Line, near = 350): { line: Line; share: number } {
  const pts = sample(rider, 150)
  const road = sample(driver, 100)
  let best: [number, number] = [0, -1]
  let start = -1
  let last = -1
  pts.forEach((p, i) => {
    let hit = -1
    let d = near
    for (let j = Math.max(0, last - 2); j < road.length; j++) {
      const m = metres(at(p), at(road[j]))
      if (m < d) { d = m; hit = j }
    }
    if (hit < 0) { start = -1; return }
    last = Math.max(last, hit)
    if (start < 0) start = i
    if (i - start > best[1] - best[0]) best = [start, i]
  })
  if (best[1] <= best[0]) return { line: [], share: 0 }
  return { line: pts.slice(best[0], best[1] + 1), share: (best[1] - best[0]) / (pts.length - 1) }
}

/** A gently bent line, used when no road route is available. */
export function roughRoute(a: LatLng, b: LatLng): Line {
  const bend = 0.12
  const mid = { lat: (a.lat + b.lat) / 2 + (b.lng - a.lng) * bend, lng: (a.lng + b.lng) / 2 - (b.lat - a.lat) * bend }
  return Array.from({ length: 21 }, (_, i) => {
    const t = i / 20
    const u = 1 - t
    return [u * u * a.lng + 2 * u * t * mid.lng + t * t * b.lng, u * u * a.lat + 2 * u * t * mid.lat + t * t * b.lat]
  })
}

export const km = (m: number) => (m < 950 ? `${Math.max(50, Math.round(m / 50) * 50)} m` : `${(m / 1000).toFixed(1)} km`)

/** Rough driving minutes: slow inside a city, up to 75 km/h between cities. The backend uses the same rule. */
export const driveMin = (m: number) => (m / 1000 / Math.min(75, 25 + m / 2000)) * 60
