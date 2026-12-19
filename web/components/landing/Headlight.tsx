'use client'
import { useMemo } from 'react'
import * as THREE from 'three'
import { beamTexture } from './night'

/** The patches of light on the road, one per headlamp at the given sideways offsets. */
export function Headlight({ ref, lamps }: { ref: React.Ref<THREE.Group>; lamps: number[] }) {
  const map = useMemo(() => beamTexture(), [])
  return (
    <group ref={ref}>
      {lamps.map((x) => (
        <mesh key={x} rotation-x={-Math.PI / 2} position={[x, 0, -12]} raycast={() => null}>
          <planeGeometry args={[lamps.length > 1 ? 4.6 : 7, 20]} />
          <meshBasicMaterial map={map} color="#ffe9b0" transparent opacity={lamps.length > 1 ? 0.45 : 0.6} depthWrite={false} blending={THREE.AdditiveBlending} fog={false} />
        </mesh>
      ))}
    </group>
  )
}
