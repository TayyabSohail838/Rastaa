// Builds scripts/city-routes.json: real roads in cities across Pakistan for the demo people.
// Run once: node scripts/fetch-city-routes.mjs. Needs internet (Photon and OSRM, OpenStreetMap data, ODbL).
import { writeFileSync } from 'node:fs'

// city, [search text, rough position, label] for both ends
const PAIRS = [
  ['karachi', ['Dolmen Mall Clifton', 24.802, 67.03, 'Dolmen Mall, Clifton'], ['University of Karachi', 24.94, 67.12, 'University of Karachi']],
  ['karachi', ['NIPA Chowrangi', 24.918, 67.097, 'NIPA, Gulshan-e-Iqbal'], ['I. I. Chundrigar Road', 24.85, 67.005, 'I.I. Chundrigar Road']],
  ['islamabad', ['Centaurus Mall', 33.7077, 73.0498, 'Centaurus Mall, Islamabad'], ['Saddar Rawalpindi', 33.596, 73.053, 'Saddar, Rawalpindi']],
  ['islamabad', ['NUST H-12', 33.642, 72.99, 'NUST, H-12'], ['Faizabad Interchange', 33.663, 73.084, 'Faizabad']],
  ['faisalabad', ['Clock Tower Faisalabad', 31.4187, 73.0791, 'Clock Tower, Faisalabad'], ['Canal Road Faisalabad', 31.45, 73.135, 'Canal Road']],
  ['multan', ['Bahauddin Zakariya University', 30.264, 71.511, 'BZU, Multan'], ['Ghanta Ghar Multan', 30.198, 71.469, 'Ghanta Ghar, Multan']],
  ['peshawar', ['Hayatabad', 33.98, 71.44, 'Hayatabad'], ['Qissa Khwani Bazaar', 34.008, 71.574, 'Qissa Khwani Bazaar']],
  ['quetta', ['Quetta International Airport', 30.249, 66.939, 'Quetta Airport'], ['Jinnah Road Quetta', 30.195, 67.01, 'Jinnah Road, Quetta']],
  ['hyderabad', ['Latifabad', 25.36, 68.355, 'Latifabad, Hyderabad'], ['Mehran University', 25.408, 68.26, 'Mehran University, Jamshoro']],
  ['sialkot', ['Sialkot International Airport', 32.535, 74.364, 'Sialkot Airport'], ['Sialkot Cantt', 32.505, 74.545, 'Sialkot Cantt']],
  ['gujranwala', ['Sheranwala Bagh Gujranwala', 32.16, 74.188, 'Sheranwala Bagh, Gujranwala'], ['Gujranwala Cantt', 32.23, 74.14, 'Gujranwala Cantt']],
  ['bahawalpur', ['Islamia University Baghdad ul Jadeed', 29.377, 71.765, 'Islamia University, Bahawalpur'], ['Farid Gate', 29.395, 71.683, 'Farid Gate, Bahawalpur']],
  ['sukkur', ['Sukkur IBA University', 27.727, 68.819, 'Sukkur IBA University'], ['Clock Tower Sukkur', 27.705, 68.857, 'Clock Tower, Sukkur']],
  ['abbottabad', ['Ayub Medical College', 34.2, 73.24, 'Ayub Medical Complex, Abbottabad'], ['Abbottabad Cantt', 34.147, 73.215, 'Abbottabad Cantt']],
]
const RAD = Math.PI / 180
const metres = (a, b) => Math.hypot((b[0] - a[0]) * RAD * Math.cos(a[1] * RAD), (b[1] - a[1]) * RAD) * 6371000
/** Drops points that stay within `tol` metres of the line. */
function thin(line, tol = 12) {
  if (line.length < 3) return line
  const [a, b] = [line[0], line.at(-1)]
  const k = Math.cos(a[1] * RAD)
  const xy = (p) => [(p[0] - a[0]) * RAD * k * 6371000, (p[1] - a[1]) * RAD * 6371000]
  const [bx, by] = xy(b)
  const len = bx * bx + by * by
  let far = 0
  let at = 0
  for (let i = 1; i < line.length - 1; i++) {
    const [x, y] = xy(line[i])
    const t = len ? Math.max(0, Math.min(1, (x * bx + y * by) / len)) : 0
    const d = Math.hypot(x - t * bx, y - t * by)
    if (d > far) { far = d; at = i }
  }
  return far <= tol ? [a, b] : [...thin(line.slice(0, at + 1), tol).slice(0, -1), ...thin(line.slice(at), tol)]
}
/** These are free public servers, so go slowly and try again when they are busy. */
async function json(u) {
  for (let i = 1; ; i++) {
    await new Promise((ok) => setTimeout(ok, 1500 * i))
    try { return await (await fetch(u, { headers: { 'User-Agent': 'demo-route-builder' } })).json() } catch (e) { if (i === 4) throw e }
  }
}
async function find([q, lat, lng, label]) {
  const { features } = await json(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=5&lang=en&lat=${lat}&lon=${lng}`)
  const hit = features?.map((f) => f.geometry.coordinates).find((c) => metres(c, [lng, lat]) < 3000)
  console.log(hit ? '  found ' : '  ROUGH ', label, hit ? Math.round(metres(hit, [lng, lat])) + ' m off' : '')
  return hit ?? [lng, lat]
}
const out = []
for (const [city, a, b] of PAIRS) {
  const [p, q] = [await find(a), await find(b)]
  const r = (await json(`https://router.project-osrm.org/route/v1/driving/${p};${q}?overview=full&geometries=geojson`)).routes[0]
  const coordinates = thin(r.geometry.coordinates)
  out.push({ key: `${city}_${out.length + 1}`, city, origin_label: a[3], dest_label: b[3], distance_m: Math.round(r.distance), duration_s: Math.round(r.duration), geometry: { type: 'LineString', coordinates } })
  console.log(city, (r.distance / 1000).toFixed(1), 'km', r.geometry.coordinates.length, '->', coordinates.length, 'points')
}
writeFileSync(new URL('./city-routes.json', import.meta.url), `[\n${out.map((r) => JSON.stringify(r)).join(',\n')}\n]\n`)
