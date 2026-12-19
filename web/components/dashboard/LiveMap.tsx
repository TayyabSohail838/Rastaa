'use client'
import 'maplibre-gl/dist/maplibre-gl.css'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Map, { Marker, type MapRef } from 'react-map-gl/maplibre'
import { AnimatePresence } from 'motion/react'
import { useShallow } from 'zustand/react/shallow'
import '@/lib/maplibre'
import { learnAreas } from '@/lib/area'
import { LIVE } from '@/lib/auth'
import { bearing, overlap } from '@/lib/geo'
import { nameOf, roadRoute } from '@/lib/places'
import { findOther, isSeated, useApp, useShown, useView } from '@/lib/store'
import { driverPost, isDriver, spotOf, useRideFeeds, useTrack } from '@/lib/track'
import type { LatLng, Line, Other } from '@/lib/types'
import { ClusterMarker, PersonMarker, YouMarker } from './ArrowMarker'
import { Icon, Pin } from './Icons'
import { RouteLayer } from './RouteLayer'
import { DriverMarkers } from './TrackPanel'

export const MAP_STYLE = 'https://tiles.openfreemap.org/styles/positron'
const NONE: Line = []

/** Moves the stock light style onto our own greys. */
export function tint(map: ReturnType<MapRef['getMap']>) {
  const paint = (id: string, key: string, v: string) => { if (map.getLayer(id)) map.setPaintProperty(id, key as 'fill-color', v) }
  paint('background', 'background-color', '#f4f4f2')
  paint('water', 'fill-color', '#dededb')
  paint('waterway', 'line-color', '#dededb')
  paint('park', 'fill-color', '#ebebe7')
  for (const id of ['water_name_point_label', 'water_name_line_label']) paint(id, 'text-color', '#6d6d6d')
}

/** Zooms further for each turn of the wheel or swipe on a trackpad than MapLibre does by default. */
function quicken(map: ReturnType<MapRef['getMap']>) {
  map.scrollZoom.setWheelZoomRate(1 / 220) // mouse wheel, default 1/450
  map.scrollZoom.setZoomRate(1 / 55) // trackpad, default 1/100
}

/** On phones the list covers the lower half, so aim a little above it. */
const aim = (): [number, number] => [0, innerWidth < 768 ? -70 : 0]

/** People closer than this many pixels share one circle. */
const GAP = 44
function cluster(people: Other[], zoom: number, alone: string | null) {
  const k = (512 * 2 ** zoom) / 360
  const groups: { x: number; y: number; list: Other[] }[] = []
  for (const o of people) {
    const { lat, lng } = o.post.from
    const x = lng * k
    const y = (-Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * k * 180) / Math.PI
    const near = o.post.id === alone || zoom > 16.5 ? undefined : groups.find((g) => g.list[0].post.id !== alone && Math.hypot(g.x - x, g.y - y) < GAP)
    if (near) near.list.push(o)
    else groups.push({ x, y, list: [o] })
  }
  return groups.map((g) => g.list)
}

export function LiveMap() {
  const ref = useRef<MapRef>(null)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const [zoom, setZoom] = useState(13)
  // Only what the map draws, so clocks and toasts elsewhere don't redraw it.
  const { center, location, hover, panel, conns, fresh, picking, fly, found, mode, set } = useApp(useShallow((s) => ({
    center: s.center, location: s.location, hover: s.hover, panel: s.panel, conns: s.conns, fresh: s.fresh,
    picking: s.picking, fly: s.fly, found: s.found, mode: s.mode, set: s.set,
  })))
  const { mine } = useView()
  const { others, matches } = useShown()
  const [start] = useState(center)

  // Who is in focus: the one you point at, or whoever the side panel is about.
  const room = panel?.kind === 'chat' || panel?.kind === 'track' ? conns.filter((c) => c.room === panel.id) : []
  const focus = hover ?? (panel?.kind === 'person' ? panel.id : room[0]?.other.post.id) ?? null
  const other = useApp((s) => (focus ? findOther(s, focus) : undefined))
  const conn = conns.find((c) => c.other.post.id === focus && c.status !== 'done')
  const match = matches.find((m) => m.post.id === focus)

  // People you are connected to stay on the map even when they no longer match the filters.
  const shown = useMemo(() => {
    if (location === 'asking') return []
    const kept = conns.filter((c) => isSeated(c) && c.mine.mode === mode).map((c) => c.other)
    return [...kept, ...others.filter((o) => !kept.some((k) => k.person.id === o.person.id))]
  }, [location, conns, mode, others])
  // A driver who is on the move has their own marker instead of the arrow at their start.
  useRideFeeds()
  const moving = useTrack((s) => conns.filter((c) => c.status === 'live' && !isDriver(c) && spotOf(s.spots, c)).map((c) => c.other.post.id).join())
  const groups = useMemo(() => cluster(shown.filter((o) => !moving.split(',').includes(o.post.id)), zoom, focus), [shown, moving, zoom, focus])
  const tracked = panel?.kind === 'track' ? room[0] : undefined

  // People who turn up after your post went live drop in. Everyone else just fades in.
  const [known, setKnown] = useState<{ scope: string; ids: Set<string> }>({ scope: '', ids: new Set() })
  const scope = `${mode}${mine?.id}${location}`
  if (known.scope !== scope) setKnown({ scope, ids: new Set(shown.map((o) => o.post.id)) })
  const isNew = (o: Other) => known.scope === scope && !!mine && !known.ids.has(o.post.id) && (LIVE ? matches.some((m) => m.post.id === o.post.id) : o.post.id.endsWith(mine.id))

  // In the demo passers-by only have a rough line, so their real road is looked up when you stop on them.
  const hasRoad = LIVE || !!match || !!conn
  const [road, setRoad] = useState<{ id: string; line: Line } | null>(null)
  useEffect(() => {
    if (!other || hasRoad) return
    let live = true
    const t = setTimeout(() => void roadRoute(other.post.from, other.post.to).then((line) => live && setRoad({ id: other.post.id, line })), 180)
    return () => { live = false; clearTimeout(t) }
  }, [other, hasRoad])
  const theirs = !other ? NONE : hasRoad ? other.post.route : road?.id === other.post.id ? road.line : NONE
  const base = conn?.mine ?? mine
  const shared = useMemo(() => {
    if (match) return match.overlap
    if (!base || !theirs.length) return NONE
    const [rider, driver] = base.mode === 'need' ? [base.route, theirs] : [theirs, base.route]
    return overlap(rider, driver).line
  }, [match, base, theirs])

  // Camera.
  useEffect(() => {
    if (location === 'ok' && ready) ref.current?.flyTo({ center: [center.lng, center.lat], zoom: 13, offset: aim(), duration: 900 })
  }, [center, location, ready])
  useEffect(() => {
    if (!fly || !ready) return
    ref.current?.flyTo({ center: [fly.lng, fly.lat], zoom: fly.zoom ?? 14, offset: aim(), duration: 900 })
    set({ fly: null })
  }, [fly, ready, set])
  useEffect(() => {
    if (!fresh || !ready || !mine || fresh !== mine.id) return
    const xs = mine.route.map((p) => p[0])
    const ys = mine.route.map((p) => p[1])
    ref.current?.fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]], {
      padding: innerWidth >= 768 ? { left: 460, right: 120, top: 130, bottom: 130 } : { left: 50, right: 50, top: 150, bottom: 290 }, duration: 900, maxZoom: 15,
    })
    const t = setTimeout(() => set({ fresh: null }), 2500)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fresh, ready, mine?.id])

  useEffect(() => {
    const line = tracked && driverPost(tracked).route
    if (!line?.length || !ready) return
    const xs = line.map((p) => p[0])
    const ys = line.map((p) => p[1])
    ref.current?.fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]], {
      padding: innerWidth >= 768 ? { left: 460, right: 420, top: 130, bottom: 110 } : { left: 40, right: 40, top: 110, bottom: innerHeight * 0.55 + 20 }, duration: 900, maxZoom: 15,
    })
    // Only when the ride opens, so you can still move the map yourself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tracked?.room, ready])

  // Arrows near the pointer lean towards it a little.
  useEffect(() => {
    if (!matchMedia('(hover: hover) and (prefers-reduced-motion: no-preference)').matches) return
    const box = ref.current?.getContainer()
    if (!box) return
    let raf = 0
    const move = (e: PointerEvent) => {
      cancelAnimationFrame(raf)
      if (e.buttons) return // dragging the map
      raf = requestAnimationFrame(() => {
        for (const el of box.querySelectorAll<HTMLElement>('.lean')) {
          const r = el.parentElement!.getBoundingClientRect()
          const dx = e.clientX - r.x - r.width / 2
          const dy = e.clientY - r.y - r.height / 2
          const d = Math.hypot(dx, dy)
          const pull = d < 110 && d > 1 ? ((1 - d / 110) * 9) / d : 0
          el.style.transform = pull ? `translate(${dx * pull}px, ${dy * pull}px)` : ''
        }
      })
    }
    box.addEventListener('pointermove', move)
    return () => { cancelAnimationFrame(raf); box.removeEventListener('pointermove', move) }
  }, [ready])

  const readAreas = useCallback(() => {
    const map = ref.current?.getMap()
    if (!map?.getSource('openmaptiles')) return
    learnAreas(map.querySourceFeatures('openmaptiles', { sourceLayer: 'place' }).flatMap((f) => {
      if (f.geometry.type !== 'Point' || !/suburb|quarter|neighbourhood|village|town|city/.test(String(f.properties.class))) return []
      const [lng, lat] = f.geometry.coordinates
      return [{ lng, lat, name: String(f.properties['name:en'] ?? f.properties['name:latin'] ?? f.properties.name ?? ''), city: /^(city|town)$/.test(String(f.properties.class)) }]
    }))
  }, [])

  const open = useCallback((id: string) => set({ panel: { kind: 'person', id }, hover: null }), [set])
  const pick = async (p: LatLng) => {
    if (!picking) return set({ hover: null })
    set({ picking: null })
    useApp.getState().setPickup(picking, { lat: p.lat, lng: p.lng, label: await nameOf(p) })
  }
  const you: LatLng | null = mine ? mine.from : location === 'ok' ? center : null
  const pickup = room.find((c) => c.pickup)?.pickup ?? conn?.pickup

  return (
    <div className="live-map absolute inset-0 bg-paper">
      <Map
        ref={ref} mapStyle={MAP_STYLE} initialViewState={{ longitude: start.lng, latitude: start.lat, zoom: 13 }}
        dragRotate={false} pitchWithRotate={false} touchPitch={false} attributionControl={{ compact: true }}
        onLoad={(e) => { tint(e.target); quicken(e.target); if (innerWidth < 768) e.target.getContainer().querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'); setReady(true); setFailed(false) }} onIdle={readAreas}
        onError={() => { if (!ready) setFailed(true) }}
        onZoom={(e) => { const z = Math.round(e.viewState.zoom * 4) / 4; if (z !== zoom) setZoom(z) }}
        onClick={(e) => void pick(e.lngLat)}
      >
        <RouteLayer mine={tracked?.mine.route ?? mine?.route ?? NONE} fresh={!!mine && fresh === mine.id} theirs={theirs} shared={shared} />
        {/* Arrows that leave fade out: time slider, mode switch, filters, expired posts. */}
        <AnimatePresence>
        {groups.map((g) => g.length > 1
          ? <ClusterMarker key={g.map((o) => o.post.id).join()} at={g[0].post.from} count={g.length} onOpen={() => ref.current?.flyTo({ center: [g[0].post.from.lng, g[0].post.from.lat], zoom: Math.min(17, zoom + 2) })} />
          : <PersonMarker key={g[0].post.id} other={g[0]} matched={matches.some((m) => m.post.id === g[0].post.id)} focused={focus === g[0].post.id} isNew={isNew(g[0])} onOpen={open} />)}
        </AnimatePresence>
        {you && <YouMarker at={you} turn={mine ? bearing(mine.from, mine.to) : 0} />}
        {mine && (
          <Marker key={mine.id} longitude={mine.to.lng} latitude={mine.to.lat} anchor="bottom" style={{ zIndex: 3, pointerEvents: 'none' }}>
            <span className={fresh === mine.id ? 'arrive block' : 'block'}><Pin /></span>
          </Marker>
        )}
        <DriverMarkers />
        {pickup && (
          <Marker longitude={pickup.lng} latitude={pickup.lat} anchor="bottom" style={{ zIndex: 4, pointerEvents: 'none' }}>
            <span className="arrive flex flex-col items-center"><span className="tag mb-1 rounded-md bg-ink px-2 py-1 text-white">Pickup</span><Pin /></span>
          </Marker>
        )}
        {found && (
          <Marker longitude={found.lng} latitude={found.lat} anchor="bottom" style={{ zIndex: 6 }}>
            <div className="arrive flex flex-col items-center" onClick={(e) => e.stopPropagation()}>
              <div className="float mb-1 flex items-center gap-2 p-1.5 pl-3">
                <strong className="max-w-44 truncate">{found.label}</strong>
                <button type="button" className="abtn lime sm" onClick={() => set({ draft: { mode, to: found }, found: null })}>Go here</button>
                <button type="button" aria-label="Clear place" className="icon-btn size-8" onClick={() => set({ found: null })}><Icon name="close" className="size-4" /></button>
              </div>
              <Pin />
            </div>
          </Marker>
        )}
      </Map>
      {failed && <p role="alert" className="card absolute left-1/2 top-24 z-10 w-72 -translate-x-1/2 border-alert p-3 text-center">The map couldn&apos;t load. Check your connection, then refresh.</p>}
    </div>
  )
}
