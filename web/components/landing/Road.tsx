'use client'
import { useLayoutEffect, useRef } from 'react'
import { useFrame, type ThreeEvent } from '@react-three/fiber'
import * as THREE from 'three'
import { ride, useUI } from '@/lib/ride'
import { JUNCTION_Z, ROAD_END_Z, ROAD_WIDTH } from '@/lib/scenes'
import { DAY, NIGHT } from './night'
import { useTheme } from './theme'

const START_Z = 12
const GAP = 3.2
// The centre line stops before the end, where the call to action sits on the road.
const COUNT = Math.floor((START_Z - ROAD_END_Z - 18) / GAP)
const BRANCH = (50 * Math.PI) / 180
const HALF = ROAD_WIDTH / 2
const noRaycast = () => null

function Strip({ x, from, to }: { x: number; from: number; to: number }) {
  const { line } = useTheme((s) => (s.night ? NIGHT : DAY))
  return (
    <mesh rotation-x={-Math.PI / 2} position={[x, 0.012, (from + to) / 2]} raycast={noRaycast}>
      <planeGeometry args={[0.07, from - to]} />
      <meshBasicMaterial color={line} />
    </mesh>
  )
}

export function Road() {
  const c = useTheme((s) => (s.night ? NIGHT : DAY))
  const dashes = useRef<THREE.InstancedMesh>(null)
  const stretch = useRef(1)

  const layout = (k: number) => {
    const o = new THREE.Object3D()
    for (let i = 0; i < COUNT; i++) {
      o.position.set(0, 0.014, START_Z - i * GAP)
      o.rotation.x = -Math.PI / 2
      o.scale.set(1, k, 1)
      o.updateMatrix()
      dashes.current!.setMatrixAt(i, o.matrix)
    }
    dashes.current!.instanceMatrix.needsUpdate = true
  }
  useLayoutEffect(() => {
    layout(1)
    dashes.current!.computeBoundingSphere()
  }, [])
  useFrame(() => {
    const k = 1 + (ride.reduced ? 0 : ride.speed * 0.9)
    if (Math.abs(k - stretch.current) > 0.01) layout((stretch.current = k))
  })

  const drop = (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 8) return // a drag, not a click
    useUI.getState().dropPin(e.point.x, e.point.z)
  }
  const hover = (on: boolean) => () => {
    if (on) ride.hover ??= 'drop pin'
    else if (ride.hover === 'drop pin') ride.hover = null
  }
  const mouth = JUNCTION_Z - HALF / Math.tan(BRANCH)
  const gap = HALF / Math.sin(BRANCH)

  return (
    <group>
      <mesh
        rotation-x={-Math.PI / 2} position={[0, 0, (START_Z + ROAD_END_Z) / 2]}
        onClick={drop} onPointerOver={hover(true)} onPointerOut={hover(false)}
      >
        <planeGeometry args={[ROAD_WIDTH, START_Z - ROAD_END_Z]} />
        <meshBasicMaterial color={c.road} />
      </mesh>
      {[-HALF, HALF].map((x) => (
        <group key={x}>
          <Strip x={x} from={START_Z} to={mouth + gap} />
          <Strip x={x} from={mouth - gap} to={ROAD_END_Z} />
        </group>
      ))}
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.012, ROAD_END_Z]} raycast={noRaycast}>
        <planeGeometry args={[ROAD_WIDTH + 0.07, 0.07]} />
        <meshBasicMaterial color={c.line} />
      </mesh>
      <instancedMesh ref={dashes} args={[undefined, undefined, COUNT]} raycast={noRaycast}>
        <planeGeometry args={[0.12, 1.5]} />
        <meshBasicMaterial color={c.dash} />
      </instancedMesh>

      {/* The junction: two branches that leave from under the main road. */}
      {[-1, 1].map((s) => (
        <group key={s} position={[0, -0.03, JUNCTION_Z]} rotation-y={-s * BRANCH}>
          <mesh rotation-x={-Math.PI / 2} position={[0, 0, -35]} raycast={noRaycast}>
            <planeGeometry args={[ROAD_WIDTH, 70]} />
            <meshBasicMaterial color={c.road} />
          </mesh>
          {[-HALF, HALF].map((x) => <Strip key={x} x={x} from={0} to={-70} />)}
          {Array.from({ length: 14 }, (_, i) => (
            <mesh key={i} rotation-x={-Math.PI / 2} position={[0, 0.014, -6.5 - i * GAP]} raycast={noRaycast}>
              <planeGeometry args={[0.12, 1.5]} />
              <meshBasicMaterial color={c.dash} />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  )
}
