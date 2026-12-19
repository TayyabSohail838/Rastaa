import { useEffect } from 'react'
import { create } from 'zustand'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { LIVE, supabase } from './auth'
import { slice } from './geo'
import { useApp } from './store'
import type { Connection, DemoDrive, LatLng, Line } from './types'

// The driver's moving dot. The driver's phone sends it on the channel `ride:<room>` about once a second,
// and saves it every few seconds for anyone who opens the ride later. See docs/BACKEND.md, part 3.

export type Spot = LatLng & { at: number }
type Track = {
  /** Where each live ride's driver is, by room. */
  spots: Record<string, Spot>
  /** The ride this device is sending a position for. */
  sharing: { room: string; how: 'gps' | 'simulated' } | null
}
export const useTrack = create<Track>()(() => ({ spots: {}, sharing: null }))

const SEND_EVERY = 1000
const SAVE_EVERY = 5000
const STEP = 300
const STEPS = 130 // about 40 seconds for a whole route

export const isDriver = (c: Connection) => c.mine.mode === 'going'
export const driverPost = (c: Connection) => (isDriver(c) ? c.mine : c.other.post)

/** The newest position we know: the live one, or the one saved with the ride. */
export function spotOf(spots: Track['spots'], c: Connection): Spot | null {
  const live = spots[c.room]
  if (c.demoDrive && live) return live // worked out here many times a second
  const saved = c.driverLocation && { ...c.driverLocation, at: c.driverLocationAt ? Date.parse(c.driverLocationAt) : 0 }
  return saved && (!live || saved.at > live.at) ? saved : live ?? null
}

const put = (room: string, p: LatLng) => useTrack.setState((s) => ({ spots: { ...s.spots, [room]: { lat: p.lat, lng: p.lng, at: Date.now() } } }))

const channels = new Map<string, RealtimeChannel>()
let stopSending = () => {}
let sentAt = 0
let savedAt = 0

async function save(room: string, p: LatLng) {
  savedAt = Date.now()
  if (!LIVE) {
    const driverLocationAt = new Date().toISOString()
    useApp.setState((s) => ({ conns: s.conns.map((c) => (c.room === room && c.status === 'live' ? { ...c, driverLocation: { lat: p.lat, lng: p.lng }, driverLocationAt } : c)) }))
    return
  }
  const { error } = await supabase!.rpc('update_location', { p_room: room, p_lat: p.lat, p_lng: p.lng })
  if (error) console.warn('Location not saved', error)
}

function push(room: string, p: LatLng, last = false) {
  put(room, p)
  const now = Date.now()
  const channel = channels.get(room)
  if (channel?.state === 'joined' && (last || now - sentAt >= SEND_EVERY)) {
    sentAt = now
    void channel.send({ type: 'broadcast', event: 'location', payload: { lat: p.lat, lng: p.lng } })
  }
  if (last || now - savedAt >= SAVE_EVERY) void save(room, p)
}

/** Saves the latest position now. The backend checks it when a ride is finished, to award points. */
export async function saveLatest(room: string) {
  const { sharing, spots } = useTrack.getState()
  if (sharing?.room === room && spots[room]) await save(room, spots[room])
}

export function stopSharing() {
  stopSending()
  stopSending = () => {}
  useTrack.setState({ sharing: null })
}

function begin(room: string, how: 'gps' | 'simulated', stop: () => void) {
  stopSharing()
  sentAt = savedAt = 0
  stopSending = stop
  useTrack.setState({ sharing: { room, how } })
}

/** Sends this device's position until the ride ends or you stop it. */
export function shareLocation(room: string) {
  const { toast } = useApp.getState()
  if (!navigator.geolocation) return toast("This browser can't share your location")
  let id = 0
  begin(room, 'gps', () => navigator.geolocation.clearWatch(id))
  id = navigator.geolocation.watchPosition(
    ({ coords }) => push(room, { lat: coords.latitude, lng: coords.longitude }),
    (e) => {
      // A lost signal comes back by itself. A refused permission doesn't.
      if (e.code !== e.PERMISSION_DENIED) return
      stopSharing()
      toast('Allow location in your browser to share it')
    },
    { enableHighAccuracy: true, maximumAge: 2000 },
  )
}

const players = new Map<string, () => void>()

/** Drives a demo driver along their road, from where the backend says they are. */
function playDrive(room: string, route: Line, { elapsed, total }: DemoDrive) {
  if (route.length < 2 || !total) return
  const left = Date.now() - elapsed * 1000
  const step = () => {
    const t = Math.min(1, Math.max(0, (Date.now() - left) / 1000 / total))
    const [lng, lat] = t ? slice(route, 0, t).at(-1)! : route[0]
    put(room, { lat, lng })
    if (t === 1) clearInterval(timer)
  }
  const timer = setInterval(step, STEP)
  players.set(room, () => clearInterval(timer))
  step()
}

/** Walks the driver along their route, because nobody can really drive during a demo. */
export function simulateDrive(room: string, route: Line) {
  if (route.length < 2) return
  let i = 0
  const step = () => {
    const [lng, lat] = i ? slice(route, 0, i / STEPS).at(-1)! : route[0]
    const last = i++ >= STEPS
    push(room, { lat, lng }, last)
    if (last) stopSharing()
  }
  const t = setInterval(step, STEP)
  begin(room, 'simulated', () => clearInterval(t))
  step()
}

/** Keeps listening to your live rides, also while their panel is closed. */
export function useRideFeeds() {
  const rooms = useApp((s) => [...new Set(s.conns.filter((c) => c.status === 'live').map((c) => c.room))].sort().join())
  useEffect(() => {
    const now = rooms ? rooms.split(',') : []
    const { sharing, spots } = useTrack.getState()
    if (sharing && !now.includes(sharing.room)) stopSharing()
    if (Object.keys(spots).some((r) => !now.includes(r))) {
      useTrack.setState({ spots: Object.fromEntries(Object.entries(spots).filter(([r]) => now.includes(r))) })
    }
    if (!supabase) return
    for (const [room, channel] of channels) {
      if (now.includes(room)) continue
      channels.delete(room)
      void supabase.removeChannel(channel)
    }
    for (const room of now) {
      if (channels.has(room)) continue
      channels.set(room, supabase.channel(`ride:${room}`).on('broadcast', { event: 'location' }, ({ payload }) => {
        if (Number.isFinite(payload?.lat) && Number.isFinite(payload?.lng)) put(room, payload as LatLng)
      }).subscribe())
    }
  }, [rooms])
  const conns = useApp((s) => s.conns)
  useEffect(() => {
    const driving = conns.filter((c) => c.status === 'live' && c.demoDrive)
    for (const [room, stop] of players) if (!driving.some((c) => c.room === room)) { stop(); players.delete(room) }
    for (const c of driving) if (!players.has(c.room)) playDrive(c.room, driverPost(c).route, c.demoDrive!)
  }, [conns])
  useEffect(() => () => {
    for (const stop of players.values()) stop()
    players.clear()
    stopSharing()
    for (const channel of channels.values()) void supabase?.removeChannel(channel)
    channels.clear()
  }, [])
}
