'use client'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { clamp, ease, ride, smooth } from '@/lib/ride'
import { CHAT, JUNCTION, JUNCTION_Z, ROAD_LENGTH, SCENES, roadZ } from '@/lib/scenes'
import { Bike } from './Bike'
import { Car } from './Car'
import { Inked, PAPER } from './ink'
import { Label } from './Label'
import { Pins } from './PinDrop'
import { Riders } from './Riders'
import { Road } from './Road'
import { Roadside } from './Roadside'
import { Sign, signFade } from './Sign'
import { Street } from './Street'
import { DAY, NIGHT } from './night'
import { useTheme } from './theme'
import { Warmup } from './Warmup'

const EYE = 1.75

/** Scroll moves the camera forward, the cursor steers. Mounts first so everything else reads a fresh camera. */
function Rig({ lite, onWeak }: { lite: boolean; onWeak: () => void }) {
  const { size, camera, setDpr } = useThree()
  const perf = useRef({ time: 0, frames: 0, strikes: 0 })
  const look = useRef({ x: 0, y: 0 })
  const started = useRef(false)
  const css = useRef({ line: '', sky: '' })

  useFrame((state, raw) => {
    const dt = Math.min(raw, 0.05)
    const cam = camera as THREE.PerspectiveCamera
    if (!started.current) {
      ride.progress = ride.target
      started.current = true
    }
    const before = ride.progress
    ride.progress = ride.reduced ? ride.target : ease(before, ride.target, dt, 7)
    ride.camZ = -ride.progress * ROAD_LENGTH
    const v = (Math.abs(ride.progress - before) * ROAD_LENGTH) / Math.max(dt, 0.001)
    ride.speed = ease(ride.speed, clamp((v - 8) / 70, 0, 1), dt, 6)

    const on = ride.pointer.active && !ride.reduced && !ride.touch
    look.current.x = ease(look.current.x, on ? ride.pointer.nx : 0, dt)
    look.current.y = ease(look.current.y, on ? ride.pointer.ny : 0, dt)
    const { x, y } = look.current
    const arrive = smooth(0.93, 1, ride.progress)
    const narrow = size.width / size.height < 0.8
    cam.rotation.order = 'YXZ'
    cam.position.set(x * 0.9 * (1 - arrive * 0.6), EYE, ride.camZ)
    cam.rotation.set(y * 0.045 + arrive * 0.07, -x * 0.035, -x * 0.018)
    const fov = (narrow ? 74 : 55) + (ride.reduced ? 0 : ride.speed * 9)
    if (Math.abs(cam.fov - fov) > 0.01) {
      cam.fov = fov
      cam.updateProjectionMatrix()
    }
    cam.updateMatrixWorld()

    // The wordmark is HTML in the sky, so tell it where the horizon is.
    const horizon = 0.5 + Math.tan(cam.rotation.x) / Math.tan((cam.fov * Math.PI) / 360) / 2
    const root = document.documentElement.style
    // Writing these restyles the whole page, so only do it when they change.
    const line = `${(horizon * size.height).toFixed(1)}px`
    const sky = (1 - smooth(0.012, 0.055, ride.progress)).toFixed(3)
    if (line !== css.current.line) root.setProperty('--horizon', (css.current.line = line))
    if (sky !== css.current.sky) root.setProperty('--sky', (css.current.sky = sky))
    ride.pulling = false // riders set it again this frame

    // Weak devices: drop resolution first, then hand over to the illustrated version.
    const w = perf.current
    if (document.hidden || state.clock.elapsedTime < 3) {
      w.time = 0
      w.frames = 0
      return
    }
    w.time += raw
    w.frames++
    if (w.time > 2.5) {
      const fps = w.frames / w.time
      if (fps < 40) setDpr(1)
      w.strikes = fps < 18 ? w.strikes + 1 : 0
      if (w.strikes >= 2 && lite) onWeak()
      w.time = 0
      w.frames = 0
    }
  })
  return null
}

function Chat() {
  const [count, setCount] = useState(0)
  const ref = useRef<THREE.Group>(null)
  const narrow = useThree((s) => s.size.width / s.size.height < 0.8)
  useFrame(({ clock }) => {
    const p = ride.progress
    const next = p < 0.6 || p > 0.7 ? 0 : p < 0.63 ? 1 : 2
    if (next !== count) setCount(next)
    ref.current!.position.y = ride.reduced ? 0 : Math.sin(clock.elapsedTime) * 0.12 + smooth(0.6, 0.7, p) * 0.7
  })
  const z = roadZ(0.65, 11)
  const at: [number, number, number][] = narrow ? [[-0.9, 1.05, z], [-1.6, 0.15, z]] : [[-5, 3, z], [-3.6, 2, z]]
  return (
    <group ref={ref}>
      {CHAT.map((c, i) => (
        <Label key={c.text} center position={at[i]} zIndexRange={[9, 5]} pointerEvents="none">
          <div className={`bubble ${i < count ? '' : 'off'} ${c.mine ? 'mine' : ''}`}>{c.text}</div>
        </Label>
      ))}
    </group>
  )
}

/** Scene 8: an overhead sign where the road splits. */
function Gantry() {
  const narrow = useThree((s) => s.size.width / s.size.height < 0.8)
  const [shown, setShown] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const w = narrow ? 3.9 : 9.4
  const h = narrow ? 2.3 : 1.2
  const geo = useMemo(() => ({
    beam: new THREE.BoxGeometry(w, h, 0.14),
    post: new THREE.BoxGeometry(0.18, 5.2, 0.18),
  }), [w, h])
  const z = JUNCTION_Z + 3
  useFrame(() => {
    const d = ride.camZ - z
    const s = d > 0.5 && d < 46
    if (s !== shown) setShown(s)
    if (box.current) box.current.style.opacity = String(signFade(d))
  })
  return (
    <group position={[0, 0, z]}>
      {[-1, 1].map((k) => <Inked key={k} geometry={geo.post} position={[k * (narrow ? 1.8 : 4.4), 2.6, -0.1]} />)}
      <group position-y={narrow ? 5 : 4.6}>
        <Inked geometry={geo.beam} color={PAPER} flat />
        {shown && (
          <Label transform scale={0.25} position={[0, 0, 0.08]} zIndexRange={[30, 10]} pointerEvents="none">
            <div ref={box} className={`flex items-center justify-around divide-ink ${narrow ? 'flex-col' : 'divide-x-4'}`} style={{ width: w * 160, height: h * 160, opacity: 0 }}>
              {JUNCTION.map((j) => <p key={j} className="tag flex-1 content-center text-center font-semibold !text-[46px]">{j}</p>)}
            </div>
          </Label>
        )}
      </group>
    </group>
  )
}

/** Daylight, or dim blue moonlight. Lamps, windows and the headlight add their own glow. */
function Atmosphere() {
  const night = useTheme((s) => s.night)
  return (
    <>
      <fog attach="fog" args={[(night ? NIGHT : DAY).fog, 16, 62]} />
      <ambientLight intensity={night ? 1.1 : 2.3} color={night ? '#93a5e0' : '#ffffff'} />
      <directionalLight position={[-4, 8, 6]} intensity={night ? 0.55 : 1.3} color={night ? '#b9c8ff' : '#ffffff'} />
    </>
  )
}

/** Whichever the visitor chose to ride. */
function Vehicle() {
  const vehicle = useTheme((s) => s.vehicle)
  const intro = useRef(0)
  const last = useRef(vehicle)
  // After a switch the new one rises straight away, without the opening pause.
  if (last.current !== vehicle) {
    last.current = vehicle
    intro.current = 0.55
  }
  return vehicle === 'car' ? <Car intro={intro} /> : <Bike intro={intro} />
}

export default function RoadScene({ lite, onWeak, onReady }: { lite: boolean; onWeak: () => void; onReady: () => void }) {
  const [ready, setReady] = useState(false)
  useEffect(() => () => {
    ride.links.clear()
    ride.convoy.length = 0
    ride.hover = null
  }, [])
  return (
    <Canvas
      frameloop={ready ? 'always' : 'never'} flat dpr={[1, 1.5]} camera={{ fov: 55, near: 0.1, far: 110, position: [0, EYE, 0] }}
      gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
    >
      <Rig lite={lite} onWeak={onWeak} />
      <Atmosphere />
      <Road />
      <Roadside lite={lite} />
      <Street lite={lite} />
      {SCENES.filter((s) => s.sign).map((s) => <Sign key={s.id} scene={s} />)}
      <Gantry />
      <Chat />
      <Riders />
      <Pins />
      <Vehicle />
      <Warmup onReady={() => { setReady(true); onReady() }} />
    </Canvas>
  )
}
