'use client'
import 'maplibre-gl/dist/maplibre-gl.css'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import Link from 'next/link'
import Map, { Marker } from 'react-map-gl/maplibre'
import '@/lib/maplibre'
import { supabase } from '@/lib/auth'
import { sharedRide } from '@/lib/backend'
import { ago, clock, day, duration, vehicleName } from '@/lib/format'
import { along, driveMin, km, lengthM } from '@/lib/geo'
import type { LatLng, SharedRide } from '@/lib/types'
import { Icon, Pin } from '../dashboard/Icons'
import { MAP_STYLE, tint } from '../dashboard/LiveMap'
import { RouteLayer } from '../dashboard/RouteLayer'
import { Lanes, Verified } from '../dashboard/ui'

const REFRESH = 4000
const NONE: [number, number][] = []

/** Slides to each new position instead of jumping. */
function useGlide(to: LatLng | undefined) {
  const [at, setAt] = useState(to)
  const now = useRef(to)
  const { lat, lng } = to ?? {}
  useEffect(() => {
    if (lat === undefined || lng === undefined) return setAt((now.current = undefined))
    const from = now.current
    if (!from || matchMedia('(prefers-reduced-motion: reduce)').matches) return setAt((now.current = { lat, lng }))
    let raf = 0
    const t0 = performance.now()
    const frame = (t: number) => {
      const k = Math.min(1, Math.max(0, t - t0) / REFRESH)
      setAt((now.current = { lat: from.lat + (lat - from.lat) * k, lng: from.lng + (lng - from.lng) * k }))
      if (k < 1) raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [lat, lng])
  return at
}

const Message = ({ title, children }: { title: string; children: ReactNode }) => (
  <main className="grid min-h-dvh place-items-center bg-paper px-5">
    <div className="max-w-md"><p className="font-display text-xl">RASTAA</p><h1 className="mt-6 font-display text-3xl leading-tight">{title}</h1><p className="mt-3">{children}</p><Link href="/" className="abtn lime mt-6">What is Rastaa?</Link></div>
  </main>
)

export function SharedRideView({ token }: { token: string }) {
  const [ride, setRide] = useState<SharedRide | null | undefined>(undefined)
  const [live, setLive] = useState<LatLng>()
  const [offline, setOffline] = useState(false)
  const [drawn, setDrawn] = useState(false)

  useEffect(() => {
    let on = true
    let t: ReturnType<typeof setTimeout>
    const load = async () => {
      let next: SharedRide | null | undefined
      try {
        next = document.hidden ? undefined : await sharedRide(token)
        if (!on) return
        setOffline(false)
        if (next !== undefined) {
          setRide(next)
          if (next?.driverLocation) setLive(next.driverLocation)
        }
      } catch {
        if (!on) return
        setOffline(true)
      }
      if (next !== null && next?.status !== 'done') t = setTimeout(() => void load(), REFRESH)
    }
    void load()
    return () => { on = false; clearTimeout(t) }
  }, [token])

  // Between two loads, the driver's phone is heard directly.
  const room = ride?.status === 'live' && !ride.demo ? ride.room : null
  useEffect(() => {
    if (!room || !supabase) return
    const channel = supabase.channel(`ride:${room}`).on('broadcast', { event: 'location' }, ({ payload }) => {
      if (Number.isFinite(payload?.lat) && Number.isFinite(payload?.lng)) setLive({ lat: payload.lat, lng: payload.lng })
    }).subscribe()
    return () => { void supabase!.removeChannel(channel) }
  }, [room])

  const spot = useGlide(ride?.status === 'live' ? live : undefined)

  if (ride === undefined) {
    return <div className="grid min-h-dvh place-items-center bg-paper"><div className="w-56"><p className="font-display text-3xl">RASTAA</p>{offline ? <p role="alert" className="mt-4">We couldn&apos;t reach the server. Trying again…</p> : <Lanes label="Loading the ride" />}</div></div>
  }
  if (!ride) return <Message title="This link doesn't work any more.">The ride may have ended or been cancelled. Ask the person who sent it for a new link.</Message>

  const { route } = ride
  const total = lengthM(route) || 1
  const left = spot ? total - along(route, spot) : 0
  const there = left < 80
  const xs = route.map((p) => p[0])
  const ys = route.map((p) => p[1])
  const end = route[route.length - 1]
  const seen = ride.driverLocationAt ? Date.parse(ride.driverLocationAt) : 0
  const old = !ride.demo && seen > 0 && Date.now() - seen > 60000
  const big = ride.status === 'done' ? 'They have arrived' : ride.status === 'scheduled' ? `Leaves ${day(ride.time).toLowerCase()} at ${clock(ride.time)}` : !spot ? 'Waiting for the driver' : there ? 'At the last stop' : duration((driveMin(total) * left) / total)
  const small = ride.status === 'done' ? 'This ride is finished.' : ride.status === 'scheduled' ? 'This page turns into a live map when the ride starts.' : !spot ? "You'll see them here once the driver shares their location." : there ? ride.to : `${km(left)} to ${ride.to || 'the last stop'}`

  return (
    <main className="share-map fixed inset-0 bg-paper">
      <Map
        mapStyle={MAP_STYLE} dragRotate={false} touchPitch={false} attributionControl={{ compact: true }}
        initialViewState={{ bounds: [[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]], fitBoundsOptions: { padding: innerWidth >= 768 ? { left: 440, right: 70, top: 70, bottom: 70 } : { left: 35, right: 35, top: 80, bottom: Math.min(340, innerHeight * 0.48) }, maxZoom: 15 } }}
        onLoad={(e) => { tint(e.target); setDrawn(true) }}
      >
        {drawn && <RouteLayer mine={route} fresh={false} theirs={NONE} shared={NONE} />}
        <Marker longitude={end[0]} latitude={end[1]} anchor="bottom"><Pin /></Marker>
        {spot && (
          <Marker longitude={spot.lng} latitude={spot.lat} style={{ zIndex: 5 }}>
            <span className="relative grid size-14 place-items-center" role="img" aria-label={`${ride.driver} is here`}>
              <span className="ring-pulse absolute inset-0 rounded-full border-2 border-ink bg-lime/30" />
              <span className="relative grid size-10 place-items-center rounded-full border-2 border-ink bg-lime"><Icon name={ride.vehicle ?? 'car'} className="size-6" /></span>
            </span>
          </Marker>
        )}
      </Map>
      <section aria-label="Ride" className="float absolute p-5 max-md:inset-x-0 max-md:bottom-0 max-md:rounded-b-none max-md:border-x-0 max-md:border-b-0 md:left-4 md:top-4 md:w-[380px]">
        <p className="font-display tracking-tight">RASTAA</p>
        <p className="mt-3 font-display text-[34px] leading-none tracking-tight">{big}</p>
        <p className="mt-1.5 font-medium">{small}</p>
        {spot && <p className={`mt-1 text-sm ${old ? 'font-semibold text-[#b62a10]' : 'text-mute'}`}>{ride.demo ? 'Demo drive, sped up.' : old ? `No new position. Last seen ${ago(seen)}.` : 'Updating live. Time is an estimate.'}</p>}
        {offline && <p role="alert" className="mt-1 text-sm font-semibold text-[#b62a10]">Connection lost. Trying again…</p>}
        <dl className="mt-4 divide-y divide-ink/15 border-t border-ink/15">
          {[
            ['Rider', ride.rider],
            ['Driver', <span key="d" className="inline-flex items-center gap-1.5">{ride.driver}<Verified person={{ verified: !!ride.driverVerified }} /></span>],
            ['Vehicle', vehicleName(ride.vehicle)],
            ['From', ride.pickup ?? ride.from],
            ['To', ride.to],
          ].map(([k, v]) => v && <div key={String(k)} className="flex justify-between gap-4 py-2"><dt className="text-mute">{k}</dt><dd className="text-right font-medium">{v}</dd></div>)}
        </dl>
      </section>
    </main>
  )
}
