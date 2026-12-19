'use client'
import { useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import { useRouter } from 'next/navigation'
import * as THREE from 'three'
import { ease, ride, useUI, type Pin } from '@/lib/ride'
import { ROAD_END_Z } from '@/lib/scenes'
import { Blob, Inked, LIME, pinGeometry } from './ink'
import { Label } from './Label'

const MAX_PINS = 5
const noRaycast = () => null

/** Standard bounce-out curve. */
const bounce = (t: number) => {
  const n = 7.5625
  const d = 2.75
  if (t < 1 / d) return n * t * t
  if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75
  if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375
  return n * (t -= 2.625 / d) * t + 0.984375
}

const Eye = () => (
  <mesh position={[0, 2.1, 1.05]} raycast={noRaycast}>
    <circleGeometry args={[0.36, 24]} />
    <meshBasicMaterial color="#ffffff" />
  </mesh>
)

function DroppedPin({ pin, fading, latest }: { pin: Pin; fading: boolean; latest: boolean }) {
  const body = useRef<THREE.Group>(null)
  const ring = useRef<THREE.Mesh>(null)
  const ringMat = useRef<THREE.MeshBasicMaterial>(null)
  const t = useRef(0)
  const [near, setNear] = useState(true)
  useFrame((_, dt) => {
    t.current += Math.min(dt, 0.05)
    const k = ride.reduced ? 1 : bounce(Math.min(1, t.current / 0.7))
    body.current!.position.y = (1 - k) * 5
    body.current!.scale.setScalar(ease(body.current!.scale.x, fading ? 0.16 : 0.34, dt, 3))
    const r = Math.min(1, Math.max(0, t.current - 0.25))
    ring.current!.scale.setScalar(0.2 + r * 1.6)
    ringMat.current!.opacity = r > 0 && !ride.reduced ? 1 - r : 0
    const ahead = ride.camZ - pin.z
    const n = ahead > 2 && ahead < 32
    if (n !== near) setNear(n)
  })
  return (
    <group position={[pin.x, 0, pin.z]}>
      <Blob r={0.28} />
      <mesh ref={ring} rotation-x={-Math.PI / 2} position-y={0.035} raycast={noRaycast}>
        <ringGeometry args={[0.86, 1, 40]} />
        <meshBasicMaterial ref={ringMat} color={LIME} transparent depthWrite={false} />
      </mesh>
      <group ref={body} scale={0.34}>
        <Inked geometry={pinGeometry} color={LIME} flat thickness={0.1} />
        <Eye />
      </group>
      {near && latest && (
        <Label center position={[0, 1.6, 0]} zIndexRange={[9, 5]} pointerEvents="none">
          <div className="pin-card tag">New request · Now · 1 seat</div>
        </Label>
      )}
    </group>
  )
}

/** The end of the road. Clicking it signs you up. */
function FinalPin() {
  const router = useRouter()
  const ref = useRef<THREE.Group>(null)
  const [hover, setHover] = useState(false)
  useFrame(({ clock }, dt) => {
    ref.current!.position.y = ride.reduced ? 0 : Math.abs(Math.sin(clock.elapsedTime * 1.3)) * 0.22
    ref.current!.scale.setScalar(ease(ref.current!.scale.x, hover ? 2.1 : 1.95, dt, 8))
  })
  const over = (on: boolean) => () => {
    setHover(on)
    ride.hover = on ? 'sign up' : null
  }
  return (
    <group position={[0, 0, ROAD_END_Z + 1.6]}>
      <Blob r={1} />
      <group
        ref={ref} scale={1.95}
        onClick={(e) => { e.stopPropagation(); router.push('/signup') }}
        onPointerOver={over(true)} onPointerOut={over(false)}
      >
        <Inked geometry={pinGeometry} color={LIME} flat thickness={0.035} />
        <Eye />
      </group>
    </group>
  )
}

export function Pins() {
  const pins = useUI((s) => s.pins)
  return (
    <>
      {pins.map((p, i) => <DroppedPin key={p.id} pin={p} fading={pins.length === MAX_PINS && i === 0} latest={i === pins.length - 1} />)}
      <FinalPin />
    </>
  )
}
