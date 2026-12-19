'use client'
import { useMemo, useRef } from 'react'
import { useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { ease, ride } from '@/lib/ride'
import { Headlight } from './Headlight'
import { arrowGeometry, Inked, INK, LIME, PAPER } from './ink'
import { useTheme } from './theme'
import { useVehicle, type Intro } from './vehicle'

const MAX_TURN = (38 * Math.PI) / 180
const TRIM = '#2a2a2a'

/** A panel drawn in the x/y plane, `depth` thick. */
const panel = (draw: (s: THREE.Shape) => void, depth: number) => {
  const s = new THREE.Shape()
  draw(s)
  return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false })
}

/** Dashboard, steering wheel and bonnet, seen from the driver's seat. */
export function Car({ intro }: { intro: Intro }) {
  const wheel = useRef<THREE.Group>(null)
  const size = useThree((s) => s.size)
  const narrow = size.width / size.height < 0.8
  const night = useTheme((s) => s.night)
  const { root, beam } = useVehicle(intro, (dt, pointer) => {
    if (!wheel.current) return 0
    wheel.current.rotation.z = ease(wheel.current.rotation.z, -pointer * MAX_TURN, dt)
    return wheel.current.rotation.z * 0.25
  })

  const geo = useMemo(() => {
    // The bonnet lies flat: drawn as a plan, narrowing away from the driver, then laid down.
    const bonnet = panel((s) => {
      s.moveTo(-1.9, 0)
      s.lineTo(1.9, 0)
      s.quadraticCurveTo(1.6, 1.2, 1.15, 1.7)
      s.quadraticCurveTo(0, 1.9, -1.15, 1.7)
      s.quadraticCurveTo(-1.6, 1.2, -1.9, 0)
    }, 0.05).rotateX(-Math.PI / 2)
    return {
      bonnet,
      dash: panel((s) => {
        s.moveTo(-4, -1.2)
        s.lineTo(-4, -0.06)
        s.quadraticCurveTo(0, 0.16, 4, -0.06)
        s.lineTo(4, -1.2)
      }, 0.12),
      hump: panel((s) => {
        s.moveTo(-0.5, 0)
        s.quadraticCurveTo(-0.42, 0.24, 0, 0.24)
        s.quadraticCurveTo(0.42, 0.24, 0.5, 0)
      }, 0.1),
      rim: new THREE.TorusGeometry(0.52, 0.06, 10, 40),
      spoke: new THREE.BoxGeometry(0.5, 0.075, 0.05),
      hub: new THREE.CylinderGeometry(0.15, 0.15, 0.09, 24),
      crease: new THREE.BoxGeometry(0.025, 0.02, 1.5),
      vent: new THREE.BoxGeometry(0.34, 0.025, 0.03),
      screen: new THREE.BoxGeometry(0.66, 0.24, 0.04),
      mirror: new THREE.SphereGeometry(0.2, 16, 10).scale(1, 0.66, 0.45),
      stalk: new THREE.BoxGeometry(0.2, 0.05, 0.05),
    }
  }, [])

  // Traffic keeps left here, so the driver sits on the right.
  const seat = narrow ? 0.22 : 0.85
  const scale = narrow ? 0.6 : 1
  const edge = 2.35 * Math.tan((55 * Math.PI) / 360) * (size.width / size.height)

  return (
    <>
      {night && <Headlight ref={beam} lamps={[-0.9, 0.9]} />}
      <group ref={root}>
        <group position={[0, narrow ? -1.2 : -1.02, -2.55]}>
          <Inked geometry={geo.bonnet} color={PAPER} thickness={0.014} />
          {[-0.62, 0.62].map((x) => <Inked key={x} geometry={geo.crease} color={LIME} flat thickness={0.006} position={[x, 0.07, -0.85]} />)}
        </group>
        <group position={[0, narrow ? -1.22 : -0.93, -2.35]}>
          <Inked geometry={geo.dash} thickness={0.014} />
          <Inked geometry={geo.hump} color={TRIM} thickness={0.012} position={[seat, 0.02, 0]} scale={scale} />
          <group position={[seat, narrow ? 0.07 : 0.1, 0.11]} scale={scale}>
            <mesh>
              <ringGeometry args={[0.07, 0.1, 28, 1, -0.5, 4.1]} />
              <meshBasicMaterial color={LIME} />
            </mesh>
          </group>
          {/* A little screen showing the route, between two air vents. */}
          <group position={[narrow ? -0.32 : -0.1, -0.1, 0.14]} scale={scale}>
            <Inked geometry={geo.screen} color={TRIM} thickness={0.01} />
            <Inked geometry={arrowGeometry} color={LIME} flat thickness={0.02} position={[0, 0, 0.05]} scale={0.13} rotation-z={-0.6} />
            {[-0.62, 0.62].flatMap((x) => [-0.05, 0.03].map((y) => <Inked key={`${x}${y}`} geometry={geo.vent} color={TRIM} thickness={0.006} position={[x, y, 0]} />))}
          </group>
          <group position={[seat, narrow ? -0.14 : -0.2, 0.3]} scale={scale * 0.85} rotation-x={-0.25}>
            <group ref={wheel}>
              <Inked geometry={geo.rim} color={TRIM} thickness={0.012} />
              {[0, Math.PI, -Math.PI / 2].map((a) => (
                <Inked key={a} geometry={geo.spoke} thickness={0.01} rotation-z={a} position={[Math.cos(a) * 0.26, Math.sin(a) * 0.26, 0]} />
              ))}
              <Inked geometry={geo.hub} thickness={0.012} rotation-x={Math.PI / 2} />
              <mesh position-z={0.05}>
                <circleGeometry args={[0.07, 24]} />
                <meshBasicMaterial color={INK} />
              </mesh>
              <mesh position={[0, 0.52, 0.065]}>
                <planeGeometry args={[0.09, 0.09]} />
                <meshBasicMaterial color={LIME} />
              </mesh>
            </group>
          </group>
        </group>
        {!narrow && [-1, 1].map((k) => (
          <group key={k} position={[k * (edge - 0.34), -0.66, -2.35]}>
            <Inked geometry={geo.mirror} thickness={0.012} />
            <mesh position-z={0.095} scale={[1, 0.66, 1]}>
              <circleGeometry args={[0.15, 24]} />
              <meshBasicMaterial color={TRIM} />
            </mesh>
            <Inked geometry={geo.stalk} color={TRIM} thickness={0.008} position={[k * 0.24, -0.08, 0]} />
          </group>
        ))}
      </group>
    </>
  )
}
