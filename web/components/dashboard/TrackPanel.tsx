'use client'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Marker } from 'react-map-gl/maplibre'
import { LIVE } from '@/lib/auth'
import { ago, clock, vehicleName } from '@/lib/format'
import { along, km, lengthM } from '@/lib/geo'
import { useApp } from '@/lib/store'
import { driverPost, isDriver, shareLocation, simulateDrive, spotOf, stopSharing, useTrack } from '@/lib/track'
import type { Connection } from '@/lib/types'
import { Icon } from './Icons'
import { Avatar } from './ui'

/** City traffic, for a rough arrival time. */
const METRES_PER_MIN = 25000 / 60
/** Closer than this counts as being there. */
const HERE = 80
/** Older than this, the position is called out as old. */
const STALE = 60000

/** A simulated drive sends a made-up position, so on the real site only the demo accounts can start one. */
const canSimulate = (email: string) => !LIVE || process.env.NODE_ENV === 'development' || email.endsWith('@saathchalo.test')

export function TrackButton({ room, className = '' }: { room: string; className?: string }) {
  const router = useRouter()
  return (
    <button type="button" className={`abtn ${className}`} onClick={() => { useApp.getState().set({ panel: { kind: 'track', id: room } }); router.push('/dashboard') }}>
      <Icon name="pin" className="size-4" />Track ride
    </button>
  )
}

/** Where the driver stops, in driving order. A rider only sees their own two. */
function stopsOf(conns: Connection[]) {
  const route = driverPost(conns[0]).route
  return conns.flatMap((c) => {
    const drive = isDriver(c)
    const rider = drive ? c.other.post : c.mine
    const meet = c.pickup ?? rider.from
    const { name } = c.other.person
    const start = along(route, meet)
    return [
      { id: `${c.id}-in`, text: drive ? `Pick up ${name}` : 'Your pickup', place: meet.label, at: start },
      { id: `${c.id}-out`, text: drive ? `Drop off ${name}` : 'Your stop', place: rider.to.label, at: Math.max(start, along(route, rider.to)) },
    ]
  }).sort((a, b) => a.at - b.at)
}

export function TrackPanel({ room }: { room: string }) {
  const all = useApp((s) => s.conns)
  const email = useApp((s) => s.profile.email)
  const { set, finish } = useApp.getState()
  const spots = useTrack((s) => s.spots)
  const sharing = useTrack((s) => s.sharing)
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 5000)
    return () => clearInterval(t)
  }, [])

  const conns = all.filter((c) => c.room === room && c.status === 'live')
  if (!conns.length) {
    const done = all.find((c) => c.room === room && c.status === 'done')
    return (
      <div className="space-y-4 p-5 pt-0">
        <p className="font-semibold">This ride has ended.</p>
        {done && <button type="button" className="abtn lime w-full" onClick={() => set({ panel: { kind: 'person', id: done.other.post.id } })}>Rate the ride</button>}
      </div>
    )
  }

  const lead = conns[0]
  const driving = isDriver(lead)
  const post = driverPost(lead)
  const names = conns.map((c) => c.other.person.name).join(', ')
  const spot = spotOf(spots, lead)
  const stops = stopsOf(conns)
  const total = lengthM(post.route) || 1
  const gone = spot ? along(post.route, spot) : 0
  const next = spot && stops.find((s) => s.at > gone + HERE)
  const left = next ? next.at - gone : 0
  const stale = !!spot && now - spot.at > STALE
  const sending = sharing?.room === room ? sharing : null

  return (
    <div className="flex min-h-0 grow flex-col short:min-h-max">
      <div className="scroll-slim min-h-0 grow space-y-5 overflow-y-auto px-4 pb-4">
        <div className="flex items-center gap-3">
          <div className="flex -space-x-3">{conns.map((c) => <Avatar key={c.id} name={c.other.person.name} />)}</div>
          <div className="min-w-0">
            <h2 className="truncate font-display text-lg leading-tight">{driving ? `Driving ${names}` : `${names} is driving`}</h2>
            <p className="text-sm text-mute">{vehicleName(post.vehicle)} · ride at {clock(lead.time)}</p>
          </div>
        </div>

        {!spot ? (
          <div>
            <p className="font-display text-2xl leading-tight">{driving ? 'Share your location' : 'No location yet'}</p>
            <p className="mt-1">{driving ? `So ${names} can see you coming. It stops when the ride ends.` : `You'll see ${names} on the map once they share their location.`}</p>
          </div>
        ) : (
          <>
            <div>
              {next ? (
                <>
                  <p className="font-display text-[40px] leading-none tracking-tight">{Math.max(1, Math.round(left / METRES_PER_MIN))} min</p>
                  <p className="mt-1.5 font-medium">{next.text}, {km(left)} away</p>
                </>
              ) : <p className="font-display text-[32px] leading-none tracking-tight">{driving ? "You've arrived" : "You're there"}</p>}
              <p className={`mt-1 text-sm ${stale ? 'font-semibold text-[#b62a10]' : 'text-mute'}`}>{stale ? `No new position. Last seen ${ago(spot.at)}.` : 'Updating live. Time is an estimate.'}</p>
            </div>
            <div aria-hidden className="relative mx-2 h-4">
              <span className="absolute inset-x-0 top-1/2 -translate-y-1/2 border-t-2 border-dashed border-ink" />
              <span className="absolute left-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full border border-ink bg-lime" style={{ width: `${(gone / total) * 100}%` }} />
              <span className="absolute top-0 size-4 -translate-x-1/2 rounded-full border-2 border-ink bg-lime" style={{ left: `${(gone / total) * 100}%` }} />
            </div>
          </>
        )}

        <ol className="card divide-y divide-ink/15 px-4">
          {stops.map((s) => {
            const passed = !!spot && s.at <= gone + HERE
            return (
              <li key={s.id} className="flex items-center gap-3 py-2.5">
                <span className={`grid size-5 shrink-0 place-items-center rounded-full border-[1.5px] border-ink ${passed ? 'bg-lime' : 'bg-white'}`}>{passed && <Icon name="check" className="size-3 [stroke-width:3.5]" />}</span>
                <span className="min-w-0">
                  <span className="block font-semibold">{s.text}{passed && <span className="sr-only">, reached</span>}</span>
                  {s.place && <span className="block truncate text-sm text-mute">{s.place}</span>}
                </span>
              </li>
            )
          })}
        </ol>
      </div>

      <div className="flex shrink-0 flex-wrap gap-2 border-t-[1.5px] border-ink p-4">
        {sending
          ? <button type="button" className="abtn w-full" onClick={stopSharing}>{sending.how === 'gps' ? 'Stop sharing my location' : 'Stop the simulation'}</button>
          : driving && <button type="button" className="abtn lime grow" onClick={() => shareLocation(room)}>Share my location</button>}
        {!sending && (driving ? canSimulate(email) : !LIVE) && <button type="button" className="abtn grow" onClick={() => simulateDrive(room, post.route)}>Simulate drive</button>}
        <button type="button" className="abtn grow" onClick={() => set({ panel: { kind: 'chat', id: room } })}>Open chat</button>
        <button type="button" className="abtn grow" onClick={() => finish(room)}>Finish ride</button>
      </div>
    </div>
  )
}

/** The drivers of your live rides, where they are now. */
export function DriverMarkers() {
  const conns = useApp((s) => s.conns)
  const spots = useTrack((s) => s.spots)
  // Riders on one trip share a room, and one car.
  const rides = new Map(conns.filter((c) => c.status === 'live').map((c) => [c.room, c]))
  return [...rides.values()].map((c) => {
    const spot = spotOf(spots, c)
    if (!spot) return null
    return (
      <Marker key={c.room} longitude={spot.lng} latitude={spot.lat} style={{ zIndex: 7 }}>
        <button
          type="button" aria-label={isDriver(c) ? 'Your ride. Open tracking.' : `${c.other.person.name}'s ride. Open tracking.`} className="relative grid size-14 place-items-center"
          onClick={(e) => { e.stopPropagation(); useApp.getState().set({ panel: { kind: 'track', id: c.room }, hover: null }) }}
        >
          <span className="ring-pulse absolute inset-0 rounded-full border-2 border-ink bg-lime/30" />
          <span className="relative grid size-10 place-items-center rounded-full border-2 border-ink bg-lime"><Icon name={driverPost(c).vehicle ?? 'car'} className="size-6" /></span>
        </button>
      </Marker>
    )
  })
}
