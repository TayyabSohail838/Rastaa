'use client'
import { useEffect, useRef, useState } from 'react'
import { searchBackup, searchPlaces } from '@/lib/places'
import { useApp } from '@/lib/store'
import type { Place } from '@/lib/types'
import { Icon } from './Icons'

type Hit = Place & { detail?: string }
type Props = {
  id: string
  label: string
  hideLabel?: boolean
  placeholder: string
  value: Place | null
  text: string
  onText: (t: string) => void
  onPick: (p: Place) => void
  error?: string
}

/** Place search with suggestions. Offers your saved places and your location before you type. */
export function PlaceInput({ id, label, hideLabel, placeholder, value, text, onText, onPick, error }: Props) {
  const { center, location, profile } = useApp()
  const [open, setOpen] = useState(false)
  const [at, setAt] = useState(0)
  const [result, setResult] = useState<{ q: string; hits: Hit[]; failed?: 'ask' | 'busy' | 'out' }>({ q: '', hits: [] })
  const q = text.trim()
  const near = useRef(center)
  useEffect(() => { near.current = center })

  const searching = q.length >= 3 && q !== value?.label
  useEffect(() => {
    if (!searching) return
    const stop = new AbortController()
    const t = setTimeout(() => {
      searchPlaces(q, near.current, stop.signal)
        .then((hits) => { setResult({ q, hits }); setAt(0) })
        .catch(() => !stop.signal.aborted && setResult({ q, hits: [], failed: 'ask' }))
    }, 350)
    return () => { stop.abort(); clearTimeout(t) }
  }, [q, searching])

  // The usual search is out, and the backup may only be used when somebody asks for it.
  const canAsk = searching && result.q === q && (result.failed === 'ask' || result.failed === 'out')
  const ask = () => {
    const done = (r: typeof result) => { setResult((now) => (now.q === q ? r : now)); setAt(0) }
    setResult({ q, hits: [], failed: 'busy' })
    searchBackup(q, near.current).then((hits) => done({ q, hits }), () => done({ q, hits: [], failed: 'out' }))
  }

  const own: Hit[] = [...(location === 'ok' ? [{ ...center, label: 'My location' }] : []), ...profile.places]
  const hits = searching ? (result.q === q ? result.hits : []) : own
  const note = !searching ? null : result.q !== q || result.failed === 'busy' ? 'Searching…' : result.failed === 'ask' ? null : result.failed ? "Search isn't answering. Try again, or pick on the map." : hits.length ? null : 'No place found. Try another spelling.'
  const show = open && (hits.length > 0 || !!note || canAsk)
  useEffect(() => { if (show) document.getElementById(`${id}-${at}`)?.scrollIntoView({ block: 'nearest' }) }, [show, at, id])
  const pick = (h: Hit) => { onPick({ label: h.label, lat: h.lat, lng: h.lng }); setOpen(false) }

  return (
    <div className="relative w-full">
      <label htmlFor={id} className={hideLabel ? 'sr-only' : 'mb-1.5 block font-semibold'}>{label}</label>
      <div className="relative">
      <Icon name="search" className="pointer-events-none absolute left-3.5 top-[14px] size-[18px]" />
      <input
        id={id} className="input pl-10" autoComplete="off" spellCheck={false} placeholder={placeholder} value={text}
        role="combobox" aria-expanded={show} aria-controls={`${id}-list`} aria-autocomplete="list" aria-activedescendant={show && hits[at] ? `${id}-${at}` : undefined}
        aria-invalid={!!error} aria-describedby={error ? `${id}-error` : undefined}
        onChange={(e) => { onText(e.target.value); setOpen(true); setAt(0) }}
        onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            setOpen(true)
            if (hits.length) setAt((at + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length)
          } else if (e.key === 'Enter') {
            e.preventDefault()
            if (show && hits[at]) pick(hits[at])
            else if (canAsk) ask()
          } else if (e.key === 'Escape' && show) {
            e.preventDefault()
            e.stopPropagation()
            setOpen(false)
          }
        }}
      />
      {show && (
        <div className="float scroll-slim absolute inset-x-0 top-full z-50 mt-1.5 max-h-[188px] overflow-y-auto p-1" onPointerDown={(e) => e.preventDefault()}>
          {note && <p role="status" className="px-3 py-2 text-mute">{note}</p>}
          {canAsk && <button type="button" className="flex min-h-11 w-full items-center gap-2.5 rounded-lg bg-paper px-2.5 py-1.5 text-left font-medium" onClick={ask}><Icon name="search" className="size-[18px] shrink-0" /><span className="truncate">Search for &ldquo;{q}&rdquo;</span></button>}
          <ul id={`${id}-list`} role="listbox" aria-label={label}>
            {hits.map((h, i) => (
              <li
                key={`${h.label}${h.lat}${h.lng}`} id={`${id}-${i}`} role="option" aria-selected={i === at} onPointerEnter={() => setAt(i)} onClick={() => pick(h)}
                className={`flex min-h-11 items-center gap-2.5 rounded-lg px-2.5 py-1.5 ${i === at ? 'bg-paper' : ''}`}
              >
                <Icon name={h.label === 'My location' ? 'me' : 'pin'} className="size-[18px]" />
                <span className="min-w-0"><span className="block truncate font-medium">{h.label}</span>{h.detail && <span className="block truncate text-sm text-mute">{h.detail}</span>}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      </div>
      {error && <p id={`${id}-error`} role="alert" className="mt-1.5 text-sm font-medium text-[#b62a10]">{error}</p>}
    </div>
  )
}
