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
