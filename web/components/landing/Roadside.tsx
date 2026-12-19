'use client'
import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { ride, smooth } from '@/lib/ride'
import { ROAD_END_Z, SCENES, SIGN_AHEAD, roadZ } from '@/lib/scenes'
import { onBranch, rng } from './streetKit'
import { InkedInstances, PAPER, type Item } from './ink'
import { DAY, LAMPLIGHT, NIGHT, glowTexture, shaftTexture } from './night'
import { useTheme } from './theme'

const part = (g: THREE.BufferGeometry, x: number, y: number) => g.translate(x, y, 0)

const noRaycast = () => null

/** Bulb, halo, shaft of light and the pool it throws on the ground, for every lamp post. */
function LampLight({ lamps }: { lamps: Item[] }) {
  const parts = useMemo(() => {
    // The arm reaches 1.3 toward the road.
    const heads = lamps.map(({ p }) => new THREE.Vector3(p[0] - Math.sign(p[0]) * 1.3, 4.82, p[2]))
    const spot = glowTexture()
    const light = { color: LAMPLIGHT, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }
    const at = (geometry: THREE.BufferGeometry, material: THREE.Material, y: (head: THREE.Vector3) => number) => {
      const mesh = new THREE.InstancedMesh(geometry, material, heads.length)
      const m = new THREE.Matrix4()
      heads.forEach((h, i) => mesh.setMatrixAt(i, m.makeTranslation(h.x, y(h), h.z)))
      mesh.raycast = noRaycast
      mesh.computeBoundingSphere()
      return mesh
    }
    const bulbs = at(new THREE.BoxGeometry(0.46, 0.06, 0.18), new THREE.MeshBasicMaterial({ color: '#fff3d0' }), (h) => h.y)
    const pools = at(new THREE.PlaneGeometry(7, 7).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ ...light, map: spot, opacity: 0.55 }), () => 0.04)
    const shafts = at(
      new THREE.CylinderGeometry(0.15, 1.7, 4.8, 20, 1, true),
      new THREE.MeshBasicMaterial({ ...light, map: shaftTexture(), opacity: 0.16, side: THREE.DoubleSide }),
      () => 2.4,
    )
    const halos = new THREE.Points(
      new THREE.BufferGeometry().setFromPoints(heads),
      new THREE.PointsMaterial({ ...light, map: spot, size: 2.4, opacity: 0.85 }),
    )
    halos.raycast = noRaycast
    return [bulbs, pools, shafts, halos]
  }, [lamps])
  return <>{parts.map((o) => <primitive key={o.uuid} object={o} />)}</>
}

export function Roadside({ lite }: { lite: boolean }) {
  const night = useTheme((s) => s.night)
  const geo = useMemo(() => ({
    cone: mergeGeometries([
      part(new THREE.CylinderGeometry(0.1, 0.12, 0.9, 6), 0, 0.45),
      part(new THREE.ConeGeometry(0.95, 2.5, 7), 0, 2.1),
    ]),
    ball: mergeGeometries([
      part(new THREE.CylinderGeometry(0.1, 0.12, 1.4, 6), 0, 0.7),
      part(new THREE.SphereGeometry(0.95, 8, 6), 0, 2.2),
    ]),
    lamp: mergeGeometries([
      part(new THREE.BoxGeometry(0.1, 5, 0.1), 0, 2.5),
      part(new THREE.BoxGeometry(1.3, 0.08, 0.08), 0.62, 4.96),
      part(new THREE.BoxGeometry(0.55, 0.12, 0.22), 1.3, 4.9),
    ]),
    box: part(new THREE.BoxGeometry(1, 1, 1), 0, 0.5),
  }), [])

  const items = useMemo(() => {
    const r = rng(41)
    const cones: Item[] = []
    const balls: Item[] = []
    const lamps: Item[] = []
    const blocks: Item[] = []
    const signs = SCENES.flatMap((s) => (s.sign ? [{ side: s.sign.side === 'left' ? -1 : 1, z: roadZ(s.at, SIGN_AHEAD) }] : []))

    for (let z = -24; z > ROAD_END_Z - 10; z -= lite ? 17 : 9) {
      for (const side of [-1, 1]) {
        // Behind the street front, which Street.tsx fills.
        const s = 1.1 + r() * 0.8
        const it: Item = { p: [side * (16 + r() * 6), 0, z - r() * 6], s: [s, s, s], r: r() * 6 }
        if (onBranch(it.p[0], it.p[2], 1.5)) continue
        if (r() < 0.8) (r() < 0.55 ? cones : balls).push(it)
      }
    }
    // Lamps stand closer together at night.
    for (let i = 0, z = night ? -14 : -36; z > ROAD_END_Z; z -= night ? 11 : 22, i++) {
      const side = i % 2 ? 1 : -1
      if (onBranch(side * 3.7, z, 1) || signs.some((s) => s.side === side && z > s.z - 9 && z < s.z + 24)) continue
      lamps.push({ p: [side * 3.7, 0, z], r: side > 0 ? Math.PI : 0 })
    }
    for (let z = -20; z > ROAD_END_Z - 60; z -= lite ? 16 : 8) {
      for (const side of [-1, 1]) {
        const it: Item = { p: [side * (27 + r() * 16), 0, z - r() * 5], s: [4 + r() * 5, 4 + r() * 9, 4 + r() * 4] }
        if (!onBranch(it.p[0], it.p[2], 5)) blocks.push(it)
      }
    }
    return { cones, balls, lamps, blocks }
  }, [lite, night])

  // The skyline grows as the wordmark leaves the sky, so it never blocks it.
  const skyline = useRef<THREE.Group>(null)
  useFrame(() => {
    const k = smooth(0.012, 0.06, ride.progress)
    skyline.current!.visible = k > 0
    skyline.current!.scale.y = Math.max(0.001, k)
  })

  return (
    <>
      <InkedInstances geometry={geo.cone} items={items.cones} />
      <InkedInstances geometry={geo.ball} items={items.balls} />
      <InkedInstances key={items.lamps.length} geometry={geo.lamp} items={items.lamps} thickness={0.025} />
      {night && <LampLight lamps={items.lamps} />}
      <group ref={skyline}>
        <InkedInstances geometry={geo.box} items={items.blocks} color={PAPER} ink={(night ? NIGHT : DAY).haze} thickness={0.012} />
      </group>
    </>
  )
}
