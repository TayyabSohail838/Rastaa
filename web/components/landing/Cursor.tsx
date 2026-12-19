'use client'
import { useEffect, useRef } from 'react'
import { ride } from '@/lib/ride'
import { useTheme } from './theme'

/** The lime arrow, plus a 2D layer for dotted links and speed lines. */
export function Cursor({ touch }: { touch: boolean }) {
  const arrow = useRef<HTMLDivElement>(null)
  const shape = useRef<HTMLDivElement>(null)
  const label = useRef<HTMLSpanElement>(null)
  const halo = useRef<HTMLSpanElement>(null)
  const ring = useRef<HTMLSpanElement>(null)
  const fx = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const ptr = ride.pointer
    const canvas = fx.current!
    const ctx = canvas.getContext('2d')!
    let raf = 0
    let angle = -30
    let goal = -30
    let scale = 1
    let squash = 1
    let lx = innerWidth / 2
    let ly = innerHeight / 2
    let flow = 0
    let overControl = false

    const move = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return
      const dx = e.clientX - lx
      const dy = e.clientY - ly
      if (Math.hypot(dx, dy) > 5) {
        goal = (Math.atan2(dy, dx) * 180) / Math.PI + 90
        lx = e.clientX
        ly = e.clientY
      }
      if (Math.hypot(e.clientX - ptr.x, e.clientY - ptr.y) > 2) ptr.movedAt = performance.now()
      ptr.x = e.clientX
      ptr.y = e.clientY
      ptr.nx = (e.clientX / innerWidth) * 2 - 1
      ptr.ny = 1 - (e.clientY / innerHeight) * 2
      ptr.active = true
      overControl = e.target instanceof Element && !!e.target.closest('a, button')
    }
    const out = () => { ptr.active = false }
    const down = () => { ride.pressed = true }
    const up = () => { ride.pressed = false }
    const resize = () => {
      const d = Math.min(devicePixelRatio, 1.5)
      canvas.width = innerWidth * d
      canvas.height = innerHeight * d
      ctx.setTransform(d, 0, 0, d, 0, 0)
    }

    const speedLines = (w: number, h: number) => {
      ctx.strokeStyle = useTheme.getState().night ? '#c9d2f2' : '#0a0a0a'
      ctx.lineWidth = 1.5
      flow += ride.speed * 0.05
      for (let i = 0; i < 26; i++) {
        const a = (i / 26) * Math.PI * 2 + Math.sin(i * 12.9) * 0.1
        const t = (flow + Math.abs(Math.sin(i * 78.2))) % 1
        const r = 0.82 + t * 0.4
        const end = r + 0.1 + ride.speed * 0.12
        const c = Math.cos(a) * w * 0.56
        const s = Math.sin(a) * h * 0.56
        ctx.globalAlpha = ride.speed * 0.55 * Math.min(1, t * 4)
        ctx.beginPath()
        ctx.moveTo(w / 2 + c * r, h / 2 + s * r)
        ctx.lineTo(w / 2 + c * end, h / 2 + s * end)
        ctx.stroke()
      }
      ctx.globalAlpha = 1
    }

    const frame = () => {
      raf = requestAnimationFrame(frame)
      const w = innerWidth
      const h = innerHeight
      ctx.clearRect(0, 0, w, h)
      if (ride.speed > 0.05 && !ride.reduced) speedLines(w, h)

      ctx.lineCap = 'round'
      ctx.lineWidth = 5
      ctx.strokeStyle = '#b8e600'
      ctx.setLineDash([0.1, 11])
      ctx.lineDashOffset = ride.reduced ? 0 : -performance.now() / 45
      for (const l of ride.links.values()) {
        ctx.beginPath()
        ctx.moveTo(l.x1, l.y1)
        ctx.lineTo(l.x2, l.y2)
        ctx.stroke()
      }
      ctx.setLineDash([])

      if (!arrow.current || !label.current) return
      const text = ride.hover === 'open' || !overControl ? ride.hover : null
      const big = overControl || (!!text && text !== 'drop pin')
      angle += ((((goal - angle) % 360) + 540) % 360 - 180) * 0.14
      scale += ((big ? 1.3 : 1) - scale) * 0.18
      squash += ((ride.pressed ? 0.78 : 1) - squash) * 0.35
      arrow.current.style.opacity = ptr.active ? '1' : '0'
      arrow.current.style.transform = `translate3d(${ptr.x}px, ${ptr.y}px, 0)`
      shape.current!.style.transform = `rotate(${angle}deg) scale(${scale * (2 - squash)}, ${scale * squash})`
      halo.current!.style.opacity = ride.pulling ? '0.35' : '0'
      ring.current!.style.visibility = ride.pulling || big ? 'hidden' : 'visible'
      const tip = label.current!
      if (text && tip.textContent !== text) tip.textContent = text
      tip.style.opacity = text ? '1' : '0'
      tip.style.translate = ptr.x > w - 130 ? 'calc(-100% - 48px) 0' : '0 0'
    }

    resize()
    frame()
    addEventListener('pointermove', move)
    addEventListener('pointerdown', down)
    addEventListener('pointerup', up)
    addEventListener('pointercancel', up)
    addEventListener('resize', resize)
    document.documentElement.addEventListener('pointerleave', out)
    return () => {
      cancelAnimationFrame(raf)
      ptr.active = false
      removeEventListener('pointermove', move)
      removeEventListener('pointerdown', down)
      removeEventListener('pointerup', up)
      removeEventListener('pointercancel', up)
      removeEventListener('resize', resize)
      document.documentElement.removeEventListener('pointerleave', out)
    }
  }, [])

  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-[100] overflow-hidden">
      <canvas ref={fx} className="absolute inset-0 size-full" />
      {!touch && (
        <div ref={arrow} className="absolute left-0 top-0 opacity-0">
          <span ref={halo} className="absolute -left-16 -top-16 size-32 rounded-full bg-lime opacity-0 blur-xl transition-opacity duration-300" />
          <span ref={ring} className="ring-pulse absolute -left-7 -top-7 size-14 rounded-full border-2 border-lime" />
          {/* The tip sits exactly on the pointer. */}
          <div ref={shape} className="absolute -left-[14px] -top-[2px] origin-[14px_2px]">
            <svg width="28" height="31" viewBox="0 0 28 31">
              <path d="M14 2 26 28.5 14 22.5 2 28.5Z" fill="#b8e600" stroke="#0a0a0a" strokeWidth="2" strokeLinejoin="round" />
            </svg>
          </div>
          <span ref={label} className="tag absolute left-6 top-5 rounded-sm bg-ink px-2 py-1 text-white opacity-0" />
        </div>
      )}
    </div>
  )
}
