'use client'
import { useState } from 'react'
import { motion } from 'motion/react'
import { areaOf, useAreas } from '@/lib/area'
import { clock, costTag, day, flexTag, seatTag, vehicleName } from '@/lib/format'
import { canStartNow, isSeated, sliderStart, useApp, useShown, useView, type Filter, type Sort } from '@/lib/store'
import type { Connection, Match, Other, Post } from '@/lib/types'
import { Icon } from './Icons'
import { TrackButton } from './TrackPanel'
import { Avatar, DemoTag, Lanes, Verified } from './ui'

const SORTS: [Sort, string][] = [['best', 'Best match'], ['soonest', 'Soonest'], ['closest', 'Closest pickup']]
const STATE: Partial<Record<Connection['status'], string>> = { sent: 'Waiting', received: 'Wants to ride', connected: 'Connected', scheduled: 'Scheduled', live: 'Today', declined: "Can't make it", done: 'Ride done' }

/** Opens the popup for a new post, starting from where you are. */
export const newPost = () => {
  const { mode, set } = useApp.getState()
  set({ draft: { mode } })
}

export function MatchCard({ other, score, pickup }: { other: Other; score?: number; pickup?: number }) {
  const { person, post } = other
  const areas = useAreas((s) => s.list)
  const center = useApp((s) => s.center)
  const hover = useApp((s) => s.hover)
  const conn = useApp((s) => s.conns.find((c) => c.other.post.id === post.id))
  const set = useApp((s) => s.set)
  const open = () => set({ panel: { kind: 'person', id: post.id }, hover: null })
  return (
    <article
      onPointerEnter={(e) => e.pointerType === 'mouse' && set({ hover: post.id })} onPointerLeave={(e) => e.pointerType === 'mouse' && set({ hover: null })}
      className={`rounded-[14px] border-[1.5px] border-ink p-3 transition-colors ${hover === post.id ? 'bg-paper' : 'bg-white'}`}
    >
      <div className="flex items-center gap-2.5">
        <Avatar name={person.name} />
        <div className="min-w-0 grow">
          <h3 className="flex items-center gap-1.5 font-semibold"><span className="truncate">{person.name}</span><Verified person={person} /><DemoTag person={person} /></h3>
          <p className="truncate text-sm text-mute">{areaOf(post.from, areas, center)} → {areaOf(post.to, areas, center)}</p>
        </div>
        {score !== undefined && (
          <span className="text-right" title="How much of the route and time you share">
            <span className="block font-display text-lg leading-none">{score}%</span>
            <span aria-hidden className="mt-1.5 block h-1.5 w-12 overflow-hidden rounded-full border border-ink"><span className="block h-full bg-lime" style={{ width: `${score}%` }} /></span>
          </span>
        )}
      </div>
      <div className="mt-3 flex items-end justify-between gap-2">
        <p className="tag !whitespace-normal leading-5">
          {clock(post.time)} {flexTag(post.flexMin)} · {post.vehicle ? `${vehicleName(post.vehicle)} · ` : ''}{seatTag(post)}<br />
          {costTag(post.prefs.cost)}{pickup !== undefined && ` · pickup ${pickup < 1000 ? `${Math.max(10, Math.round(pickup / 10) * 10)} m` : `${(pickup / 1000).toFixed(1)} km`}`}
        </p>
        <button type="button" onClick={open} aria-label={`${(conn && STATE[conn.status]) ?? 'Connect'}: ${person.name}`} className={`abtn sm ${conn ? '' : 'lime'}`}>{(conn && STATE[conn.status]) ?? 'Connect'}</button>
      </div>
    </article>
  )
}

function Chips() {
  const { filters, profile, mode, set } = useApp()
  const chips: [Filter, string, boolean][] = [
    ['women', 'Women only', profile.gender === 'female'], ['verified', 'Verified students', true], ['bike', 'Bike', mode === 'need'],
    ['car', 'Car', mode === 'need'], ['free', 'Free', true], ['split', 'Split fuel', true],
  ]
  return (
    <div className="no-bar -mx-4 flex shrink-0 gap-1.5 overflow-x-auto px-4 py-1" role="group" aria-label="Filters">
      {chips.filter((c) => c[2]).map(([id, label]) => (
        <button key={id} type="button" aria-pressed={filters.includes(id)} className="chip" onClick={() => set({ filters: filters.includes(id) ? filters.filter((f) => f !== id) : [...filters, id] })}>{label}</button>
      ))}
    </div>
  )
}

/** A ride you already agreed on, on top of the list. */
function MyRide({ group }: { group: Connection[] }) {
  const c = group[0]
  const names = group.map((x) => x.other.person.name).join(', ')
  const live = c.status === 'live'
  const track = live || canStartNow(group)
  return (
    <article className="rounded-[14px] border-[1.5px] border-ink bg-white p-3">
      <div className="flex items-center gap-2.5">
        <span className="flex -space-x-3">{group.map((x) => <Avatar key={x.id} name={x.other.person.name} />)}</span>
        <div className="min-w-0 grow">
          <h3 className="truncate font-semibold">{c.mine.mode === 'need' ? `${names} is driving you` : `You're driving ${names}`}</h3>
          <p className="text-sm text-mute">{live ? 'Ready to track' : c.status === 'scheduled' ? 'Confirmed by both' : 'Agree on a pickup, then confirm'} · {day(c.time)}, {clock(c.time)}</p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <TrackButton room={c.room} className="lime sm" />
        <button type="button" className={`abtn sm ${track ? '' : 'lime'}`} onClick={() => useApp.getState().set({ panel: { kind: 'chat', id: c.room }, hover: null })}>Open chat</button>
      </div>
    </article>
  )
}

const range = (list: Match[]) => {
  const t = list.map((m) => Date.parse(m.post.time)).sort()
  return t.length > 1 ? `${clock(t[0])}–${clock(t[t.length - 1])}` : clock(t[0])
}

function NoMatches({ mine, filtered }: { mine: Post; filtered: boolean }) {
  const { set, patchPost } = useApp.getState()
  const wider = ([15, 30, 60] as const).find((f) => f > mine.flexMin)
  return (
    <div className="py-2">
      <p className="font-semibold">{filtered ? 'Nobody fits these filters.' : "No one on your road yet. We'll ping you when someone matches."}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {filtered
          ? <button type="button" className="abtn lime sm" onClick={() => set({ filters: [], leavingBy: 180 })}>Clear filters</button>
          : (
            <>
              {wider && <button type="button" className="abtn lime sm" onClick={() => patchPost(mine.id, { flexMin: wider })}>Widen time to ±{wider}</button>}
              <button type="button" className="abtn sm" onClick={() => set({ draft: { ...mine, edit: mine.id, startAt: 3 } })}>Edit preferences</button>
            </>
          )}
      </div>
    </div>
  )
}

export function MatchesPanel() {
  const { location, mode, sort, filters, leavingBy, set } = useApp()
  const { mine, matches: all } = useView()
  const { matches, others } = useShown()
  const [open, setOpen] = useState(() => innerWidth >= 768 && innerHeight > 500)
  const asking = location === 'asking'
  const conns = useApp((s) => s.conns)
  const seated = conns.filter((c) => isSeated(c) && c.mine.mode === mode)
  const rides = [...new Set(seated.map((c) => c.room))].map((room) => seated.filter((c) => c.room === room))
  const list = (mine ? matches : others).filter((o) => !seated.some((c) => c.other.post.id === o.post.id))
  // Once you have a ride, that is what the panel is about.
  const riding = rides.length > 0 && (!mine || !list.length)
  const count = riding ? rides.length : list.length
  const title = riding ? (rides.length > 1 ? 'rides planned' : 'ride planned') : mine ? 'going your way' : mode === 'need' ? 'drivers nearby' : 'riders nearby'
  const sub = riding ? `${day(rides[0][0].time)} at ${clock(rides[0][0].time)}` : mine ? (matches.length ? `${day(mine.time)} · ${range(matches)}` : `${day(mine.time)} · ${clock(mine.time)} ${flexTag(mine.flexMin)}`) : 'Post your route to see who matches'

  return (
    <motion.section
      aria-label={mine ? 'Going your way' : 'People nearby'} initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25, ease: 'easeOut' }}
      className="float pointer-events-auto absolute z-20 flex flex-col max-md:z-[25] max-md:inset-x-0 max-md:bottom-[60px] max-md:rounded-b-none max-md:border-x-0 max-md:border-b-0 max-md:max-h-[calc(100dvh-134px)] md:bottom-3 md:left-[84px] md:max-h-[calc(100dvh-96px)] md:w-[350px] short:md:bottom-2 short:md:left-[76px] short:md:max-h-[calc(100dvh-76px)]"
    >
      <motion.button
        type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full shrink-0 touch-none items-center justify-between gap-3 px-4 pb-2 pt-3 text-left max-md:pt-5"
        onPanEnd={(_, info) => { if (Math.abs(info.offset.y) > 24) setOpen(info.offset.y < 0) }}
      >
        <span aria-hidden className="absolute left-1/2 top-2 h-1 w-10 -translate-x-1/2 rounded-full bg-grey md:hidden" />
        <span className="min-w-0">
          <span className="flex items-baseline gap-2 font-display text-xl leading-tight">{!asking && <span key={count} className="bump text-3xl">{count}</span>}{asking ? 'Finding you' : title}</span>
          <span className="block truncate text-sm text-mute">{asking ? 'Allow location to see who is near' : sub}</span>
        </span>
        <Icon name={open ? 'down' : 'up'} />
      </motion.button>

      {asking ? <div className="px-4 pb-3"><Lanes label="Finding people near you" /></div> : (
        <div className={`flex min-h-0 flex-col px-4 pb-4 short:overflow-y-auto ${open ? '' : 'md:hidden short:hidden'}`}>
          {!mine && (
            <div className="mb-3 flex items-center justify-between gap-3 rounded-xl bg-paper p-3">
              <p className="font-display text-lg leading-tight">Where are you headed?</p>
              <span className="flex gap-1.5">
                <button type="button" aria-label="Say your ride" title="Say your ride" className="abtn size-[34px] min-h-[34px] p-0" onClick={() => set({ voice: true })}><Icon name="mic" className="size-[18px]" /></button>
                <button type="button" className="abtn lime sm" onClick={newPost}>Set route</button>
              </span>
            </div>
          )}
          {rides.length > 0 && <div className="mb-3 space-y-2.5">{(open ? rides : rides.slice(0, 1)).map((g) => <MyRide key={g[0].room} group={g} />)}</div>}
          {open && (list.length > 0 || !riding) && (
            <>
              {mine && (
                <div role="radiogroup" aria-label="Sort by" className="mb-1 flex gap-4 text-sm">
                  {SORTS.map(([id, label]) => (
                    <button key={id} type="button" role="radio" aria-checked={sort === id} onClick={() => set({ sort: id })} className={`min-h-8 border-b-[3px] ${sort === id ? 'border-lime font-semibold' : 'border-transparent text-mute'}`}>{label}</button>
                  ))}
                </div>
              )}
              <Chips />
            </>
          )}
          {(list.length > 0 || !riding) && <div className={`scroll-slim -mx-1 mt-2 min-h-0 space-y-2.5 px-1 short:shrink-0 ${open ? 'max-h-[min(46vh,460px)] overflow-y-auto short:max-h-none short:overflow-visible' : ''}`}>
            {(open ? list : list.slice(0, rides.length ? 0 : 1)).map((o) => 'score' in o
              ? <MatchCard key={o.post.id} other={o} score={(o as Match).score} pickup={(o as Match).pickupM} />
              : <MatchCard key={o.post.id} other={o} />)}
            {!list.length && (mine ? <NoMatches mine={mine} filtered={all.length > 0} /> : (
              <div className="py-2">
                <p className="font-semibold">{filters.length > 0 || leavingBy < 180 ? 'Nobody fits these filters.' : "Nobody near you yet. Post your route and we'll ping you when someone matches."}</p>
                {(filters.length > 0 || leavingBy < 180) && <button type="button" className="abtn lime sm mt-3" onClick={() => set({ filters: [], leavingBy: 180 })}>Clear filters</button>}
              </div>
            ))}
          </div>}
        </div>
      )}
    </motion.section>
  )
}

/** Shows only people leaving before the chosen time. */
export function TimeSlider() {
  const leavingBy = useApp((s) => s.leavingBy)
  const set = useApp((s) => s.set)
  const start = useApp(sliderStart)
  const until = start + leavingBy * 60000
  const text = leavingBy >= 180 ? `Anyone until ${clock(until)}` : `Leaving by ${clock(until)}`
  return (
    <div className="float pointer-events-auto flex items-center gap-3 px-4 py-1.5">
      <span className="tag w-[136px] shrink-0">{text}</span>
      <input type="range" className="slider" min={0} max={180} step={5} value={leavingBy} aria-label="Show people leaving by" aria-valuetext={text} onChange={(e) => set({ leavingBy: Number(e.target.value) })} />
    </div>
  )
}
