'use client'
import { useRef, useState } from 'react'
import Map, { type MapRef } from 'react-map-gl/maplibre'
import { nameOf } from '@/lib/places'
import type { LatLng, Place } from '@/lib/types'
import { Pin } from '../Icons'
import { MAP_STYLE, tint } from '../LiveMap'

/** A small map you slide under a fixed pin. */
export function PickMap({ start, what, onPick, onCancel }: { start: LatLng; what: string; onPick: (p: Place) => void; onCancel: () => void }) {
  const ref = useRef<MapRef>(null)
  const [busy, setBusy] = useState(false)
  const use = async () => {
    const c = ref.current?.getCenter()
    if (!c) return
    setBusy(true)
    const p = { lat: c.lat, lng: c.lng }
    onPick({ ...p, label: await nameOf(p) })
  }
  return (
    <div>
      <p className="mb-2 font-semibold">Move the map until the pin is on {what}.</p>
      <div className="relative h-[280px] overflow-hidden rounded-[14px] border-[1.5px] border-ink bg-paper">
        <Map
          ref={ref} mapStyle={MAP_STYLE} initialViewState={{ longitude: start.lng, latitude: start.lat, zoom: 14 }}
          dragRotate={false} touchPitch={false} attributionControl={{ compact: true }} onLoad={(e) => tint(e.target)}
        />
        <span className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-full"><Pin /></span>
      </div>
      <div className="mt-3 flex gap-2">
        <button type="button" className="abtn grow" onClick={onCancel}>Cancel</button>
        <button type="button" className="abtn lime grow" disabled={busy} onClick={() => void use()}>{busy ? 'One moment…' : 'Use this spot'}</button>
      </div>
    </div>
  )
}
