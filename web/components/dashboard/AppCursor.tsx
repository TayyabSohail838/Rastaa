'use client'
import { useEffect, useRef } from 'react'
import { Arrow } from './Icons'

/** The landing page's lime arrow, calmer: no trails, no pull. Hidden on touch, over text fields and over the map,
 * where a drawn cursor trails behind the mouse and makes dragging feel slow. */
export function AppCursor() {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!matchMedia('(hover: hover) and (pointer: fine)').matches) return
    const root = document.documentElement
    const el = ref.current!
    let [x, y, angle, goal] = [0, 0, -30, -30]
    let raf = 0
    const draw = () => {
      angle += ((((goal - angle) % 360) + 540) % 360 - 180) * 0.16
      el.style.transform = `translate3d(${x}px, ${y}px, 0)`
      ;(el.firstElementChild as HTMLElement).style.transform = `rotate(${angle}deg)`
      raf = Math.abs(((goal - angle + 540) % 360) - 180) > 0.5 ? requestAnimationFrame(draw) : 0
    }
    let [lx, ly] = [0, 0]
    const move = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return
      root.classList.add('app-arrow')
      if (Math.hypot(e.clientX - lx, e.clientY - ly) > 6) {
        goal = (Math.atan2(e.clientY - ly, e.clientX - lx) * 180) / Math.PI + 90
        ;[lx, ly] = [e.clientX, e.clientY]
      }
      ;[x, y] = [e.clientX, e.clientY]
      el.style.opacity = e.target instanceof Element && e.target.closest('input, textarea, .maplibregl-canvas-container') ? '0' : '1'
      if (!raf) raf = requestAnimationFrame(draw)
    }
    const out = () => { el.style.opacity = '0' }
    addEventListener('pointermove', move)
    root.addEventListener('pointerleave', out)
    return () => {
      cancelAnimationFrame(raf)
      root.classList.remove('app-arrow')
      removeEventListener('pointermove', move)
      root.removeEventListener('pointerleave', out)
    }
  }, [])
  return (
    <div ref={ref} aria-hidden className="pointer-events-none fixed left-0 top-0 z-[100] opacity-0">
      <div className="absolute -left-3 -top-[2px] origin-[12px_2px]"><Arrow fill="#b8e600" className="h-[27px] w-6" /></div>
    </div>
  )
}
