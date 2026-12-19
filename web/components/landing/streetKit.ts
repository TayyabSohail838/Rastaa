import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { JUNCTION_Z, ROAD_WIDTH } from '@/lib/scenes'

/** Small seeded random so the street is the same on every visit. */
export const rng = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647
  return (seed - 1) / 2147483646
}

const BRANCH = (50 * Math.PI) / 180
/** True when something of radius `r` at (x, z) would stand on a side road of the junction. */
export const onBranch = (x: number, z: number, r: number) => {
  const d = JUNCTION_Z - z
  if (d < -r - 4) return false
  return Math.abs(Math.abs(x) * Math.cos(BRANCH) - d * Math.sin(BRANCH)) < ROAD_WIDTH / 2 + r
}

const W = '#ffffff'
const P = '#ececea'
const G = '#c4c4c2'
const D = '#6d6d6d'
const K = '#1c1c1c'

type V3 = [number, number, number]

/** Moves a primitive into place and stores its colour, so one mesh can hold many tones. */
function paint(g: THREE.BufferGeometry, color: string, at: V3, rot: V3 = [0, 0, 0]) {
  const out = g.toNonIndexed()
  out.deleteAttribute('uv')
  out.rotateX(rot[0]).rotateY(rot[1]).rotateZ(rot[2]).translate(...at)
  const c = new THREE.Color(color)
  const n = out.attributes.position.count
  const data = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) c.toArray(data, i * 3)
  out.setAttribute('color', new THREE.BufferAttribute(data, 3))
  return out
}
const box = (c: string, size: V3, at: V3, rot?: V3) => paint(new THREE.BoxGeometry(...size), c, at, rot)
const tube = (c: string, r1: number, r2: number, h: number, at: V3, rot?: V3, seg = 8) => paint(new THREE.CylinderGeometry(r1, r2, h, seg), c, at, rot)
const ball = (c: string, r: number, at: V3) => paint(new THREE.SphereGeometry(r, 8, 6), c, at)
const join = (...parts: THREE.BufferGeometry[]) => mergeGeometries(parts)
const SIDE: V3 = [0, 0, Math.PI / 2]
const wheel = (r: number, w: number, at: V3) => [tube(K, r, r, w, at, SIDE, 14), tube(W, r * 0.45, r * 0.45, w + 0.03, at, SIDE, 8)]

/** A prism roof: `w` along x, ridge along x. */
function roof(c: string, w: number, h: number, d: number, at: V3) {
  const s = new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(0, h)])
  const g = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false })
  g.translate(0, 0, -w / 2).rotateY(Math.PI / 2)
  const indexed = g.index ? g : g.setIndex([...Array(g.attributes.position.count).keys()])
  return paint(indexed, c, at)
}

/** Windows on the front and on both end walls, since riders see the end wall first. */
function windows(w: number, d: number, ys: number[], cols: number) {
  const out: THREE.BufferGeometry[] = []
  for (const y of ys) {
    for (let i = 0; i < cols; i++) out.push(box(G, [0.7, 0.9, 0.06], [((i + 0.5) / cols - 0.5) * w, y, d / 2 + 0.03]))
    for (const s of [-1, 1]) for (const z of [-d / 4, d / 4]) out.push(box(G, [0.06, 0.9, 0.7], [(s * w) / 2 + s * 0.03, y, z]))
  }
  return out
}

/** A flat pane facing +z, or out of an end wall when `side` is -1 or 1. */
const pane = (w: number, h: number, at: V3, side = 0) => new THREE.PlaneGeometry(w, h).rotateY((side * Math.PI) / 2).translate(...at)

/** The windows that are lit at night, matching the buildings below. A few stay dark. */
export const litWindows = {
  shop: () => join(pane(2.9, 1.5, [-0.8, 1.35, 2.07]), pane(1.4, 1, [2.77, 2, 0], 1), pane(1.4, 1, [-2.77, 2, 0], -1)),
  house: () => join(pane(0.9, 0.9, [-1.6, 1.7, 2.37]), pane(0.9, 0.9, [1.6, 1.7, 2.37]), pane(0.7, 0.9, [2.57, 1.7, 1.15], 1), pane(0.7, 0.9, [-2.57, 1.7, -1.15], -1)),
  flats: () => join(
    pane(0.7, 0.9, [-1.733, 3.4, 2.37]), pane(0.7, 0.9, [1.733, 3.4, 2.37]), pane(0.7, 0.9, [0, 5.6, 2.37]),
    pane(0.7, 0.9, [2.67, 3.4, 1.15], 1), pane(0.7, 0.9, [2.67, 5.6, -1.15], 1),
    pane(0.7, 0.9, [-2.67, 5.6, 1.15], -1), pane(0.7, 0.9, [-2.67, 3.4, -1.15], -1),
  ),
}

// Buildings face +z and sit centred on their footprint. Vehicles point along z.
export const kit = {
  shop: () => join(
    box(W, [5.4, 3.7, 4], [0, 1.85, 0]),
    box(P, [5.6, 0.16, 4.2], [0, 3.75, 0]),
    box(W, [4.8, 0.8, 0.14], [0, 3.2, 2.08]),
    box(G, [2.9, 1.5, 0.06], [-0.8, 1.35, 2.03]),
    box(K, [0.95, 2.1, 0.06], [1.75, 1.05, 2.03]),
    ...Array.from({ length: 8 }, (_, i) => box(i % 2 ? W : D, [0.65, 0.07, 1.3], [-2.275 + i * 0.65, 2.45, 2.6], [0.38, 0, 0])),
    box(D, [0.06, 1, 1.4], [2.73, 2, 0]), box(D, [0.06, 1, 1.4], [-2.73, 2, 0]),
    tube(P, 0.5, 0.5, 0.9, [-1.5, 4.25, -0.8], undefined, 10),
    box(P, [0.9, 0.5, 0.9], [2, 0.25, 2.5]), ball(G, 0.16, [1.8, 0.58, 2.5]), ball(G, 0.16, [2.15, 0.58, 2.4]),
  ),
  house: () => join(
    box(W, [5, 3, 4.6], [0, 1.5, 0]),
    roof(D, 5.5, 1.7, 5.3, [0, 3, 0]),
    box(W, [0.5, 1.2, 0.5], [1.5, 4.4, -0.7]),
    box(K, [0.95, 2, 0.06], [0, 1, 2.33]),
    box(P, [1.5, 0.15, 0.8], [0, 0.07, 2.7]),
    ...windows(5, 4.6, [1.7], 1).slice(1),
    box(G, [0.9, 0.9, 0.06], [-1.6, 1.7, 2.33]), box(G, [0.9, 0.9, 0.06], [1.6, 1.7, 2.33]),
  ),
  flats: () => join(
    box(W, [5.2, 7, 4.6], [0, 3.5, 0]),
    box(P, [5.4, 0.2, 4.8], [0, 7.05, 0]),
    box(K, [1, 2, 0.06], [0, 1, 2.33]),
    ...windows(5.2, 4.6, [3.4, 5.6], 3),
    ...[2.7, 4.9].flatMap((y) => [box(P, [4.6, 0.1, 0.9], [0, y, 2.7]), box(W, [4.6, 0.5, 0.06], [0, y + 0.3, 3.12])]),
    tube(D, 0.6, 0.6, 1.1, [1.3, 7.7, -0.6], undefined, 10),
    box(D, [0.05, 1.5, 0.05], [-1.6, 7.8, 0]), box(D, [0.9, 0.05, 0.05], [-1.6, 8.4, 0]),
  ),
  car: () => join(
    box(W, [1.6, 0.55, 3.6], [0, 0.6, 0]),
    box(D, [1.4, 0.5, 1.9], [0, 1.1, -0.15]),
    box(W, [1.45, 0.08, 1.7], [0, 1.38, -0.15]),
    ...[-0.8, 0.8].flatMap((x) => [-1.15, 1.15].flatMap((z) => wheel(0.33, 0.2, [x, 0.33, z]))),
    box(G, [0.3, 0.16, 0.05], [-0.55, 0.68, 1.82]), box(G, [0.3, 0.16, 0.05], [0.55, 0.68, 1.82]),
  ),
  rickshaw: () => join(
    box(W, [1.3, 0.65, 1.7], [0, 0.65, -0.35]),
    box(G, [1.0, 0.6, 0.08], [0, 0.65, 0.85], [-0.25, 0, 0]),
    box(D, [1.4, 0.12, 2.2], [0, 1.85, -0.1]),
    box(D, [1.3, 0.9, 0.1], [0, 1.4, -1.15]),
    ...[-0.6, 0.6].flatMap((x) => [box(K, [0.05, 1.1, 0.05], [x, 1.3, 0.8]), ...wheel(0.27, 0.14, [x, 0.27, -0.75])]),
    ...wheel(0.27, 0.14, [0, 0.27, 1]),
  ),
  motorbike: () => join(
    ...wheel(0.33, 0.12, [0, 0.33, 0.7]), ...wheel(0.33, 0.12, [0, 0.33, -0.7]),
    box(D, [0.22, 0.35, 0.6], [0, 0.5, 0]), box(W, [0.3, 0.28, 0.55], [0, 0.82, 0.2]),
    box(K, [0.28, 0.12, 0.75], [0, 0.82, -0.42]),
    box(K, [0.06, 0.8, 0.06], [0, 0.72, 0.6], [-0.35, 0, 0]), box(K, [0.7, 0.05, 0.05], [0, 1.1, 0.46]),
  ),
  bench: () => join(
    box(W, [1.7, 0.08, 0.5], [0, 0.48, 0]), box(W, [1.7, 0.4, 0.07], [0, 0.82, -0.25]),
    box(K, [0.08, 0.48, 0.45], [-0.7, 0.24, 0]), box(K, [0.08, 0.48, 0.45], [0.7, 0.24, 0]),
  ),
  busStop: () => join(
    box(W, [3.2, 0.14, 1.5], [0, 2.5, 0]), box(P, [3, 1.5, 0.06], [0, 1.45, -0.6]),
    ...[-1.45, 1.45].flatMap((x) => [box(K, [0.09, 2.5, 0.09], [x, 1.25, -0.6]), box(K, [0.09, 2.5, 0.09], [x, 1.25, 0.6])]),
    box(D, [2.4, 0.1, 0.45], [0, 0.5, -0.3]), box(D, [0.1, 0.5, 0.3], [-0.9, 0.25, -0.3]), box(D, [0.1, 0.5, 0.3], [0.9, 0.25, -0.3]),
  ),
  cart: () => join(
    box(W, [1.9, 0.6, 0.95], [0, 0.85, 0]), box(P, [2.05, 0.08, 1.1], [0, 1.18, 0]),
    ...Array.from({ length: 6 }, (_, i) => box(i % 2 ? W : D, [0.38, 0.08, 1.5], [-0.95 + i * 0.38, 2.3, 0.05], [0.14, 0, 0])),
    ...[-0.9, 0.9].flatMap((x) => [box(K, [0.05, 1.1, 0.05], [x, 1.75, 0.4]), box(K, [0.05, 1.1, 0.05], [x, 1.75, -0.4]), tube(K, 0.36, 0.36, 0.08, [x * 0.75, 0.36, 0.5], [Math.PI / 2, 0, 0], 12)]),
    tube(D, 0.13, 0.17, 0.28, [-0.45, 1.36, 0]), tube(W, 0.08, 0.08, 0.16, [0.1, 1.3, 0.2]), tube(W, 0.08, 0.08, 0.16, [0.4, 1.3, 0.1]),
  ),
  pole: () => join(
    tube(W, 0.09, 0.13, 6.4, [0, 3.2, 0]), box(W, [1.5, 0.1, 0.1], [0, 5.9, 0]), box(W, [1.1, 0.1, 0.1], [0, 5.4, 0]),
    tube(G, 0.22, 0.22, 0.6, [0.32, 4.7, 0]),
  ),
  bush: () => join(ball(W, 0.5, [0, 0.35, 0]), ball(W, 0.38, [0.5, 0.26, 0.1]), ball(W, 0.36, [-0.45, 0.26, -0.1])),
  planter: () => join(tube(G, 0.34, 0.24, 0.5, [0, 0.25, 0]), ball(W, 0.4, [0, 0.8, 0]), ball(W, 0.22, [0.28, 0.66, 0.1])),
  bin: () => join(tube(G, 0.26, 0.22, 0.75, [0, 0.4, 0]), tube(K, 0.29, 0.29, 0.08, [0, 0.81, 0])),
  milestone: () => join(box(W, [0.5, 0.6, 0.2], [0, 0.3, 0]), tube(D, 0.25, 0.25, 0.28, [0, 0.6, 0], [Math.PI / 2, 0, 0], 14)),
  cones: () => join(...[-0.55, 0.1, 0.7].flatMap((x, i) => [box(K, [0.36, 0.05, 0.36], [x, 0.03, i * 0.12]), tube(W, 0.03, 0.14, 0.55, [x, 0.3, i * 0.12]), tube(D, 0.075, 0.105, 0.14, [x, 0.33, i * 0.12])])),
  fence: () => join(
    box(W, [3.6, 0.09, 0.06], [0, 0.75, 0]), box(W, [3.6, 0.09, 0.06], [0, 0.38, 0]),
    ...Array.from({ length: 7 }, (_, i) => box(W, [0.16, 1, 0.07], [-1.65 + i * 0.55, 0.5, 0.05])),
  ),
  streetTree: () => join(tube(W, 0.09, 0.13, 1.7, [0, 0.85, 0]), ball(W, 0.85, [0, 2.4, 0]), ball(W, 0.6, [0.55, 2.05, 0.2]), ball(W, 0.55, [-0.5, 2.1, -0.2])),
  cloud: () => join(ball(W, 1.5, [0, 0.3, 0]), ball(W, 1.1, [1.6, 0, 0.1]), ball(W, 1.05, [-1.6, 0, -0.1]), ball(W, 0.7, [2.8, -0.25, 0]), ball(W, 0.65, [-2.7, -0.25, 0])),
}

const body = (top: string, legs: string) => [
  box(legs, [0.16, 0.75, 0.18], [-0.11, 0.38, 0.06]), box(legs, [0.16, 0.75, 0.18], [0.11, 0.38, -0.06]),
  tube(top, 0.2, 0.28, 0.75, [0, 1.08, 0]), ball(W, 0.19, [0, 1.66, 0]), ball(K, 0.185, [0, 1.73, -0.05]),
]
export const people = [
  () => join(...body(W, K), box(D, [0.32, 0.42, 0.18], [0, 1.16, -0.28])), // backpack
  () => join(...body(G, W), box(K, [0.1, 0.26, 0.32], [0.34, 0.75, 0])), // bag in hand
  () => join(...body(D, W)),
]
