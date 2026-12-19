import { create } from 'zustand'
import { km, metres } from './geo'
import type { LatLng, Place } from './types'

type Area = LatLng & { name: string; city?: boolean }
/** Many cities have a "Model Town", so a name only counts as known near the same spot. */
const keyOf = (a: Area) => `${a.name}|${a.lat.toFixed(1)}|${a.lng.toFixed(1)}`

/** Neighbourhood names read from the map tiles, so people are shown by area and never by address. */
export const useAreas = create<{ list: Area[] }>(() => ({ list: [] }))

export function learnAreas(found: Area[]) {
  const have = new Set(useAreas.getState().list.map(keyOf))
  const fresh = found.filter((a) => a.name && !have.has(keyOf(a)) && have.add(keyOf(a)))
  if (fresh.length) useAreas.setState((s) => ({ list: [...s.list, ...fresh] }))
}

export function areaOf(p: Place, list: Area[], you: LatLng) {
  if (p.label) return p.label
  const nearest = (areas: Area[], within: number) => {
    let best: Area | null = null
    for (const a of areas) {
      const m = metres(p, a)
      if (m < within) { within = m; best = a }
    }
    return best as Area | null
  }
  // Zoomed out on a trip between cities the map has no neighbourhoods, so the city or town has to do.
  const found = nearest(list.filter((a) => !a.city), 3000) ?? nearest(list.filter((a) => a.city), 40000)
  return found?.name ?? `${km(metres(p, you))} from you`
}
