'use client'
import { useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { clamp, ease, ride, smooth, useUI } from '@/lib/ride'
import { RIDERS, roadZ, type RiderData } from '@/lib/scenes'
import { arrowGeometry, Blob, Inked, LIME } from './ink'
import { Label } from './Label'

const PULL_PX = 150
const BREAK_PX = 420
const SNAP_SECONDS = 0.6
const Y = 1.15

/** Formation around you once matched: x offset, z offset. */
const MATCH_SLOT: Record<string, [number, number]> = { zain: [1.7, 0.6], omar: [-1.7, 0.6], mina: [1.1, -4] }

/** Projects a world point to CSS pixels, in place. */
const toPx = (v: THREE.Vector3, cam: THREE.Camera, w: number, h: number) => {
  v.project(cam)
  return v.set((v.x * 0.5 + 0.5) * w, (-v.y * 0.5 + 0.5) * h, v.z)
}

function Rider({ data }: { data: RiderData }) {
  const { camera, size } = useThree()
  const narrow = size.width / size.height < 0.8
  const homeX = data.x * (narrow ? (data.kind === 'crew' ? 0.75 : 0.5) : 1)
  const home = useMemo(() => new THREE.Vector3(homeX, Y, roadZ(data.at, data.ahead)), [data, homeX])
  const root = useRef<THREE.Group>(null)
  const arrow = useRef<THREE.Group>(null)
  const tag = useRef<HTMLDivElement>(null)
  const [shown, setShown] = useState(false)
  const [matched, setMatched] = useState(false)
  const body = useRef({ pos: home.clone(), vel: new THREE.Vector3(), target: new THREE.Vector3(), dwell: 0, linked: false, depth: 10, from: 0, hovering: false })
  const tmp = useMemo(() => ({ a: new THREE.Vector3(), b: new THREE.Vector3() }), [])
  const phase = data.id.length * 1.7 + data.x

  useFrame((state, raw) => {
    const dt = Math.min(raw, 0.033)
    const r = body.current
    const { a, b } = tmp
    const p = ride.progress
    const ptr = ride.pointer
    const time = state.clock.elapsedTime
    let flag = false
    let link: 'you' | 'cursor' | null = null

    r.target.copy(home)
    if (data.kind === 'match') {
      // Scene 3: snap to the road, link to you, then leave together.
      const k = smooth(0.285, 0.325, p)
      const [ox, oz] = MATCH_SLOT[data.id]
      b.set(ride.you.x + ox * (narrow ? 0.6 : 1), Y, ride.you.z + oz)
      r.target.lerp(b, k)
      flag = k > 0.6
      if (flag && p < 0.44) link = 'you'
    } else if (data.kind === 'crew') {
      // Scene 7: people who rode together, now side by side.
      const away = (1 - smooth(0.67, 0.74, p)) * 60 + smooth(0.83, 0.9, p) * 70
      r.target.z = ride.camZ - data.ahead - away
    }

    const d = ride.camZ - r.pos.z
    const show = (d > 2 && d < 62) || r.linked
    if (show !== shown) setShown(show)

    // Cursor attraction, measured on screen.
    let near = false
    const ref = a.copy(r.linked ? r.pos : home)
    const ahead = ride.camZ - ref.z
    if (data.kind === 'roadside' && ptr.active && !ride.touch && ahead > 3 && ahead < 34) {
      toPx(ref, camera, size.width, size.height)
      const gap = Math.hypot(ref.x - ptr.x, ref.y - ptr.y)
      near = gap < PULL_PX
      const still = performance.now() - ptr.movedAt > 90
      r.dwell = near ? (still ? r.dwell + dt : r.dwell * 0.9) : 0
      if (!r.linked && r.dwell > SNAP_SECONDS) {
        r.linked = true
        r.depth = clamp(d, 8, 15)
        r.from = ride.camZ
        ride.convoy.push(data.id)
        useUI.getState().collect(data.id)
      }
      if (r.linked && (gap > BREAK_PX || r.from - ride.camZ > 55)) r.linked = false
    } else r.linked = false
    const place = ride.convoy.indexOf(data.id)
    if (!r.linked && place >= 0) ride.convoy.splice(place, 1)

    if (near || r.linked) {
      ride.pulling = true
      const depth = r.linked ? r.depth : d
      b.set(ptr.nx, ptr.ny, 0.5).unproject(camera).sub(camera.position)
      b.multiplyScalar(-depth / b.z).add(camera.position)
      b.y = clamp(b.y, 0.8, 5)
      if (r.linked) {
        const i = Math.max(0, place)
        r.target.set(b.x + (i % 2 ? 1 : -1) * (1.1 + i * 0.45), Math.max(0.8, b.y - 0.5 - i * 0.2), ride.camZ - depth)
        flag = true
        link = 'cursor'
      } else r.target.lerp(b, 0.4)
    }
    if (near !== r.hovering) {
      r.hovering = near
      if (near) {
        if (!ride.hover || ride.hover === 'drop pin') ride.hover = 'connect'
      } else if (ride.hover === 'connect') ride.hover = null
    }
    if (flag !== matched) setMatched(flag)

    if (!show || !root.current || !arrow.current) {
      ride.links.delete(data.id)
      r.pos.copy(r.target)
      r.vel.set(0, 0, 0)
      return
    }

    // Spring sideways; follow depth tightly so moving riders never lag behind the bike.
    r.vel.x += ((r.target.x - r.pos.x) * 46 - r.vel.x * 8.5) * dt
    r.vel.y += ((r.target.y - r.pos.y) * 46 - r.vel.y * 8.5) * dt
    r.pos.x += r.vel.x * dt
    r.pos.y += r.vel.y * dt
    r.pos.z = ease(r.pos.z, r.target.z, dt, data.kind === 'roadside' && !r.linked ? 4 : 16)
    root.current.position.set(r.pos.x, 0, r.pos.z)
    arrow.current.position.y = r.pos.y + (ride.reduced ? 0 : Math.sin(time * 1.6 + phase) * 0.04)

    a.copy(r.pos)
    toPx(a, camera, size.width, size.height)

    // Where the tip points: the cursor, a fresh pin, or down the road.
    let turn = 0
    if (near || r.linked) turn = clamp(Math.atan2(a.x - ptr.x, a.y - ptr.y), -1.9, 1.9)
    else if (ride.lastPin && data.kind === 'roadside' && r.pos.distanceTo(ride.lastPin) < 18) {
      b.copy(ride.lastPin)
      toPx(b, camera, size.width, size.height)
      turn = Math.atan2(a.x - b.x, a.y - b.y)
    }
    arrow.current.rotation.z = ease(arrow.current.rotation.z, turn - r.vel.x * 0.04, dt, 9)

    if (tag.current) tag.current.style.opacity = String(clamp((32 - d) / 9, 0, 1) * clamp((d - 3) / 2, 0, 1))

    if (link === 'you') {
      b.copy(ride.you)
      toPx(b, camera, size.width, size.height)
      ride.links.set(data.id, { x1: a.x, y1: a.y, x2: b.x, y2: b.y })
    } else if (link === 'cursor') ride.links.set(data.id, { x1: a.x, y1: a.y, x2: ptr.x, y2: ptr.y })
    else ride.links.delete(data.id)
  })

  return (
    <group ref={root} visible={shown}>
      <Blob r={0.4} />
      <group ref={arrow}>
        <Inked geometry={arrowGeometry} color={LIME} flat thickness={0.035} rotation-x={-0.25} />
      </group>
      {shown && (
        <Label center position={[0, 0.2, 0]} zIndexRange={[9, 5]} pointerEvents="none">
          <div ref={tag} className={`tag rounded-sm px-1.5 py-0.5 ${matched ? 'bg-ink text-lime' : 'bg-white/90'}`} style={{ opacity: 0 }}>
            {matched ? 'Matched' : data.kind === 'crew' ? data.name : narrow ? `${data.name} · ${data.time}` : `${data.name} → ${data.to} · ${data.time}`}
          </div>
        </Label>
      )}
    </group>
  )
}

/** Scenes 1 to 3: the lone lime arrow up ahead is you. */
function You() {
  const ref = useRef<THREE.Group>(null)
  useFrame(({ clock }) => {
    const p = ride.progress
    const d = 13 + (1 - smooth(0.02, 0.07, p)) * 60 + smooth(0.42, 0.49, p) * 70
    ride.you.set(ride.reduced ? 0 : Math.sin(clock.elapsedTime * 0.7) * 0.25, Y, ride.camZ - d)
    ref.current!.position.set(ride.you.x, 0, ride.you.z)
    ref.current!.visible = d < 60
  })
  return (
    <group ref={ref}>
      <Blob r={0.5} />
      <Inked geometry={arrowGeometry} color={LIME} flat thickness={0.04} position-y={Y} scale={1.25} rotation-x={-0.25} />
    </group>
  )
}

/** Riders always moving in the distance, so the world never freezes. */
function Ambient() {
  const refs = useRef<(THREE.Group | null)[]>([])
  useFrame(({ clock }) => {
    const t = ride.reduced ? 0 : clock.elapsedTime
    refs.current.forEach((g, i) => {
      if (!g) return
      g.position.set([-1.6, 1.7, 0.7][i], 0, ride.camZ - (43 + Math.sin(t * (0.22 + i * 0.07) + i * 2.1) * 9))
      g.visible = ride.progress < 0.84
    })
  })
  return [0, 1, 2].map((i) => (
    <group key={i} ref={(g) => { refs.current[i] = g }}>
      <Inked geometry={arrowGeometry} color={LIME} flat thickness={0.05} position-y={Y} rotation-x={-0.25} />
    </group>
  ))
}

export function Riders() {
  return (
    <>
      <You />
      <Ambient />
      {RIDERS.map((r) => <Rider key={r.id} data={r} />)}
    </>
  )
}
