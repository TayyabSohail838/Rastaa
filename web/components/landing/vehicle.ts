import { useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import type * as THREE from 'three'
import { ride, smooth } from '@/lib/ride'

/** 0 to 1 while a vehicle rises into view. Shared, so switching vehicles doesn't replay the whole intro. */
export type Intro = React.RefObject<number>

/**
 * Keeps a vehicle under the camera and its headlight patch flat on the road.
 * `steer` returns the angle the front is turned, which the light follows.
 */
export function useVehicle(intro: Intro, steer: (dt: number, pointer: number) => number) {
  const root = useRef<THREE.Group>(null)
  const beam = useRef<THREE.Group>(null)
  const camera = useThree((s) => s.camera)
  useFrame((_, raw) => {
    const dt = Math.min(raw, 0.05)
    if (!root.current) return
    intro.current = Math.min(1, intro.current + dt / (ride.reduced ? 0.01 : 1.8))
    const up = 1 - Math.pow(1 - Math.max(0, (intro.current - 0.55) / 0.45), 3)
    root.current.position.set(camera.position.x, camera.position.y - 1.6 * Math.max(1 - up, smooth(0.94, 0.985, ride.progress)), camera.position.z)
    root.current.rotation.set(0, camera.rotation.y, camera.rotation.z)
    const turn = steer(dt, ride.pointer.active && !ride.reduced ? ride.pointer.nx : 0)
    if (beam.current) {
      const fade = up * (1 - smooth(0.94, 0.985, ride.progress))
      beam.current.visible = fade > 0.01
      beam.current.position.set(camera.position.x, 0.05, camera.position.z)
      beam.current.rotation.y = camera.rotation.y + turn * 0.8
      beam.current.scale.set(fade, 1, fade)
    }
  })
  return { root, beam }
}
