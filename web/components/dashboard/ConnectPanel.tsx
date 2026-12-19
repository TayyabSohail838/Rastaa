'use client'
import { useMemo, useState, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { areaOf, useAreas } from '@/lib/area'
import { clock, costTag, day, flexTag, plural, seatTag, vehicleName } from '@/lib/format'
import { overlap } from '@/lib/geo'
import { findOther, isSeated, useApp, useView } from '@/lib/store'
import type { Connection, Other, Post } from '@/lib/types'
import { Icon } from './Icons'
import { newPost } from './MatchesPanel'
import { TrackButton } from './TrackPanel'
import { Avatar, DemoTag, RouteSketch, Verified } from './ui'

const TAGS = { up: ['On time', 'Good company', 'Safe driving'], down: ['Late', 'No-show', 'Unsafe'] }

export function Rate({ conn }: { conn: Connection }) {
  const rate = useApp((s) => s.rate)
  const [up, setUp] = useState<boolean | null>(null)
  const [tags, setTags] = useState<string[]>([])
  if (conn.rating) return <p className="font-medium">You rated this ride {conn.rating.up ? '👍' : '👎'}{conn.rating.tags.length > 0 && ` · ${conn.rating.tags.join(', ')}`}</p>
  return (
    <div>
      <p className="font-semibold">How was the ride with {conn.other.person.name}?</p>
      <div className="mt-2 flex gap-2">
        {([true, false] as const).map((v) => (
          <button key={String(v)} type="button" aria-pressed={up === v} aria-label={v ? 'Good ride' : 'Bad ride'} className="chip min-h-11 px-5 text-xl" onClick={() => { setUp(v); setTags([]) }}>{v ? '👍' : '👎'}</button>
        ))}
      </div>
      {up !== null && (
        <>
          <div className="mt-3 flex flex-wrap gap-2">
            {TAGS[up ? 'up' : 'down'].map((t) => (
              <button key={t} type="button" aria-pressed={tags.includes(t)} className="chip" onClick={() => setTags(tags.includes(t) ? tags.filter((x) => x !== t) : [...tags, t])}>{t}</button>
            ))}
          </div>
          <button type="button" className="abtn lime mt-3 w-full" onClick={() => rate(conn.id, up, tags)}>Send rating</button>
        </>
      )}
    </div>
  )
}

/** Opens the popup filled in from an earlier ride, for the same time on the next day it fits. */
export function rideAgain(c: Connection) {
  const { mine, other } = c
  const next = new Date(c.time)
  while (next.getTime() < Date.now() + 10 * 60000) next.setDate(next.getDate() + 1)
  useApp.getState().set({
    panel: null,
    draft: { mode: mine.mode, from: mine.from, to: mine.to, time: next.toISOString(), flexMin: mine.flexMin, seats: mine.seats, vehicle: mine.vehicle, prefs: mine.prefs, direct: { id: other.person.id, name: other.person.name }, startAt: 4 },
  })
}

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex justify-between gap-4 border-b border-ink/15 py-2 last:border-0"><dt className="text-mute">{label}</dt><dd className="text-right font-medium">{children}</dd></div>
)

function Plan({ other, unlocked }: { other: Other; unlocked: boolean }) {
  const { post, person } = other
  const who = post.prefs.gender === 'women' ? 'Women only' : post.prefs.gender === 'men' ? 'Men only' : 'Anyone'
  return (
    <div className="flex flex-col">
      <span className="folder-tab tag">{unlocked ? `${person.name}'s plan` : 'Locked'}</span>
      <div className="card relative min-h-[132px] overflow-hidden px-4 py-2">
        {/* The private part is only put on the page once you are connected. */}
        {unlocked && (
          <dl>
            <Row label="Starts">{post.from.label || `${post.from.lat.toFixed(4)}, ${post.from.lng.toFixed(4)}`}</Row>
            <Row label="Rides with">{who}</Row>
            <Row label="Cost">{costTag(post.prefs.cost)}</Row>
            {post.notes && <Row label="Note">{post.notes}</Row>}
          </dl>
        )}
        <motion.div
          initial={false} animate={unlocked ? { y: '-102%' } : { y: 0 }} transition={{ duration: 0.5, ease: 'easeOut' }} aria-hidden={unlocked}
          className="absolute inset-0 flex items-center gap-3 border-b-[1.5px] border-ink bg-paper px-4"
        >
          <Icon name="lock" className="size-6" />
          <p>Exact pickup, notes and chat open when you both accept.</p>
        </motion.div>
      </div>
    </div>
  )
}

function Actions({ other, conn, mine }: { other: Other; conn?: Connection; mine: Post | null }) {
  const { connect, cancel, answer, set, finish, arrive } = useApp.getState()
  const { name } = other.person
  const chat = conn && <button type="button" className="abtn lime grow" onClick={() => set({ panel: { kind: 'chat', id: conn.room } })}>Open chat</button>
  if (!conn) {
    return mine
      ? <button type="button" className="abtn lime w-full" onClick={() => connect(other)}>Connect</button>
      : <div className="w-full"><button type="button" className="abtn lime w-full" onClick={newPost}>Set your route first</button><p className="mt-2 text-sm text-mute">{name} needs to see where you&apos;re going before accepting.</p></div>
  }
  switch (conn.status) {
    case 'sent':
      return <div className="w-full"><p role="status" className="mb-1 font-semibold">Waiting for {name}…</p><div className="lane mb-3" /><button type="button" className="abtn w-full" onClick={() => cancel(conn.id)}>Cancel request</button></div>
    case 'received':
      return <div className="w-full"><p className="mb-2 font-semibold">{name} wants to ride with you.</p><div className="flex gap-2"><button type="button" className="abtn grow" onClick={() => answer(conn.id, false)}>Decline</button><button type="button" className="abtn lime grow" onClick={() => answer(conn.id, true)}>Accept</button></div></div>
    case 'declined':
      return <div className="w-full"><p className="mb-2 font-semibold">This one didn&apos;t work out.</p><button type="button" className="abtn w-full" onClick={() => set({ panel: null })}>See who else is going</button></div>
    case 'live':
      return (
        <div className="flex w-full flex-wrap gap-2">
          <TrackButton room={conn.room} className="w-full" />
          <button type="button" aria-pressed={conn.arrival === 'here'} className="chip min-h-11 grow" onClick={() => arrive(conn.room, 'here')}>I&apos;m here</button>
          <button type="button" aria-pressed={conn.arrival === 'late'} className="chip min-h-11 grow" onClick={() => arrive(conn.room, 'late')}>Running late</button>
          {chat}
          <button type="button" className="abtn grow" onClick={() => finish(conn.room)}>Finish ride</button>
        </div>
      )
    case 'done':
      return <div className="w-full space-y-4"><Rate conn={conn} /><button type="button" className="abtn w-full" onClick={() => rideAgain(conn)}>Ride again</button></div>
    default:
      return <div className="flex w-full flex-wrap gap-2"><TrackButton room={conn.room} className="w-full" />{chat}</div>
  }
}

export function ConnectPanel({ id }: { id: string }) {
  const other = useApp((s) => findOther(s, id))
  const conn = useApp((s) => s.conns.find((c) => c.other.post.id === id))
  const center = useApp((s) => s.center)
  const areas = useAreas((s) => s.list)
  const { mine: active, matches } = useView()
  const mine = conn?.mine ?? active
  const match = matches.find((m) => m.post.id === id)
  const shared = useMemo(() => {
    if (!mine || !other) return []
    return (mine.mode === 'need' ? overlap(mine.route, other.post.route) : overlap(other.post.route, mine.route)).line
  }, [mine, other])
  if (!other) return <p className="p-5 font-semibold">This post is no longer on the map.</p>
  const { person, post } = other
  const unlocked = !!conn && (isSeated(conn) || conn.status === 'done')

  return (
    <div className="flex min-h-0 grow flex-col short:min-h-max">
      <div className="scroll-slim min-h-0 grow space-y-4 overflow-y-auto px-4 pb-4">
        <div className="flex items-center gap-3">
          <Avatar name={person.name} className="size-14 text-2xl" />
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 font-display text-2xl leading-tight">{person.name}<Verified person={person} /><DemoTag person={person} /></h2>
            <p className="text-sm text-mute">{person.uni ?? (person.verified ? 'Verified' : 'Not verified yet')} · {plural(person.rides, 'ride')} · {person.thumbsUp == null ? 'no ratings yet' : `👍 ${person.thumbsUp}%`}</p>
          </div>
          {match && <span className="ml-auto font-display text-2xl">{match.score}%</span>}
        </div>
        <p>{person.bio}</p>
        <div>
          <RouteSketch mine={mine?.route ?? []} theirs={post.route} shared={shared} />
          <p className="mt-2 font-medium">{areaOf(post.from, areas, center)} → {areaOf(post.to, areas, center)}</p>
          {match && <p className="text-sm text-mute">You share {match.overlapKm.toFixed(1)} km, {match.timeGapMin ? `${match.timeGapMin} min apart` : 'at the same time'}.</p>}
        </div>
        <p className="tag !whitespace-normal leading-6">{day(conn?.time ?? post.time)} {clock(conn?.time ?? post.time)} {flexTag(post.flexMin)} · {post.vehicle ? `${vehicleName(post.vehicle)} · ` : ''}{seatTag(post)} · {costTag(post.prefs.cost)}</p>
        <Plan other={other} unlocked={unlocked} />
      </div>
      <div className="flex shrink-0 flex-wrap gap-2 border-t-[1.5px] border-ink p-4"><Actions other={other} conn={conn} mine={mine} /></div>
    </div>
  )
}
