'use client'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { clamp, ease, ride, useUI } from '@/lib/ride'
import { BASE_GOING_YOUR_WAY, FEATURES, SIGN_AHEAD, roadZ, type Scene } from '@/lib/scenes'
import { FeatureArt, TabIcon } from './FeatureArt'
import { INK, Inked, inkMaterial, LIME, PAPER } from './ink'
import { Label } from './Label'

const W = 4.4
const H = 2.5
const MAX_TILT = (8 * Math.PI) / 180
const SHOW_WITHIN = 46
/** HTML ignores the scene's fog, so fade it by the same amount as the board it sits on. */
export const signFade = (d: number) => clamp((62 - d) / 46, 0, 1) * clamp((d - 1.2) / 0.8, 0, 1)
const TAB_X = -W / 2 + 1.25
const THIN = 0.045
const THICK = 0.075
const inkColor = new THREE.Color(INK)
const limeColor = new THREE.Color(LIME)
const board = new THREE.BoxGeometry(W, H, 0.12)
const tab = new THREE.BoxGeometry(2.15, 0.5, 0.12)
const post = new THREE.BoxGeometry(0.12, 1.6, 0.12)
const TAB_LABEL = { need: 'rider', going: 'driver', again: 'crew' }

function Counter() {
  const n = useUI((s) => s.collected.length)
  return (
    <p className="tag mt-6 flex items-center !text-[32px]">
      <span className="mr-4 inline-block size-5 rounded-full bg-lime outline-4 outline-ink" />
      {BASE_GOING_YOUR_WAY + n} going your way
    </p>
  )
}

export function Sign({ scene }: { scene: Scene }) {
  const sign = scene.sign!
  const feature = sign.feature
  const { camera, size } = useThree()
  const narrow = size.width / size.height < 0.8
  const side = sign.side === 'left' ? -1 : 1
  const x = side * (narrow ? 1.75 : 5)
  const z = roadZ(scene.at, SIGN_AHEAD)

  const root = useRef<THREE.Group>(null)
  const face = useRef<THREE.Group>(null)
  const html = useRef<HTMLDivElement>(null)
  const tabHtml = useRef<HTMLDivElement>(null)
  const rise = useRef({ v: 0, s: 0.001 })
  const [shown, setShown] = useState(false)
  const [near, setNear] = useState(false)
  const [hover, setHover] = useState(false)
  const v = useMemo(() => new THREE.Vector3(), [])
  const outline = useMemo(() => inkMaterial(INK, THIN), [])
  const glow = useRef(0)

  useFrame((_, raw) => {
    const dt = Math.min(raw, 0.033)
    const d = ride.camZ - z
    const show = d > 1.2 && d < SHOW_WITHIN
    if (show !== shown) setShown(show)
    const isNear = d < 21
    if (isNear !== near) setNear(isNear)
    const g = root.current
    if (!g || !face.current) return
    g.visible = show
    const r = rise.current
    if (!show) {
      r.s = 0.001
      r.v = 0
      return
    }

    // Rise out of the ground with a small overshoot.
    if (ride.reduced) r.s = 1
    else {
      r.v += ((1 - r.s) * 70 - r.v * 9) * dt
      r.s = Math.max(0.001, r.s + r.v * dt)
    }
    g.scale.y = r.s

    // Tilt toward the cursor.
    v.set(x, 2.6, z).project(camera)
    const on = ride.pointer.active ? 1 : 0
    const tx = clamp((ride.pointer.nx - v.x) * 1.2, -1, 1) * MAX_TILT * on
    const ty = clamp((ride.pointer.ny - v.y) * 1.2, -1, 1) * MAX_TILT * on
    face.current.rotation.y = ease(face.current.rotation.y, tx, dt, 7)
    face.current.rotation.x = ease(face.current.rotation.x, -ty, dt, 7)

    // One eased value drives the whole hover, so the lift and the outline move together.
    const k = (glow.current = ease(glow.current, hover ? 1 : 0, dt, 10))
    face.current.position.z = k * 0.35
    outline.color.lerpColors(inkColor, limeColor, k)
    outline.userData.thickness.value = THIN + (THICK - THIN) * k

    const fade = String(signFade(d))
    if (html.current) html.current.style.opacity = fade
    if (tabHtml.current) tabHtml.current.style.opacity = fade
  })

  const enter = () => {
    if (ride.touch) return
    setHover(true)
    if (feature) ride.hover = 'open'
  }
  const leave = () => {
    setHover(false)
    if (ride.hover === 'open') ride.hover = null
  }
  // A sign can ride out of view while still hovered.
  useEffect(() => {
    if (!shown) leave()
  }, [shown])

  const openCard = () => useUI.getState().set({ card: feature! })
  const open = hover || (near && ride.touch)
  // One sentence per line, one span per word.
  const lines = sign.text.split(/(?<=\.) /).map((l) => l.split(' '))
  const count = lines.flat().length

  return (
    <group ref={root} position={[x, 0, z]} rotation-y={-side * (narrow ? 0.08 : 0.2)}>
      <group scale={narrow ? 0.74 : 1} position-y={narrow ? 0.9 : 0}>
        {[-1, 1].map((k) => <Inked key={k} geometry={post} position={[k * 1.5, 0.7, -0.05]} />)}
        <group position={[0, 2.65, 0]}>
          <group ref={face}>
            <Inked geometry={board} color={PAPER} outline={outline} flat />
            {feature && <Inked geometry={tab} color="#ffffff" outline={outline} flat position={[TAB_X, H / 2 + 0.25, -0.02]} />}
            {shown && (
              <Label transform scale={0.25} position={[0, 0, 0.07]} zIndexRange={[30, 10]} pointerEvents="none">
                <div ref={html} className="sign" style={{ opacity: 0 }}>
                  {feature ? (
                    <div className={`folder ${open ? 'open' : ''}`}>
                      <span className="folder-inside">
                        <span className="folder-copy">{FEATURES[feature].copy}</span>
                        <FeatureArt id={feature} className="w-[190px] shrink-0" />
                      </span>
                      <span className="folder-front">
                        <FeatureArt id={feature} className="absolute right-9 top-7 w-[250px]" />
                        <span className="sign-text">{sign.text}</span>
                      </span>
                    </div>
                  ) : (
                    <div className="flex h-full flex-col justify-center px-12">
                      <p className={`sign-text ${count > 7 ? 'long' : ''}`}>
                        {lines.map((words, l) => (
                          <span key={l} className="block">
                            {words.map((w, i) => (
                              <span key={i}>
                                <span className="word" style={{ '--i': lines.slice(0, l).flat().length + i } as React.CSSProperties}>{w}</span>{' '}
                              </span>
                            ))}
                          </span>
                        ))}
                      </p>
                      {scene.id === 'others' && <Counter />}
                    </div>
                  )}
                </div>
              </Label>
            )}
            {shown && feature && (
              <Label transform scale={0.25} position={[TAB_X, H / 2 + 0.28, 0.05]} zIndexRange={[30, 10]} pointerEvents="none">
                <div ref={tabHtml} className="tab-label" style={{ opacity: 0 }}>
                  <TabIcon id={feature} className="size-10" />{TAB_LABEL[feature]}
                </div>
              </Label>
            )}
          </group>
          {/* What the cursor actually touches. It stays still while the board lifts and tilts, so the hover can't flicker. */}
          {shown && (
            <Label transform scale={0.25} position={[0, 0, 0.08]} zIndexRange={[31, 11]}>
              <div className="sign" onPointerEnter={enter} onPointerLeave={leave}>
                {feature && (
                  <>
                    <button type="button" tabIndex={-1} className="absolute inset-0" onClick={openCard} />
                    <button type="button" tabIndex={-1} className="absolute bottom-full left-[28px] h-[80px] w-[344px]" onClick={openCard} />
                  </>
                )}
              </div>
            </Label>
          )}
        </group>
      </group>
    </group>
  )
}
