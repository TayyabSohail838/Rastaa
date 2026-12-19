'use client'
import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { ride, smooth } from '@/lib/ride'
import { JUNCTION_Z, RIDERS, ROAD_END_Z, SCENES, SIGN_AHEAD, roadZ } from '@/lib/scenes'
import { GREY, INK, Inked, InkedInstances, PAPER, type Item } from './ink'
import { kit, litWindows, onBranch, people, rng } from './streetKit'
import { DAY, LAMPLIGHT, NIGHT } from './night'
import { useTheme } from './theme'

const FRONT = 9 // where the buildings start, metres from the centre line
const PAVE_IN = 3.12
const PAVE_OUT = 8.2
const NAMES = ['Chai Dhaba', 'Book Shop', 'Bakery', 'General Store', 'Juice Corner', 'Tyre Shop']
const noRaycast = () => null

type Kind = keyof typeof kit
type Placed = Partial<Record<Kind, Item[]>>

const signs = SCENES.flatMap((s) => (s.sign ? [{ side: s.sign.side === 'left' ? -1 : 1, z: roadZ(s.at, SIGN_AHEAD) }] : []))
const riders = RIDERS.filter((r) => r.kind !== 'crew').map((r) => ({ x: r.x, z: roadZ(r.at, r.ahead) }))

/** Sign text is HTML and always draws on top, so nothing tall may stand between the rider and a sign. */
const hidesSign = (side: number, z: number) => signs.some((s) => s.side === side && z > s.z - 4 && z < s.z + 19)
const onSign = (side: number, z: number) => signs.some((s) => s.side === side && Math.abs(s.z - z) < 1.8)
const onRider = (x: number, z: number, r: number) => riders.some((p) => Math.abs(p.x - x) < r + 0.9 && Math.abs(p.z - z) < r + 1)

function plan(lite: boolean) {
  const r = rng(77)
  const low: Placed = {}
  const tall: Placed = {} // rises after the start, so it never covers the wordmark
  const shops: Item[] = []
  const add = (to: Placed, k: Kind, it: Item) => (to[k] ??= []).push(it)
  const pick = <T,>(list: T[]) => list[Math.floor(r() * list.length)]

  for (const side of [-1, 1]) {
    const face = (side * -Math.PI) / 2 // turns +z toward the road

    // Street front: buildings with trees and fences in the gaps.
    let last: Kind | null = null
    for (let z = -9; z > ROAD_END_Z - 26; ) {
      const kinds = (['shop', 'shop', 'house', 'flats'] as Kind[]).filter((k) => k === 'shop' || k !== last)
      const kind = pick(kinds)
      const x = side * (FRONT + 2.3 + r() * 0.8)
      if (onBranch(x, z, 4)) { z -= 2; continue }
      const it: Item = { p: [x, 0, z], r: face }
      add(z > -34 ? tall : low, kind, it)
      if (kind === 'shop') shops.push(it)
      last = kind
      const gap = 4.4
      const gz = z - 2.8 - gap / 2
      if (!onBranch(side * 9.8, gz, 2)) {
        if (r() < 0.6) add(low, 'fence', { p: [side * 9.1, 0, gz], r: face })
        const s = 1.1 + r() * 0.5
        add(gz > -30 ? tall : low, 'streetTree', { p: [side * 11, 0, gz], s: [s, s, s], r: r() * 6 })
        if (r() < 0.7) add(low, 'bush', { p: [side * 9.9, 0, gz + 1], r: r() * 6 })
      }
      z -= 5.6 + gap
    }

    // Parked and standing things at the back of the pavement.
    const big: Kind[] = ['car', 'rickshaw', 'motorbike', 'cart', 'busStop', 'streetTree', 'car', 'motorbike']
    for (let i = side > 0 ? 3 : 0, z = -11; z > ROAD_END_Z + 9; z -= (lite ? 10 : 7.5) + r() * 2) {
      const kind = big[i % big.length]
      const x = side * (kind === 'streetTree' ? 7.7 : 7)
      const isTall = !['car', 'motorbike'].includes(kind)
      if (onBranch(x, z, 2) || onRider(x, z, 1.8) || (isTall && hidesSign(side, z)) || onSign(side, z)) { i++; continue }
      const faces = kind === 'cart' || kind === 'busStop'
      add(isTall && z > -30 ? tall : low, kind, { p: [x, 0, z], r: faces ? face : side < 0 ? 0 : Math.PI })
      i++
    }

    // Knee-high things close to the kerb, stopping before the final call to action. These give the strongest sense of speed.
    const small: Kind[] = ['bush', 'bin', 'planter', 'bench', 'milestone', 'planter', 'cones', 'bush']
    for (let i = side > 0 ? 4 : 0, z = -7; z > ROAD_END_Z + 16; z -= (lite ? 6 : 4) + r() * 1.6) {
      const kind = small[i++ % small.length]
      const x = side * (4.3 + r() * 0.9)
      if (onBranch(x, z, 1) || onRider(x, z, 0.7) || onSign(side, z)) continue
      add(low, kind, { p: [x, 0, z], r: kind === 'bench' ? face : kind === 'milestone' ? 0 : r() * 0.8 })
    }
  }

  // Power line down the left side, and clouds.
  const poles: Item[] = []
  for (let z = -16; z > ROAD_END_Z - 20; z -= 18) if (!onBranch(-8.5, z, 1)) poles.push({ p: [-8.5, 0, z] })
  tall.pole = poles
  const clouds: Item[] = []
  for (let z = -40; z > ROAD_END_Z - 70; z -= lite ? 26 : 15) {
    const s = 0.8 + r() * 0.8
    clouds.push({ p: [(clouds.length % 2 ? 1 : -1) * (7 + r() * 17), 11 + r() * 5, z], s: [s, s * 0.8, s] })
  }
  return { low, tall, shops, poles, clouds }
}

function Things({ placed }: { placed: Placed }) {
  const list = useMemo(() => (Object.keys(placed) as Kind[]).map((k) => ({ k, geometry: kit[k](), items: placed[k]! })), [placed])
  return <>{list.map(({ k, geometry, items }) => <InkedInstances key={k} geometry={geometry} items={items} painted thickness={0.028} />)}</>
}

/** Warm windows, laid just in front of the grey ones. */
function LitWindows({ placed }: { placed: Placed }) {
  const meshes = useMemo(() => (Object.keys(litWindows) as (keyof typeof litWindows)[]).flatMap((k) => {
    const items = placed[k]
    if (!items) return []
    const mesh = new THREE.InstancedMesh(litWindows[k](), new THREE.MeshBasicMaterial({ color: LAMPLIGHT }), items.length)
    const o = new THREE.Object3D()
    items.forEach((it, i) => {
      o.position.set(...it.p)
      o.rotation.y = it.r ?? 0
      o.updateMatrix()
      mesh.setMatrixAt(i, o.matrix)
    })
    mesh.raycast = noRaycast
    return [mesh]
  }), [placed])
  return <>{meshes.map((m) => <primitive key={m.uuid} object={m} />)}</>
}

/** One flat name board per shop, batched by name. */
function ShopNames({ shops }: { shops: Item[] }) {
  const night = useTheme((s) => s.night)
  const groups = useMemo(() => NAMES.map((name, n) => {
    const canvas = document.createElement('canvas')
    canvas.width = 768
    canvas.height = 112
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    texture.anisotropy = 8
    const draw = () => {
      const c = canvas.getContext('2d')!
      c.fillStyle = '#ffffff'
      c.fillRect(0, 0, 768, 112)
      c.fillStyle = INK
      c.font = `700 84px ${getComputedStyle(document.body).fontFamily}`
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      c.fillText(name, 384, 60)
      texture.needsUpdate = true
    }
    const mine = shops.filter((_, i) => i % NAMES.length === n)
    const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(4.6, 0.67), new THREE.MeshBasicMaterial({ map: texture }), mine.length)
    const o = new THREE.Object3D()
    mine.forEach((it, i) => {
      o.position.set(it.p[0] - Math.sign(it.p[0]) * 2.17, 3.2, it.p[2])
      o.rotation.y = it.r!
      o.updateMatrix()
      mesh.setMatrixAt(i, o.matrix)
    })
    mesh.raycast = noRaycast
    return { name, mesh, draw }
  }), [shops])
  useEffect(() => {
    const draw = () => groups.forEach((g) => g.draw())
    draw()
    void document.fonts.ready.then(draw)
  }, [groups])
  // At night the boards are backlit.
  useEffect(() => {
    groups.forEach((g) => (g.mesh.material as THREE.MeshBasicMaterial).color.set((night ? NIGHT : DAY).shopSign))
  }, [groups, night])
  return <>{groups.map((g) => <primitive key={g.name} object={g.mesh} />)}</>
}

function Wires({ poles }: { poles: Item[] }) {
  const geometry = useMemo(() => {
    const pts: number[] = []
    for (let i = 0; i + 1 < poles.length; i++) {
      const [a, b] = [poles[i].p, poles[i + 1].p]
      for (const [dx, y] of [[-0.7, 6], [0.7, 6], [-0.5, 5.5], [0.5, 5.5]]) {
        for (let k = 0; k < 10; k++) {
          for (const t of [k / 10, (k + 1) / 10]) pts.push(a[0] + dx, y - 4 * t * (1 - t) * 0.7, a[2] + (b[2] - a[2]) * t)
        }
      }
    }
    return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
  }, [poles])
  return (
    <lineSegments geometry={geometry} raycast={noRaycast}>
      <lineBasicMaterial color={INK} />
    </lineSegments>
  )
}

function Pavement() {
  const c = useTheme((s) => (s.night ? NIGHT : DAY))
  const joints = useRef<THREE.InstancedMesh>(null)
  const runs = [[12, JUNCTION_Z + 1.5], [JUNCTION_Z - 11.5, ROAD_END_Z]]
  const zs = useMemo(() => {
    const out: [number, number][] = []
    for (const [from, to] of [[12, JUNCTION_Z + 1.5], [JUNCTION_Z - 11.5, ROAD_END_Z]]) {
      for (let z = from - 2.4; z > to; z -= 2.4) out.push([-1, z], [1, z])
    }
    return out
  }, [])
  useEffect(() => {
    const o = new THREE.Object3D()
    o.rotation.x = -Math.PI / 2
    zs.forEach(([side, z], i) => {
      o.position.set((side * (PAVE_IN + PAVE_OUT)) / 2, 0.008, z)
      o.updateMatrix()
      joints.current!.setMatrixAt(i, o.matrix)
    })
    joints.current!.instanceMatrix.needsUpdate = true
    joints.current!.computeBoundingSphere()
  }, [zs])
  return (
    <>
      {runs.flatMap(([from, to]) => [-1, 1].map((s) => (
        <group key={`${from}${s}`} position-z={(from + to) / 2}>
          <mesh rotation-x={-Math.PI / 2} position={[(s * (PAVE_IN + PAVE_OUT)) / 2, -0.015, 0]} raycast={noRaycast}>
            <planeGeometry args={[PAVE_OUT - PAVE_IN, from - to]} />
            <meshBasicMaterial color={c.pave} />
          </mesh>
          <mesh rotation-x={-Math.PI / 2} position={[s * PAVE_OUT, 0.01, 0]} raycast={noRaycast}>
            <planeGeometry args={[0.06, from - to]} />
            <meshBasicMaterial color={c.kerb} />
          </mesh>
        </group>
      )))}
      <instancedMesh ref={joints} args={[undefined, undefined, zs.length]} raycast={noRaycast}>
        <planeGeometry args={[PAVE_OUT - PAVE_IN, 0.035]} />
        <meshBasicMaterial color={c.joint} />
      </instancedMesh>
    </>
  )
}

/** People strolling up and down the pavement. */
function Walkers({ lite }: { lite: boolean }) {
  const geos = useMemo(() => people.map((p) => p()), [])
  const list = useMemo(() => {
    const r = rng(19)
    const out: { x: number; z: number; speed: number; dir: number; phase: number; geo: number }[] = []
    for (let i = 0, z = -20; z > ROAD_END_Z + 20; z -= lite ? 15 : 9, i++) {
      const side = i % 2 ? 1 : -1
      const x = side * (5.7 + r() * 0.4)
      if (onBranch(x, z, 5) || hidesSign(side, z) || onRider(x, z, 4)) continue
      out.push({ x, z, speed: 0.7 + r() * 0.5, dir: r() < 0.5 ? 1 : -1, phase: r() * 8, geo: i % geos.length })
    }
    return out
  }, [lite, geos])
  const refs = useRef<(THREE.Group | null)[]>([])
  useFrame(({ clock }) => {
    list.forEach((w, i) => {
      const g = refs.current[i]!
      const ahead = ride.camZ - w.z
      g.visible = ahead > -5 && ahead < 66
      if (!g.visible || ride.reduced) return
      // A slow there-and-back walk over 8 metres.
      const t = ((clock.elapsedTime * w.speed) / 4 + w.phase) % 4
      const out = t < 2
      g.position.z = w.z + w.dir * ((out ? t : 4 - t) * 4 - 4)
      g.rotation.y = (out ? w.dir > 0 : w.dir < 0) ? 0 : Math.PI
      const step = clock.elapsedTime * w.speed * 6
      g.position.y = Math.abs(Math.sin(step)) * 0.06
      g.rotation.z = Math.sin(step) * 0.05
    })
  })
  return (
    <>
      {list.map((w, i) => (
        <group key={i} ref={(g) => { refs.current[i] = g }} position={[w.x, 0, w.z]}>
          <Inked geometry={geos[w.geo]} painted thickness={0.024} />
        </group>
      ))}
    </>
  )
}

/** A loose flock that keeps ahead of the rider. */
function Birds() {
  const root = useRef<THREE.Group>(null)
  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0.55, 0.28, 0, 0.5, 0.36, 0, 0, 0, 0, 0.5, 0.36, 0, 0, 0.1, 0, 0, 0, 0, -0.5, 0.36, 0, -0.55, 0.28, 0, 0, 0, 0, 0, 0.1, 0, -0.5, 0.36, 0], 3))
    return g
  }, [])
  const flock = [[0, 0], [1.5, 0.6], [-1.4, 0.8], [2.9, 1.4], [-2.6, 1.7], [4.4, 1.5]]
  useFrame(({ clock }) => {
    const t = ride.reduced ? 2 : clock.elapsedTime
    const g = root.current!
    g.position.set(Math.sin(t * 0.13) * 13, 8.6 + Math.sin(t * 0.4) * 0.5, ride.camZ - 27)
    g.children.forEach((b, i) => { b.scale.y = ride.reduced ? 1 : 0.35 + Math.sin(t * 7 + i * 1.7) * 0.8 })
  })
  return (
    <group ref={root}>
      {flock.map(([x, y], i) => (
        <mesh key={i} geometry={geometry} position={[x, y, -Math.abs(x) * 0.5]} raycast={noRaycast}>
          <meshBasicMaterial color={INK} side={THREE.DoubleSide} />
        </mesh>
      ))}
    </group>
  )
}

/** Everything that makes the sides of the road feel lived in. */
export function Street({ lite }: { lite: boolean }) {
  const night = useTheme((s) => s.night)
  const { low, tall, shops, poles, clouds } = useMemo(() => plan(lite), [lite])
  const [nearShops, farShops] = useMemo(() => [shops.filter((s) => s.p[2] > -34), shops.filter((s) => s.p[2] <= -34)], [shops])
  const cloud = useMemo(() => kit.cloud(), [])
  const rising = useRef<THREE.Group>(null)
  const sky = useRef<THREE.Group>(null)
  useFrame(() => {
    const k = smooth(0.008, 0.045, ride.progress)
    rising.current!.visible = k > 0
    rising.current!.scale.y = Math.max(0.001, k)
    // Clouds wait until the wordmark has faded.
    const c = smooth(0.04, 0.085, ride.progress)
    sky.current!.visible = c > 0
    sky.current!.position.y = (1 - c) * 14
  })
  return (
    <>
      <Pavement />
      <Things placed={low} />
      <ShopNames shops={farShops} />
      {night && <LitWindows placed={low} />}
      <Walkers lite={lite} />
      <group ref={rising}>
        <Things placed={tall} />
        <ShopNames shops={nearShops} />
        {night && <LitWindows placed={tall} />}
        <Wires poles={poles} />
      </group>
      <group ref={sky}>
        <InkedInstances geometry={cloud} items={clouds} color={PAPER} ink={(night ? NIGHT : DAY).haze} thickness={0.05} />
        <Birds />
      </group>
    </>
  )
}
