'use client'
import { createRef, useLayoutEffect, useRef, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'

/** Fixed DOM layer that holds all 3D labels, above the canvas. */
export const labelLayer = createRef<HTMLDivElement>()

/** World units per CSS pixel before the group's own scale. */
const PX = 1 / 40
const pos = new THREE.Vector3()
const cam = new THREE.Vector3()
const dir = new THREE.Vector3()

const n = (v: number) => (Math.abs(v) < 1e-10 ? 0 : v)
/** CSS y points down, so some matrix cells flip sign. */
const cameraCSS = (m: THREE.Matrix4) => `matrix3d(${m.elements.map((v, i) => n(i % 4 === 1 ? -v : v)).join()})`
const objectCSS = (m: THREE.Matrix4) =>
  `translate(-50%,-50%) matrix3d(${m.elements.map((v, i) => n(i < 12 ? v * PX * (i >> 2 === 1 ? -1 : 1) : v)).join()})`

type Props = {
  children: ReactNode
  position?: [number, number, number]
  scale?: number
  /** Lies flat in the 3D scene, like paint on a board. Otherwise it always faces the screen. */
  transform?: boolean
  /** Centre a screen-facing label on its point. */
  center?: boolean
  zIndexRange: [number, number]
  pointerEvents?: 'auto' | 'none'
}

/**
 * Real HTML at a point in the 3D scene.
 * Used instead of drei's <Html>, which unmounts its React root while React is still rendering
 * ("Attempted to synchronously unmount a root"). Here the DOM goes at once and the root a moment later.
 */
export function Label({ children, position, scale, transform = false, center = false, zIndexRange, pointerEvents = 'auto' }: Props) {
  const { camera, size } = useThree()
  const group = useRef<THREE.Group>(null)
  const dom = useRef<{ root: Root; el: HTMLDivElement; outer: HTMLDivElement; inner: HTMLDivElement } | null>(null)
  const closing = useRef<ReturnType<typeof setTimeout>>(undefined)

  useLayoutEffect(() => {
    const close = () => {
      const d = dom.current!
      d.el.remove()
      closing.current = setTimeout(() => {
        dom.current = null
        d.root.unmount()
      })
    }
    // React dev mode mounts twice. Keep the same root then: closing a first root after a second one
    // has rendered would clear the refs inside `children`, and the text would stay invisible.
    if (dom.current) {
      clearTimeout(closing.current)
      labelLayer.current?.append(dom.current.el)
      return close
    }
    const el = document.createElement('div')
    const outer = document.createElement('div')
    const inner = document.createElement('div')
    el.style.cssText = 'position:absolute;top:0;left:0;display:none;pointer-events:none;'
    outer.style.cssText = 'position:absolute;top:0;left:0;transform-style:preserve-3d;pointer-events:none;'
    outer.append(inner)
    el.append(outer)
    labelLayer.current?.append(el)
    const root = createRoot(inner)
    dom.current = { root, el, outer, inner }
    return close
  }, [])

  useLayoutEffect(() => {
    const d = dom.current
    if (!d) return
    d.inner.style.position = 'absolute'
    d.inner.style.pointerEvents = pointerEvents
    // A `transform` label gets its matrix every frame. Touching it here would make it jump for one frame.
    if (!transform) d.inner.style.transform = center ? 'translate(-50%,-50%)' : ''
    d.root.render(children)
  })

  useFrame(() => {
    const d = dom.current
    const g = group.current
    if (!d || !g) return
    const c = camera as THREE.PerspectiveCamera
    g.updateWorldMatrix(true, false)
    pos.setFromMatrixPosition(g.matrixWorld)
    cam.setFromMatrixPosition(c.matrixWorld)
    const dist = pos.distanceTo(cam)
    const ahead = pos.clone().sub(cam).dot(c.getWorldDirection(dir)) > 0
    d.el.style.display = ahead ? 'block' : 'none'
    if (!ahead) return

    const [near, far] = zIndexRange
    d.el.style.zIndex = String(Math.round(near + ((far - near) * (dist - c.near)) / (c.far - c.near)))
    const w = size.width / 2
    const h = size.height / 2
    if (transform) {
      const fov = c.projectionMatrix.elements[5] * h
      Object.assign(d.el.style, { width: `${size.width}px`, height: `${size.height}px`, overflow: 'hidden', perspective: `${fov}px` })
      Object.assign(d.outer.style, { width: `${size.width}px`, height: `${size.height}px` })
      d.outer.style.transform = `translateZ(${fov}px)${cameraCSS(c.matrixWorldInverse)}translate(${w}px,${h}px)`
      d.inner.style.transform = objectCSS(g.matrixWorld)
    } else {
      pos.project(c)
      d.el.style.transform = `translate3d(${pos.x * w + w}px,${h - pos.y * h}px,0)`
    }
  })

  return <group ref={group} position={position} scale={scale} />
}
