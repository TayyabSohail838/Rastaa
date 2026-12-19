'use client'
import { useEffect, useRef, type ReactNode } from 'react'
import { lengthM } from '@/lib/geo'
import type { Line, Person } from '@/lib/types'
import { Icon } from './Icons'

export const Avatar = ({ name, className = 'size-10 text-base' }: { name: string; className?: string }) => (
  <span aria-hidden className={`grid shrink-0 place-items-center rounded-full border-[1.5px] border-ink bg-paper font-display ${className}`}>{(name[0] ?? '?').toUpperCase()}</span>
)

export const Verified = ({ person }: { person: Pick<Person, 'verified' | 'uni'> }) =>
  person.verified ? (
    <span title={person.uni ? `Verified student, ${person.uni}` : 'Verified'} className="inline-grid size-4 shrink-0 place-items-center rounded-full border border-ink bg-lime">
      <Icon name="check" className="size-2.5 [stroke-width:4]" />
      <span className="sr-only">Verified</span>
    </span>
  ) : null

/** So nobody mistakes an invented person for a real driver. */
export const DemoTag = ({ person }: { person: Pick<Person, 'demo' | 'guest'> }) =>
  person.demo || person.guest ? <span title={person.demo ? 'Invented for the demo. Not a real person.' : 'Somebody trying the app with a guest account.'} className="shrink-0 rounded-full border border-ink/40 px-1.5 font-sans text-[11px] font-medium leading-4 text-mute">{person.demo ? 'Demo' : 'Guest'}</span> : null

export const Lanes = ({ label }: { label: string }) => (
  <div role="status" className="space-y-4 py-4">
    <span className="sr-only">{label}</span>
    <div className="lane w-2/3" /><div className="lane" /><div className="lane w-5/6" />
  </div>
)

/** One choice out of a few. Arrow keys move between them, like native radio buttons. */
export function Choice<T extends string | number>({ label, value, options, onChange }: {
  label: string
  value: T
  options: { value: T; label: string; disabled?: boolean }[]
  onChange: (v: T) => void
}) {
  // With nothing chosen yet, Tab still has to land on something.
  const tabStop = options.some((o) => o.value === value) ? value : options.find((o) => !o.disabled)?.value
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((o) => (
        <button
          key={o.value} type="button" role="radio" aria-checked={o.value === value} disabled={o.disabled} tabIndex={o.value === tabStop ? 0 : -1}
          className="chip min-h-10 px-4 text-sm" onClick={() => onChange(o.value)}
          onKeyDown={(e) => {
            const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
            if (!step) return
            e.preventDefault()
            const free = options.filter((x) => !x.disabled)
            const next = free[(free.findIndex((x) => x.value === value) + step + free.length) % free.length]
            onChange(next.value)
            ;(e.currentTarget.parentElement!.children[options.indexOf(next)] as HTMLElement).focus()
          }}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Switch({ checked, onChange, children, disabled }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)} className="flex min-h-11 w-full items-center justify-between gap-4 text-left font-medium disabled:text-mute">
      <span>{children}</span>
      <span aria-hidden className={`relative h-7 w-12 shrink-0 rounded-full border-[1.5px] border-ink transition-colors ${checked ? 'bg-lime' : 'bg-white'}`}>
        <span className={`absolute left-0.5 top-[2.5px] size-5 rounded-full border-[1.5px] border-ink bg-white transition-transform ${checked ? 'translate-x-5' : ''}`} />
      </span>
    </button>
  )
}

export function Stepper({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (n: number) => void }) {
  return (
    <div role="group" aria-label={label} className="flex items-center gap-4">
      <button type="button" aria-label="One less" disabled={value <= min} onClick={() => onChange(value - 1)} className="abtn size-11 p-0"><Icon name="minus" /></button>
      <output className="w-8 text-center font-display text-3xl">{value}</output>
      <button type="button" aria-label="One more" disabled={value >= max} onClick={() => onChange(value + 1)} className="abtn size-11 p-0"><Icon name="plus" /></button>
    </div>
  )
}

/** Keeps the keyboard inside an open popup and hands focus back when it closes. */
export function useDialog<T extends HTMLElement>(onEscape: () => void) {
  const ref = useRef<T>(null)
  const esc = useRef(onEscape)
  useEffect(() => { esc.current = onEscape })
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    ref.current?.focus()
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); esc.current() }
      if (e.key !== 'Tab' || !ref.current) return
      const all = [...ref.current.querySelectorAll<HTMLElement>('button, input, textarea, a[href]')].filter((x) => !x.hasAttribute('disabled') && x.tabIndex >= 0 && x.offsetParent)
      if (!all.length) return
      const at = document.activeElement
      const [first, last] = [all[0], all[all.length - 1]]
      if (at === (e.shiftKey ? first : last) || !ref.current.contains(at) || (e.shiftKey && at === ref.current)) {
        e.preventDefault()
        ;(e.shiftKey ? last : first).focus()
      }
    }
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('keydown', key)
      before?.focus?.({ preventScroll: true })
    }
  }, [])
  return ref
}

/** Two routes as a small drawing, with the shared part in lime. */
export function RouteSketch({ mine, theirs, shared, className = 'h-32' }: { mine: Line; theirs: Line; shared: Line; className?: string }) {
  const all = [...mine, ...theirs]
  if (!all.length) return null
  const squash = Math.cos((all[0][1] * Math.PI) / 180)
  const xs = all.map((p) => p[0] * squash)
  const ys = all.map((p) => -p[1])
  const [x0, y0] = [Math.min(...xs), Math.min(...ys)]
  const w = Math.max(...xs) - x0 || 1
  const h = Math.max(...ys) - y0 || 1
  const k = Math.min(276 / w, 92 / h)
  const at = (p: [number, number]) => [((p[0] * squash - x0 - w / 2) * k + 150).toFixed(1), ((-p[1] - y0 - h / 2) * k + 60).toFixed(1)]
  const path = (l: Line) => (l.length ? `M${l.map((p) => at(p).join()).join('L')}` : '')
  const lead = mine.length ? mine : theirs
  const [sx, sy] = at(lead[0])
  const [ex, ey] = at(lead[lead.length - 1])
  return (
    <svg viewBox="0 0 300 120" role="img" aria-label={`Both routes. You share ${(lengthM(shared) / 1000).toFixed(1)} km.`} className={`w-full rounded-xl bg-paper ${className}`} fill="none" strokeLinecap="round" strokeLinejoin="round">
      <path d={path(shared)} stroke="#0a0a0a" strokeWidth="11" />
      <path d={path(shared)} stroke="#b8e600" strokeWidth="8" />
      <path d={path(theirs)} stroke="#0a0a0a" strokeWidth="1.8" strokeDasharray="1 5" />
      <path d={path(mine)} stroke="#0a0a0a" strokeWidth="1.8" strokeDasharray="7 5" />
      <circle cx={sx} cy={sy} r="5" fill="#fff" stroke="#0a0a0a" strokeWidth="2" />
      <circle cx={ex} cy={ey} r="5" fill="#0a0a0a" />
    </svg>
  )
}
