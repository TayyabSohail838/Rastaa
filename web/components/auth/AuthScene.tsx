'use client'
import { useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { clamp, ease, ride } from '@/lib/ride'
import { ROAD_LENGTH } from '@/lib/scenes'
import { Bike } from '../landing/Bike'
import { arrowGeometry, Blob, Inked, LIME } from '../landing/ink'
import { Pins } from '../landing/PinDrop'
import { Road } from '../landing/Road'
import { Roadside } from '../landing/Roadside'
import { Street } from '../landing/Street'
import { Warmup } from '../landing/Warmup'

const EYE = 1.75

/** Rides to `ride.target`, which the form moves forward one step at a time. */
function Rig() {
  const started = useRef(false)
  const look = useRef(0)
  useFrame(({ camera, size }, raw) => {
    const dt = Math.min(raw, 0.05)
    const cam = camera as THREE.PerspectiveCamera
    // Arrive with a short roll, and never ride a long way backwards.
    if (!started.current || ride.target < ride.progress - 0.15) ride.progress = ride.target - 0.03
    started.current = true
    const before = ride.progress
    ride.progress = ride.reduced ? ride.target : ease(before, ride.target, dt, 2.4)
    ride.camZ = -ride.progress * ROAD_LENGTH
    const v = ((ride.progress - before) * ROAD_LENGTH) / Math.max(dt, 0.001)
    ride.speed = ease(ride.speed, clamp((v - 8) / 70, 0, 1), dt, 6)

    look.current = ease(look.current, ride.pointer.active && !ride.reduced ? ride.pointer.nx : 0, dt)
    cam.rotation.order = 'YXZ'
    cam.position.set(look.current * 0.4, EYE, ride.camZ)
    cam.rotation.set(0, -look.current * 0.02, -look.current * 0.01)
    cam.fov = (size.width < 1024 ? 66 : 55) + (ride.reduced ? 0 : ride.speed * 9)
    // Slide the picture so the road runs beside the sign, or above it on small screens.
    const wide = size.width >= 1024
    cam.setViewOffset(size.width, size.height, wide ? -size.width * 0.2 : 0, wide ? 0 : size.height * 0.31, size.width, size.height)
    cam.updateMatrixWorld()
  })
  return null
}

/** Three riders going your way, just ahead on the log-in road. */
function Company() {
  const ref = useRef<THREE.Group>(null)
  useFrame(({ clock }) => {
    const g = ref.current!
    g.visible = ride.progress < 0.7
    g.position.z = ride.camZ - 13
    g.children.forEach((c, i) => { c.position.y = ride.reduced ? 0 : Math.sin(clock.elapsedTime * 1.6 + i * 2) * 0.06 })
  })
  return (
    <group ref={ref}>
      {[[-1.5, -2], [0.2, 0], [1.7, -3]].map(([x, z]) => (
        <group key={x} position={[x, 0, z]}>
          <Blob r={0.4} />
          <Inked geometry={arrowGeometry} color={LIME} flat thickness={0.03} position-y={0.95} />
        </group>
      ))}
    </group>
  )
}

function WideBike() {
  return useThree((s) => s.size.width >= 1024) ? <Bike /> : null
}

export default function AuthScene({ lite }: { lite: boolean }) {
  const [ready, setReady] = useState(false)
  return (
    <Canvas
      frameloop={ready ? 'always' : 'never'} flat dpr={[1, 1.5]} camera={{ fov: 55, near: 0.1, far: 110, position: [0, EYE, 0] }}
      gl={{ antialias: true, alpha: true }} style={{ pointerEvents: 'none', opacity: ready ? 1 : 0, transition: 'opacity 0.4s' }}
    >
      <Rig />
      <fog attach="fog" args={['#ffffff', 16, 62]} />
      <ambientLight intensity={2.3} />
      <directionalLight position={[-4, 8, 6]} intensity={1.3} />
      <Road />
      <Roadside lite={lite} />
      <Street lite={lite} />
      <Company />
      <Pins />
      <WideBike />
      <Warmup onReady={() => setReady(true)} />
    </Canvas>
  )
}
