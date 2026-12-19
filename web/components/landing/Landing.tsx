'use client'
import { useEffect, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { ride, useUI } from '@/lib/ride'
import { FEATURES, SCENES } from '@/lib/scenes'
import { rideTo, useScrollProgress } from '@/lib/useScrollProgress'
import { hasWebGL } from '@/lib/webgl'
import { Cursor } from './Cursor'
import { FeatureCard } from './FeatureCard'
import { FinalCTA } from './FinalCTA'
import { labelLayer } from './Label'
import { ProgressRoad } from './ProgressRoad'
import { SoundToggle } from './Sound'
import { StaticStory } from './StaticStory'
import { NightSky, ThemeToggle, useNightPage, VehicleSwitch } from './theme'

const load = () => import('./RoadScene')
if (typeof window !== 'undefined') void load().catch(() => {}) // start the download early; dynamic() reports any failure
const RoadScene = dynamic(load, { ssr: false })

type Mode = 'wait' | 'full' | 'lite' | 'static'

export function Landing() {
  const [mode, setMode] = useState<Mode>('wait')
  useNightPage()
  useEffect(() => {
    ride.touch = matchMedia('(hover: none), (pointer: coarse)').matches
    ride.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    const flat = new URLSearchParams(location.search).get('view') === 'flat' // preview the fallback with ?view=flat
    setMode(flat || !hasWebGL() ? 'static' : ride.touch ? 'lite' : 'full')
  }, [])
  if (mode === 'static') return <StaticStory />
  // The key remounts the page once the device is known, so scroll setup sees the right settings.
  return <RoadPage key={mode === 'wait' ? 'wait' : 'ride'} mode={mode} onWeak={() => setMode('static')} />
}

function RoadPage({ mode, onWeak }: { mode: Mode; onWeak: () => void }) {
  const track = useRef<HTMLDivElement>(null)
  const [ready, setReady] = useState(false)
  const scene = useUI((s) => s.scene)
  const arrived = useUI((s) => s.arrived)
  useScrollProgress(track)

  return (
    <div className={mode === 'full' ? 'has-arrow' : ''}>
      <header className="pointer-events-none fixed inset-x-0 top-2 z-50 flex items-center justify-between px-3 py-3 sm:px-8">
        <button type="button" onClick={() => rideTo(0)} aria-label="Rastaa, back to start" className="pointer-events-auto min-h-11 font-display text-xl tracking-tight"><span className="-mx-2 rounded bg-white/85 px-2 py-1">RASTAA</span></button>
        <nav className="pointer-events-auto flex items-center gap-1.5 sm:gap-5">
          <button type="button" onClick={() => rideTo(0.45)} className="min-h-11 whitespace-nowrap px-1 font-medium max-sm:text-[13px] sm:px-2"><span className="rounded bg-white/85 px-2 py-1">How it works</span></button>
          <ThemeToggle />
          <Link href="/login" className="btn !min-h-11 whitespace-nowrap !px-4 !text-[15px] sm:!px-5">Log in</Link>
        </nav>
      </header>

      <main>
        <div ref={track} className="h-[1150vh]" />

        <NightSky />

        {/* The sky: the wordmark stands on the horizon, behind the transparent 3D canvas. */}
        <div className="pointer-events-none fixed inset-0 overflow-hidden" style={{ opacity: 'var(--sky, 1)' }}>
          <h1 aria-label="Rastaa" className="wordmark absolute inset-x-0 text-center font-display" style={{ bottom: 'calc(100% - var(--horizon, 50%) + var(--lift))' }}>
            {'RASTAA'.split('').map((c, i) => <span key={i} aria-hidden style={{ '--i': i } as React.CSSProperties}>{c}</span>)}
          </h1>
        </div>

        <div aria-hidden className="fixed inset-0 overflow-hidden">
          <div ref={labelLayer} className="pointer-events-none absolute inset-0 z-10" />
          {mode !== 'wait' && <RoadScene lite={mode === 'lite'} onWeak={onWeak} onReady={() => setReady(true)} />}
        </div>
        <div aria-hidden className={`pointer-events-none fixed inset-x-0 bottom-0 top-1/2 bg-white night-ground ${ready ? 'road-cover' : ''}`} />

        {/* The signs live in 3D space; this is the same story for screen readers. */}
        <div className="sr-only">
          <p>Rastaa connects people going the same way, so nobody has to travel alone.</p>
          {SCENES.filter((s) => s.sign).map((s) => (
            <p key={s.id}>{s.sign!.text}{s.sign!.feature && `: ${FEATURES[s.sign!.feature].copy}`}</p>
          ))}
        </div>
        <FinalCTA />
      </main>

      <div className={`pointer-events-none fixed inset-x-0 bottom-0 z-40 flex items-center justify-between px-5 pb-3 sm:px-8 ${arrived ? 'max-lg:hidden' : ''}`}>
        <p className="tag bg-white/80 px-1">{scene === 0 ? 'scroll to ride ↓' : `${String(scene).padStart(2, '0')} — ${SCENES[scene].label}`}</p>
        <div className="pointer-events-auto flex items-center gap-1.5 sm:gap-3">
          {mode !== 'wait' && <VehicleSwitch />}
          <div className="bg-white/80"><SoundToggle /></div>
        </div>
      </div>

      <ProgressRoad />
      <FeatureCard />
      {mode !== 'wait' && <Cursor touch={mode === 'lite'} />}
    </div>
  )
}
