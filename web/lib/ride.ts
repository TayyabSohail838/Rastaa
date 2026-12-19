import { Vector3 } from 'three'
import { create } from 'zustand'
import type { FeatureId } from './scenes'

export type Link = { x1: number; y1: number; x2: number; y2: number }

/** Per-frame state. Mutated directly so nothing re-renders at 60fps. */
export const ride = {
  target: 0, // raw scroll progress
  progress: 0, // eased progress
  speed: 0, // eased road speed, 0..1
  camZ: 0,
  pointer: { x: 0, y: 0, nx: 0, ny: 0, active: false, movedAt: 0 },
  hover: null as string | null,
  pressed: false,
  pulling: false,
  links: new Map<string, Link>(),
  convoy: [] as string[],
  you: new Vector3(0, 1, -60),
  lastPin: null as Vector3 | null,
  reduced: false,
  touch: false,
}

export type Pin = { id: number; x: number; z: number }

type UI = {
  scene: number
  arrived: boolean
  card: FeatureId | null
  sound: boolean
  collected: string[]
  pins: Pin[]
  set: (s: Partial<UI>) => void
  collect: (id: string) => void
  dropPin: (x: number, z: number) => void
}

let pinId = 0
export const useUI = create<UI>((set) => ({
  scene: 0,
  arrived: false,
  card: null,
  sound: false,
  collected: [],
  pins: [],
  set: (s) => set(s),
  collect: (id) => set((s) => (s.collected.includes(id) ? s : { collected: [...s.collected, id] })),
  dropPin: (x, z) => {
    ride.lastPin = new Vector3(x, 0, z)
    set((s) => ({ pins: [...s.pins, { id: ++pinId, x, z }].slice(-5) }))
  },
}))

export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
export const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}
/** Frame-rate independent version of lerp(a, b, 0.08) at 60fps. */
export const ease = (a: number, b: number, dt: number, rate = 5) => a + (b - a) * (1 - Math.exp(-rate * dt))
