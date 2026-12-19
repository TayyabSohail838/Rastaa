'use client'
import { useEffect, useRef } from 'react'
import Link from 'next/link'
import { useUI } from '@/lib/ride'
import { FEATURES } from '@/lib/scenes'
import { FeatureArt, TabIcon } from './FeatureArt'

const close = () => useUI.getState().set({ card: null })

/** A feature sign, popped out flat. A plain dialog div, because a native one would sit above the custom cursor. */
export function FeatureCard() {
  const id = useUI((s) => s.card)
  const panel = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!id) return
    const back = document.activeElement as HTMLElement | null
    panel.current?.focus()
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
      if (e.key !== 'Tab') return
      const items = [...panel.current!.querySelectorAll<HTMLElement>('a, button')]
      const i = items.indexOf(document.activeElement as HTMLElement)
      const next = i < 0 ? (e.shiftKey ? items.length - 1 : 0) : (i + (e.shiftKey ? -1 : 1) + items.length) % items.length
      e.preventDefault()
      items[next].focus()
    }
    addEventListener('keydown', key)
    return () => {
      removeEventListener('keydown', key)
      back?.focus({ preventScroll: true })
    }
  }, [id])
  useEffect(() => close, []) // leaving the page closes the card

  if (!id) return null
  const f = FEATURES[id]
  return (
    <div className="fixed inset-0 z-[80] grid place-items-center overflow-y-auto bg-white/75 p-5" onClick={(e) => e.target === e.currentTarget && close()}>
      <div ref={panel} role="dialog" aria-modal="true" aria-labelledby="card-title" tabIndex={-1} className="card-pop w-full max-w-lg outline-none">
        <div className="relative z-10 -mb-0.5 ml-5 flex h-11 w-16 items-center justify-center rounded-t-lg border-2 border-b-0 border-ink bg-paper">
          <TabIcon id={id} className="size-6" />
        </div>
        <div className="rounded-lg border-2 border-ink bg-paper p-7 sm:p-9">
          <FeatureArt id={id} className="w-40" />
          <h2 id="card-title" className="mt-5 font-display text-4xl tracking-tight">{f.title}</h2>
          <p className="mt-3 text-lg font-medium leading-snug">{f.copy}</p>
          <p className="mt-2 leading-relaxed">{f.detail}</p>
          <div className="mt-7 flex gap-3">
            <Link href="/signup" className="btn btn-lime">Try it</Link>
            <button type="button" onClick={close} className="btn">Close</button>
          </div>
        </div>
      </div>
    </div>
  )
}
