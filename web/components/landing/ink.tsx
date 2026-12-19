'use client'
import { useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

export const INK = '#0a0a0a'
export const PAPER = '#f4f4f2'
export const LIME = '#b8e600'
export const GREY = '#9a9a9a'

const noRaycast = () => null

/** Geometry with one averaged normal per corner, so the outline shell has no gaps. */
const shells = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>()
function shell(geometry: THREE.BufferGeometry) {
  const made = shells.get(geometry)
  if (made) return made
  const g = geometry.clone()
  g.deleteAttribute('normal')
  g.deleteAttribute('uv')
  g.deleteAttribute('color')
  const merged = mergeVertices(g, 1e-4)
  merged.computeVertexNormals()
  shells.set(geometry, merged)
  return merged
}

/** Back-face shell pushed out along its normals: a black outline that still respects fog. */
export function inkMaterial(color: string, thickness: number) {
  const m = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide })
  m.userData.thickness = { value: thickness } // change `.value` to animate the outline
  // Thickness is a uniform so all outlines share one shader. One shader per thickness made loading slow.
  m.onBeforeCompile = (s) => {
    s.uniforms.inkThickness = m.userData.thickness
    s.vertexShader = `uniform float inkThickness;\n${s.vertexShader}`.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\n transformed += normalize(normal) * inkThickness;',
    )
  }
  m.customProgramCacheKey = () => 'ink'
  return m
}

type InkedProps = {
  geometry: THREE.BufferGeometry
  color?: string
  ink?: string
  thickness?: number
  /** An outline material the caller animates. Replaces `ink` and `thickness`. */
  outline?: THREE.Material
  /** Lime things stay flat lime; white things get soft flat shading. */
  flat?: boolean
  painted?: boolean
} & Omit<React.ComponentProps<'group'>, 'color'>

export function Inked({ geometry, color = '#ffffff', ink = INK, thickness = 0.04, outline, flat, painted, children, ...rest }: InkedProps) {
  const hull = useMemo(() => shell(geometry), [geometry])
  const mat = useMemo(() => inkMaterial(ink, thickness), [ink, thickness])
  return (
    <group {...rest}>
      <mesh geometry={geometry}>
        {flat ? <meshBasicMaterial color={color} /> : <meshLambertMaterial color={color} vertexColors={painted} flatShading />}
      </mesh>
      <mesh geometry={hull} material={outline ?? mat} raycast={noRaycast} />
      {children}
    </group>
  )
}

export type Item = { p: [number, number, number]; s?: [number, number, number]; r?: number }

export function InkedInstances({ geometry, items, color = '#ffffff', ink = INK, thickness = 0.04, painted }: {
  geometry: THREE.BufferGeometry
  items: Item[]
  color?: string
  ink?: string
  thickness?: number
  /** Use the colours stored in the geometry (see `paint` in streetKit). */
  painted?: boolean
}) {
  const a = useRef<THREE.InstancedMesh>(null)
  const b = useRef<THREE.InstancedMesh>(null)
  const hull = useMemo(() => shell(geometry), [geometry])
  const mat = useMemo(() => inkMaterial(ink, thickness), [ink, thickness])
  useLayoutEffect(() => {
    const o = new THREE.Object3D()
    for (const m of [a.current!, b.current!]) {
      items.forEach((it, i) => {
        o.position.set(...it.p)
        o.scale.set(...(it.s ?? [1, 1, 1]))
        o.rotation.set(0, it.r ?? 0, 0)
        o.updateMatrix()
        m.setMatrixAt(i, o.matrix)
      })
      m.instanceMatrix.needsUpdate = true
      m.computeBoundingSphere()
    }
  }, [items])
  return (
    <>
      <instancedMesh ref={a} args={[geometry, undefined, items.length]} raycast={noRaycast}>
        <meshLambertMaterial color={color} vertexColors={painted} flatShading />
      </instancedMesh>
      <instancedMesh ref={b} args={[hull, mat, items.length]} raycast={noRaycast} />
    </>
  )
}

/** The location arrow, shared by every rider. Tip points up. */
export const arrowGeometry = (() => {
  const s = new THREE.Shape()
  s.moveTo(0, 0.62)
  s.lineTo(0.47, -0.52)
  s.lineTo(0, -0.27)
  s.lineTo(-0.47, -0.52)
  s.closePath()
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.12, bevelEnabled: false })
  g.translate(0, 0, -0.06)
  return g
})()

export const pinGeometry = (() => {
  const pts = [new THREE.Vector2(0.001, 0)]
  for (let i = 0; i <= 18; i++) {
    const a = -0.5 + (i / 18) * (Math.PI / 2 + 0.5)
    pts.push(new THREE.Vector2(Math.max(0.001, Math.cos(a)), 2.1 + Math.sin(a)))
  }
  return new THREE.LatheGeometry(pts, 28)
})()

/** Fake contact shadow. */
export function Blob({ r = 0.5 }: { r?: number }) {
  return (
    <mesh rotation-x={-Math.PI / 2} position-y={0.03} raycast={noRaycast}>
      <circleGeometry args={[r, 20]} />
      <meshBasicMaterial color={INK} transparent opacity={0.1} depthWrite={false} />
    </mesh>
  )
}
