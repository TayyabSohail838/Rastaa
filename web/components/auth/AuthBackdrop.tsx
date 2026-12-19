'use client'
import { useEffect, useState } from 'react'
import dynamic from 'next/dynamic'
import { ride } from '@/lib/ride'
import { hasWebGL } from '@/lib/webgl'

const load = () => import('./AuthScene')
if (typeof window !== 'undefined') void load().catch(() => {}) // start the download early; dynamic() reports any failure
const AuthScene = dynamic(load, { ssr: false })

/** Decoration only. Without WebGL the sign simply stands on a plain road-grey ground. */
export function AuthBackdrop() {
  const [scene, setScene] = useState(false)
  useEffect(() => {
    ride.touch = matchMedia('(hover: none), (pointer: coarse)').matches
    ride.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    setScene(hasWebGL())
    const move = (e: PointerEvent) => {
      ride.pointer.nx = (e.clientX / innerWidth) * 2 - 1
      ride.pointer.ny = 1 - (e.clientY / innerHeight) * 2
      ride.pointer.active = e.pointerType !== 'touch'
    }
    addEventListener('pointermove', move)
    return () => {
      ride.pointer.active = false
      removeEventListener('pointermove', move)
    }
  }, [])
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 bg-linear-to-b from-white from-55% to-paper to-55%">
      {scene && <div className="absolute inset-0 bg-white"><AuthScene lite={ride.touch} /></div>}
      {/* On small screens the sign covers the road, so keep stray road paint from showing under it. */}
      <div className="absolute inset-x-0 bottom-0 top-1/2 bg-paper lg:hidden" />
    </div>
  )
}
