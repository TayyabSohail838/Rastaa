import { create } from 'zustand'
import { km, metres } from './geo'
import type { LatLng, Place } from './types'

type Area = LatLng & { name: string }

/** Neighbourhood names read from the map tiles, so people are shown by area and never by address. */
export const useAreas = create<{ list: Area[] }>(() => ({ list: [] }))

export function learnAreas(found: Area[]) {
  const have = new Set(useAreas.getState().list.map((a) => a.name))
  const fresh = found.filter((a) => a.name && !have.has(a.name) && have.add(a.name))
  if (fresh.length) useAreas.setState((s) => ({ list: [...s.list, ...fresh] }))
}

export function areaOf(p: Place, list: Area[], you: LatLng) {
  if (p.label) return p.label
  let best: Area | null = null
  let d = 3000
  for (const a of list) {
    const m = metres(p, a)
    if (m < d) { d = m; best = a }
  }
  return best?.name ?? `${km(metres(p, you))} from you`
}
