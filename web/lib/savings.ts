import { lengthM, metres, overlap } from './geo'
import type { Connection, Impact } from './types'

// The demo's version of the sums in supabase/migrations (app_settings, _close, my_impact).
const PETROL_PKR = 265 // per litre
const KM_PER_LITRE = { car: 12, bike: 40 }
const CO2_KG_PER_LITRE = 2.31
const POINTS_PER_RIDER = 10
const POINTS_PER_KM = 1
/** A driver earns points when their last shared position is this close to the end, in metres. */
const NEAR_END = 1500

/** What these rides saved, for the demo. With Supabase keys the backend works this out. */
export function savings(rides: Connection[]): Impact {
  let [points, km, litres, helped] = [0, 0, 0, 0]
  for (const { mine, other, driverLocation } of rides) {
    const drove = mine.mode === 'going'
    const [rider, driver] = drove ? [other.post, mine] : [mine, other.post]
    const shared = lengthM(overlap(rider.route, driver.route).line) / 1000
    km += shared
    litres += shared / KM_PER_LITRE[driver.vehicle ?? 'car']
    if (!drove) continue
    helped++
    const arrived = driverLocation && [rider.to, driver.to].some((end) => metres(end, driverLocation) < NEAR_END)
    if (arrived) points += POINTS_PER_RIDER + Math.round(shared * POINTS_PER_KM)
  }
  return {
    points, rides_taken: rides.length - helped, riders_helped: helped, km_shared: Math.round(km * 10) / 10,
    pkr_saved: Math.round(litres * PETROL_PKR), co2_kg_saved: Math.round(litres * CO2_KG_PER_LITRE * 10) / 10,
  }
}
