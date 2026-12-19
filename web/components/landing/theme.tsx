'use client'
import { useLayoutEffect } from 'react'
import { create } from 'zustand'

const KEY = 'rastaa-night'
const VEHICLE_KEY = 'rastaa-vehicle'

type Vehicle = 'bike' | 'car'
export const useTheme = create<{ night: boolean; vehicle: Vehicle }>(() => ({ night: false, vehicle: 'bike' }))

const toggle = () => {
  const night = !useTheme.getState().night
  useTheme.setState({ night })
  try { localStorage.setItem(KEY, night ? '1' : '0') } catch {} // storage can be blocked
}

/** Restores the saved choice and marks <html> while the landing page is up, so other pages stay light. */
export function useNightPage() {
  const night = useTheme((s) => s.night)
  useLayoutEffect(() => {
    try {
      useTheme.setState({ night: localStorage.getItem(KEY) === '1', vehicle: localStorage.getItem(VEHICLE_KEY) === 'car' ? 'car' : 'bike' })
    } catch {}
  }, [])
  useLayoutEffect(() => {
    document.documentElement.toggleAttribute('data-night', night)
    return () => document.documentElement.removeAttribute('data-night')
  }, [night])
}

export function ThemeToggle({ className = '' }: { className?: string }) {
  const night = useTheme((s) => s.night)
  return (
    <button type="button" onClick={toggle} aria-pressed={night} aria-label="Night mode" className={`grid size-11 shrink-0 place-items-center rounded-full border-2 border-ink bg-white ${className}`}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        {night ? (
          <>
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M19 5l-1.5 1.5M6.5 17.5 5 19" />
          </>
        ) : <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z" />}
      </svg>
    </button>
  )
}

export function VehicleSwitch() {
  const vehicle = useTheme((s) => s.vehicle)
  const pick = (v: Vehicle) => {
    useTheme.setState({ vehicle: v })
    try { localStorage.setItem(VEHICLE_KEY, v) } catch {}
  }
  return (
    <div role="group" aria-label="Choose your ride" className="flex rounded-full border-2 border-ink bg-white p-0.5">
      {(['bike', 'car'] as const).map((v) => (
        <button key={v} type="button" aria-pressed={vehicle === v} onClick={() => pick(v)} className={`tag min-h-9 rounded-full px-2.5 sm:px-4 ${vehicle === v ? 'bg-lime font-bold' : ''}`}>
          {v}
        </button>
      ))}
    </div>
  )
}

/** Stars and a moon, behind everything else in the sky. Only shown at night (see globals.css). */
export function NightSky() {
  return (
    <div aria-hidden className="night-sky pointer-events-none fixed inset-0 overflow-hidden">
      <span className="stars" />
      <span className="moon" />
    </div>
  )
}
