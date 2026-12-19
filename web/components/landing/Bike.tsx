'use client'
import { useMemo, useRef } from 'react'
import { useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { ease, ride } from '@/lib/ride'
import { Headlight } from './Headlight'
import { Inked, INK, LIME } from './ink'
import { LAMPLIGHT, glowTexture } from './night'
import { useTheme } from './theme'
import { useVehicle, type Intro } from './vehicle'

const MAX_TURN = (10 * Math.PI) / 180
const RUBBER = '#2a2a2a'

/** Handlebar and front wheel, seen from the rider's seat. */
export function Bike({ intro: shared }: { intro?: Intro }) {
  const own = useRef(0)
  const intro = shared ?? own
  const bars = useRef<THREE.Group>(null)
  const wheel = useRef<THREE.Group>(null)
  const night = useTheme((s) => s.night)
  const size = useThree((s) => s.size)
  const narrow = size.width / size.height < 0.8
  const { root, beam } = useVehicle(intro, (dt, pointer) => {
    if (!bars.current || !wheel.current) return 0
    bars.current.rotation.y = ease(bars.current.rotation.y, -pointer * MAX_TURN, dt)
    wheel.current.rotation.x = ride.camZ / 0.55
    return bars.current.rotation.y
  })
  const spot = useMemo(() => glowTexture(), [])

  const geo = useMemo(() => {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-1.2, 0.02, 0.32), new THREE.Vector3(-0.8, 0.1, 0.08), new THREE.Vector3(-0.32, 0, -0.06),
      new THREE.Vector3(0.32, 0, -0.06), new THREE.Vector3(0.8, 0.1, 0.08), new THREE.Vector3(1.2, 0.02, 0.32),
    ])
    return {
      bar: new THREE.TubeGeometry(curve, 48, 0.042, 10),
      grip: new THREE.CylinderGeometry(0.065, 0.065, 0.42, 12),
      ring: new THREE.CylinderGeometry(0.085, 0.085, 0.05, 14),
      dial: new THREE.CylinderGeometry(0.2, 0.2, 0.12, 28),
      fork: new THREE.CylinderGeometry(0.035, 0.035, 1.15, 8),
      tyre: new THREE.TorusGeometry(0.52, 0.075, 10, 36),
      spoke: new THREE.BoxGeometry(0.02, 0.98, 0.02),
      lever: new THREE.BoxGeometry(0.34, 0.025, 0.03),
    }
  }, [])

  return (
    <>
    {night && <Headlight ref={beam} lamps={[0]} />}
    <group ref={root}>
      <group ref={bars} position={[0, 0, -2.35]}>
        <group position={[0, narrow ? -1.22 : -0.93, 0]} scale={narrow ? 0.56 : 1}>
          <Inked geometry={geo.bar} thickness={0.014} />
          {[-1, 1].map((k) => (
            <group key={k}>
              <group position={[k * 1.06, 0.05, 0.23]} rotation={[0, -k * 0.6, Math.PI / 2 + k * 0.13]}>
                <Inked geometry={geo.grip} color={RUBBER} thickness={0.01} />
                <Inked geometry={geo.ring} color={LIME} flat thickness={0.012} position={[0, k * 0.22, 0]} />
              </group>
              <Inked geometry={geo.lever} thickness={0.01} position={[k * 0.82, 0.1, -0.09]} rotation={[0, -k * 0.35, 0]} />
            </group>
          ))}
          {night && (
            // The headlamp sits behind the dial, so its glow spills around it.
            <sprite position={[0, 0.06, -0.25]} scale={[1.5, 0.9, 1]} raycast={() => null}>
              <spriteMaterial map={spot} color={LAMPLIGHT} transparent opacity={0.8} depthWrite={false} blending={THREE.AdditiveBlending} fog={false} />
            </sprite>
          )}
          <group position={[0, 0.1, 0]} rotation-x={0.95}>
            <Inked geometry={geo.dial} thickness={0.014} />
            <mesh rotation-x={-Math.PI / 2} position-y={0.066}>
              <circleGeometry args={[0.155, 28]} />
              <meshBasicMaterial color={INK} />
            </mesh>
            <mesh rotation-x={-Math.PI / 2} position-y={0.072}>
              <ringGeometry args={[0.1, 0.125, 28, 1, -0.5, 4.1]} />
              <meshBasicMaterial color={LIME} />
            </mesh>
          </group>
        </group>
        <group position={[0, narrow ? -1.32 : -1.1, -0.55]} scale={narrow ? 0.6 : 1}>
          {[-1, 1].map((k) => (
            <Inked key={k} geometry={geo.fork} thickness={0.012} position={[k * 0.14, -0.12, 0.2]} rotation-x={0.35} />
          ))}
          <group ref={wheel}>
            <Inked geometry={geo.tyre} color={RUBBER} thickness={0.012} rotation-y={Math.PI / 2} />
            {[0, 1, 2, 3].map((i) => (
              <mesh key={i} geometry={geo.spoke} rotation-x={(i * Math.PI) / 4}>
                <meshBasicMaterial color={INK} />
              </mesh>
            ))}
          </group>
        </group>
      </group>
    </group>
    </>
  )
}
