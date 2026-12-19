'use client'
import { useEffect, useRef } from 'react'
import { ride } from '@/lib/ride'
import { SCENES } from '@/lib/scenes'

/** Scroll progress drawn as a tiny road. */
export function ProgressRoad() {
  const dot = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    let raf = 0
    const frame = () => {
      raf = requestAnimationFrame(frame)
      if (dot.current) dot.current.style.left = `${ride.progress * 100}%`
    }
    frame()
    return () => cancelAnimationFrame(raf)
  }, [])
  return (
    <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-50 h-2 border-b border-ink bg-paper">
      <div className="absolute inset-x-2 inset-y-0">
        <span className="absolute inset-x-0 top-[3px] border-t border-dashed border-ink/50" />
        {SCENES.map((s) => <span key={s.id} className="absolute top-0 h-2 w-px bg-ink" style={{ left: `${s.at * 100}%` }} />)}
        <span ref={dot} className="absolute -top-px size-3 -translate-x-1/2 rounded-full border-2 border-ink bg-lime" />
      </div>
    </div>
  )
}
