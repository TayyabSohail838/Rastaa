import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import { LIVE } from './auth'
import { clock } from './format'
import { allowed, findMatches } from './match'
import { alongRoute, nearby, pastRides, PEOPLE, replyTo, sameRoute } from './mock'
import { FALLBACK } from './places'
import { savings } from './savings'
import type { Connection, LatLng, Match, Message, Mode, Notice, Other, PanelRef, Place, Post, Prefs, Profile } from './types'

export type Sort = 'best' | 'soonest' | 'closest'
export type Filter = 'women' | 'verified' | 'bike' | 'car' | 'free' | 'split'
/** What the post popup opens with. */
export type Draft = Partial<Pick<Post, 'from' | 'to' | 'time' | 'flexMin' | 'repeatDays' | 'vehicle' | 'seats' | 'prefs' | 'notes'>> & {
  mode: Mode
  edit?: string
  /** Ride again: ask this person directly and skip matching. */
  direct?: { id: string; name: string }
  startAt?: number
  /** Filled in from a sentence: what was said, who read it, and what is still missing. */
  said?: { text: string; ai: boolean; from: string; to: string; missing: string }
}
export type NewPost = Omit<Post, 'id' | 'userId' | 'status'>

type Saved = {
  mode: Mode
  posts: Post[]
  active: Record<Mode, string | null>
  conns: Connection[]
  messages: Message[]
  notices: Notice[]
  blocked: { id: string; name: string }[]
  profile: Profile
  seeded: boolean
}
type Live = {
  bootAt: number
  now: number
  center: LatLng
  location: 'asking' | 'ok' | 'denied'
  /** People already showing on a fresh post. The rest arrive a little later. */
  arrived: Record<string, number>
  fresh: string | null
  filters: Filter[]
  sort: Sort
  leavingBy: number // minutes on the time slider
  hover: string | null
  panel: PanelRef | null
  draft: Draft | null
  /** The box where you say or type your ride in one sentence. */
  voice: boolean
  picking: string | null // chat room waiting for a pickup point
  toasts: Notice[]
  fly: (LatLng & { zoom?: number }) | null
  found: Place | null
  /** People from the backend, for this mode and post. Null in the demo, where `mock.ts` makes them up. */
  remote: { mode: Mode; mine: string | null; others: Other[]; matches: Match[] } | null
}
type Actions = {
  set: (s: Partial<Live & Saved>) => void
  setProfile: (p: Partial<Profile>) => void
  setCenter: (c: LatLng, location: Live['location']) => void
  toast: (text: string, kind?: Notice['kind'], open?: PanelRef) => void
  publish: (p: NewPost, opts: { edit?: string; direct?: string }) => void | Promise<boolean>
  patchPost: (id: string, p: Partial<Post>) => void
  deletePost: (id: string) => void
  showPost: (id: string) => void
  connect: (other: Other) => void
  cancel: (id: string) => void
  answer: (id: string, yes: boolean) => void
  /** Resolves to false when the message didn't go out. */
  send: (room: string, text: string) => void | Promise<boolean>
  setPickup: (room: string, place: Place) => void
  setTime: (room: string, time: string) => void
  confirm: (room: string) => void
  arrive: (room: string, arrival: 'here' | 'late') => void
  finish: (room: string) => void
  /** Starts a ride with a demo person now. Quiet when it only tries. */
  startDemo: (room: string, quiet?: boolean) => Promise<boolean>
  rate: (id: string, up: boolean, tags: string[]) => void
  block: (id: string, name: string) => void
  unblock: (id: string) => void
  report: (id: string, reason: string) => void
  /** All of them when no ids are given. */
  readNotices: (ids?: string[]) => void
  tick: () => void
  resume: () => void
  reset: () => void
}
export type App = Saved & Live & Actions

export const DEFAULT_PREFS: Prefs = { gender: 'any', verifiedOnly: false, cost: { type: 'split' } }
const EMPTY: Saved = {
  mode: 'need', posts: [], active: { need: null, going: null }, conns: [], messages: [], notices: [], blocked: [], seeded: false,
  profile: {
    name: '', gender: null, bio: '', email: '', emailStatus: 'none', uni: '', phone: '', phoneStatus: 'none',
    prefs: DEFAULT_PREFS, places: [], emergency: { name: '', phone: '' },
  },
}

/** Shown when a ride is finished. */
export const savedText = (km: number, pkr: number, points: number) =>
  `You shared ${km} km and saved about Rs ${pkr} of fuel${points ? `. You earned ${points} points` : ''}`

let n = 0
const uid = () => `${Date.now().toString(36)}${(++n).toString(36)}`
const OPEN = ['sent', 'received', 'connected', 'scheduled', 'live']
const SEATED = ['connected', 'scheduled', 'live']
const START_WITH = 5
/** A ride nobody finished is closed this long after it started. */
const CLOSE_AFTER = 120

export const useApp = create<App>()(
  persist(
    (set, get) => {
      // Demo timers. `later` drops anything still waiting when you log out.
      let session = 0
      const later = (ms: number, fn: () => void) => {
        const s = session
        setTimeout(() => s === session && fn(), ms)
      }
      const patch = (ids: (c: Connection) => boolean, p: Partial<Connection>) => set((s) => ({ conns: s.conns.map((c) => (ids(c) ? { ...c, ...p } : c)) }))
      const say = (m: Omit<Message, 'id' | 'at'>) => set((s) => ({ messages: [...s.messages, { ...m, id: uid(), at: Date.now() }] }))
      const notify = (kind: Notice['kind'], text: string, open?: PanelRef) => {
        const p = get().panel
        const looking = !!open && p?.kind === open.kind && p.id === open.id
        if (looking && open.kind === 'chat') return // the chat itself shows it
        const note: Notice = { id: uid(), at: Date.now(), kind, text, open, read: false }
        set((s) => ({ notices: [note, ...s.notices].slice(0, 40) }))
        if (!looking) get().toast(text, kind, open)
      }
      /** Ends these rides and asks you to rate each person. */
      const close = (done: Connection[]) => {
        patch((c) => done.some((d) => d.id === c.id), { status: 'done', theirs: 'up' })
        // A one-time post has done its job. Repeating ones stay up for the next day.
        set((s) => ({ posts: s.posts.map((p) => (!p.repeatDays?.length && done.some((c) => c.mine.id === p.id) ? { ...p, status: 'expired' } : p)) }))
        for (const c of done) notify('rate', `How was the ride with ${c.other.person.name}?`, { kind: 'person', id: c.other.post.id })
      }
      const seatsLeft = (p: Post) => p.seats - get().conns.filter((c) => c.mine.id === p.id && SEATED.includes(c.status)).length
      const theyReply = (room: string, text: string, ms = 1600) => later(ms, () => {
        const who = get().conns.find((c) => c.room === room && SEATED.includes(c.status))
        if (!who) return
        say({ room, from: who.other.person.id, text })
        notify('message', `${who.other.person.name}: ${text}`, { kind: 'chat', id: room })
      })
      const opened = (c: Connection) => {
        patch((x) => x.id === c.id, { status: 'connected' })
        say({ room: c.room, from: 'system', text: `You and ${c.other.person.name} are connected` })
      }
      const theyAnswer = (id: string) => later(3500, () => {
        const c = get().conns.find((x) => x.id === id)
        if (c?.status !== 'sent') return
        const { name, id: who } = c.other.person
        // One person always says no, so that state can be seen too.
        if (who === 'usman' || (c.mine.mode === 'going' && seatsLeft(c.mine) < 1)) {
          patch((x) => x.id === id, { status: 'declined' })
          return notify('request', `${name} can't make it this time`, { kind: 'person', id: c.other.post.id })
        }
        opened(c)
        notify('accepted', `${name} accepted. You can chat now.`, { kind: 'chat', id: c.room })
        theyReply(c.room, 'Hey! Where should we meet?', 2200)
      })
      const join = (mine: Post, other: Other, status: 'sent' | 'received') => {
        const id = uid()
        const c: Connection = { id, room: mine.mode === 'going' ? mine.id : id, mine, other, status, time: mine.mode === 'need' ? other.post.time : mine.time }
        set((s) => ({ conns: [c, ...s.conns.filter((x) => x.other.post.id !== other.post.id)] }))
        if (status === 'sent') theyAnswer(id)
        return c
      }

      return {
        ...EMPTY,
        bootAt: Date.now(), now: Date.now(), center: FALLBACK, location: 'asking', arrived: {}, fresh: null,
        filters: [], sort: 'best', leavingBy: 180, hover: null, panel: null, draft: null, voice: false, picking: null, toasts: [], fly: null, found: null, remote: null,

        set: (s) => set(s),
        setProfile: (p) => set((s) => ({ profile: { ...s.profile, ...p } })),
        setCenter: (center, location) => set((s) => ({
          center, location,
          ...(s.seeded || location === 'asking' ? {} : { seeded: true, conns: [...s.conns, ...pastRides(center, Date.now())] }),
        })),
        toast: (text, kind = 'message', open) => {
          const id = uid()
          set((s) => ({ toasts: [...s.toasts, { id, at: Date.now(), kind, text, open, read: false }].slice(-3) }))
          later(4000, () => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })))
        },

        publish: (p, { edit, direct }) => {
          const id = edit ?? uid()
          const post: Post = { ...p, id, userId: 'me', status: 'live' }
          set((s) => ({
            posts: edit ? s.posts.map((x) => (x.id === edit ? post : x)) : [post, ...s.posts],
            mode: post.mode, active: { ...s.active, [post.mode]: id }, draft: null, fresh: id, panel: null, found: null, leavingBy: 180, filters: [],
            arrived: { ...s.arrived, [id]: START_WITH },
            // People you already talk to see the edited post too. A time you agreed on stays as it is.
            conns: s.conns.map((c) => (c.mine.id !== edit || c.status === 'done' ? c : { ...c, mine: post, time: post.mode === 'going' && !SEATED.includes(c.status) ? post.time : c.time })),
          }))
          if (direct) {
            const c = join(post, sameRoute(post, direct), 'sent')
            set({ panel: { kind: 'person', id: c.other.post.id } })
            return
          }
          later(9000, () => {
            const before = new Set(getView(get()).matches.map((m) => m.post.id))
            set((s) => ({ arrived: { ...s.arrived, [id]: 99 } }))
            if (get().active[post.mode] !== id) return
            for (const m of getView(get()).matches) if (!before.has(m.post.id)) notify('match', `${m.person.name} is going your way`, { kind: 'person', id: m.post.id })
          })
          later(16000, () => {
            const mine = get().posts.find((x) => x.id === id)
            if (mine?.status !== 'live' || get().mode !== mine.mode || seatsLeft(mine) < 1) return
            const s = get()
            const m = getView(s).matches.find((x) => !s.conns.some((c) => c.other.post.id === x.post.id) && x.person.id !== 'usman')
            if (!m || s.active[mine.mode] !== id) return
            join(mine, { person: m.person, post: m.post }, 'received')
            notify('request', `${m.person.name} wants to ride with you`, { kind: 'person', id: m.post.id })
          })
        },
        patchPost: (id, p) => set((s) => ({ posts: s.posts.map((x) => (x.id === id ? { ...x, ...p } : x)) })),
        deletePost: (id) => set((s) => ({
          posts: s.posts.filter((x) => x.id !== id),
          conns: s.conns.filter((c) => c.mine.id !== id || !['sent', 'received', 'declined'].includes(c.status)),
        })),
        showPost: (id) => set((s) => {
          const p = s.posts.find((x) => x.id === id)
          return p ? { mode: p.mode, active: { ...s.active, [p.mode]: id }, fly: { ...p.from, zoom: 13 } } : {}
        }),

        connect: (other) => {
          const mine = getView(get()).mine
          if (!mine) return
          if (mine.mode === 'going' && seatsLeft(mine) < 1) return get().toast('All your seats are taken on this trip')
          join(mine, other, 'sent')
        },
        cancel: (id) => set((s) => ({ conns: s.conns.filter((c) => c.id !== id) })),
        answer: (id, yes) => {
          const c = get().conns.find((x) => x.id === id)
          if (c?.status !== 'received') return
          if (!yes) return patch((x) => x.id === id, { status: 'declined' })
          if (c.mine.mode === 'going' && seatsLeft(c.mine) < 1) return get().toast('All your seats are taken on this trip')
          opened(c)
          theyReply(c.room, 'Thanks! Where should we meet?', 2200)
        },

        send: (room, text) => {
          say({ room, from: 'me', text })
          theyReply(room, replyTo(text))
        },
        setPickup: (room, place) => {
          patch((c) => c.room === room && SEATED.includes(c.status), { pickup: place })
          set({ picking: null, panel: { kind: 'chat', id: room } })
          say({ room, from: 'me', text: place.label, kind: 'pickup', place })
          theyReply(room, 'That spot works for me.')
        },
        setTime: (room, time) => {
          patch((c) => c.room === room && SEATED.includes(c.status), { time, started: false })
          say({ room, from: 'system', text: `You moved the ride to ${clock(time)}` })
          theyReply(room, 'New time is fine.')
        },
        confirm: (room) => {
          patch((c) => c.room === room && c.status === 'connected', { youConfirmed: true })
          say({ room, from: 'me', text: 'Confirm this ride?', kind: 'confirm' })
          later(2400, () => {
            const people = get().conns.filter((c) => c.room === room && c.status === 'connected' && c.youConfirmed)
            if (!people.length) return
            patch((c) => people.some((p) => p.id === c.id), { status: 'scheduled' })
            const names = people.map((c) => c.other.person.name).join(' and ')
            say({ room, from: 'system', text: `${names} confirmed. See you at ${clock(people[0].time)}.` })
            notify('accepted', `${names} confirmed the ride`, { kind: 'chat', id: room })
            get().tick()
          })
        },
        arrive: (room, arrival) => {
          patch((c) => c.room === room && c.status === 'live', { arrival })
          get().send(room, arrival === 'here' ? "I'm here" : 'Running late, sorry')
        },
        startDemo: async () => false, // only the backend has demo drivers who move
        finish: (room) => {
          const done = get().conns.filter((c) => c.room === room && c.status === 'live')
          if (!done.length) return
          set({ panel: { kind: 'person', id: done[0].other.post.id } })
          close(done)
          const sum = savings(done)
          if (sum.pkr_saved > 0) get().toast(savedText(sum.km_shared, sum.pkr_saved, sum.points), 'accepted')
        },
        rate: (id, up, tags) => {
          patch((c) => c.id === id, { rating: { up, tags } })
          const post = get().conns.find((c) => c.id === id)?.other.post.id
          set((s) => ({ notices: s.notices.map((x) => (x.kind === 'rate' && x.open?.id === post ? { ...x, read: true } : x)) }))
        },
        block: (id, name) => {
          set((s) => ({
            blocked: [...s.blocked.filter((b) => b.id !== id), { id, name }],
            conns: s.conns.filter((c) => c.other.person.id !== id || c.status === 'done'),
            panel: null, hover: null,
          }))
          get().toast(`${name} is blocked`)
        },
        unblock: (id) => set((s) => ({ blocked: s.blocked.filter((b) => b.id !== id) })),
        report: () => get().toast("Noted. This is a demo, so reports aren't sent to anyone yet."),
        readNotices: (ids) => set((s) => ({ notices: s.notices.map((x) => (!ids || ids.includes(x.id) ? { ...x, read: true } : x)) })),

        tick: () => {
          const now = Date.now()
          set((s) => ({
            now,
            posts: s.posts.map((p) => {
              const end = Date.parse(p.time) + (p.flexMin + 10) * 60000
              if (p.status === 'expired' || end > now) return p
              if (!p.repeatDays?.length) return { ...p, status: 'expired' }
              const next = new Date(p.time)
              do next.setDate(next.getDate() + 1)
              while (next.getTime() < now || !p.repeatDays.includes(next.getDay()))
              return { ...p, time: next.toISOString() }
            }),
          }))
          const told = new Set<string>()
          for (const c of get().conns) {
            const left = (Date.parse(c.time) - now) / 60000
            const open = { kind: 'chat', id: c.room } as const
            const running = c.status === 'scheduled' || c.status === 'live'
            if (!running || left > 45) continue
            if (left <= -CLOSE_AFTER) { close([c]); continue }
            const starts = left <= 0 && !c.started
            if (c.status === 'live' && !starts) continue
            patch((x) => x.id === c.id, { status: 'live', started: left <= 0 })
            if (!told.has(c.room)) notify(starts ? 'starting' : 'reminder', starts ? `Your ride with ${c.other.person.name} is starting` : `Your ride with ${c.other.person.name} is at ${clock(c.time)}`, open)
            told.add(c.room)
          }
        },
        resume: () => {
          for (const c of get().conns) if (c.status === 'sent') theyAnswer(c.id)
          get().tick()
        },
        reset: () => {
          session++
          set({ ...EMPTY, arrived: {}, panel: null, draft: null, voice: false, picking: null, toasts: [], filters: [], found: null, remote: null })
        },
      }
    },
    {
      name: 'rastaa-demo',
      version: 2,
      // Version 1 gave old rides the same post id as people on the map now, so Connect opened the old ride.
      migrate: (old) => {
        const s = old as Saved
        return { ...s, conns: s.conns.map((c) => (c.id.startsWith('past-') ? { ...c, theirs: 'up', other: { ...c.other, post: { ...c.other.post, id: c.id } } } : c)) }
      },
      storage: createJSONStorage(() => (LIVE ? { getItem: () => null, setItem: () => {}, removeItem: () => {} } : localStorage)),
      skipHydration: true,
      partialize: ({ mode, posts, active, conns, messages, notices, blocked, profile, seeded }): Saved => ({ mode, posts, active, conns, messages, notices, blocked, profile, seeded }),
    },
  ),
)

/** Remembers the last answer until one of the inputs changes, so it is safe as a store selector. */
const memo = <A extends unknown[], R>(inputs: (s: App) => A, work: (...a: A) => R) => {
  let last: A | undefined
  let out: R
  return (s: App) => {
    const now = inputs(s)
    if (!last || now.some((v, i) => v !== last![i])) { last = now; out = work(...now) }
    return out
  }
}

/** Your active post, everyone you may see, and who of them matches. */
export const getView = memo(
  (s) => [s.mode, s.posts, s.active, s.center, s.profile, s.blocked, s.arrived, s.bootAt, s.remote] as const as [App['mode'], App['posts'], App['active'], App['center'], App['profile'], App['blocked'], App['arrived'], number, App['remote']],
  (mode, posts, active, center, profile, blocked, arrived, bootAt, remote) => {
    const usable = posts.filter((p) => p.mode === mode && p.status === 'live')
    const mine = usable.find((p) => p.id === active[mode]) ?? usable[0] ?? null
    // The backend already decided who you may see and who matches.
    if (remote) return { mine, others: remote.mode === mode ? remote.others : [], matches: remote.mode === mode && remote.mine === (mine?.id ?? null) ? remote.matches : [] }
    const along = mine ? alongRoute(mine).slice(0, arrived[mine.id] ?? 99) : []
    const used = new Set(along.map((o) => o.person.id))
    const others = [...along, ...nearby(center, mode, bootAt).filter((o) => !used.has(o.person.id))]
      .map((o) => (o.person.uni === PEOPLE[0].uni && profile.uni ? { ...o, person: { ...o.person, uni: profile.uni } } : o))
      .filter((o) => !blocked.some((b) => b.id === o.person.id) && allowed(o, profile))
    const matches: Match[] = mine ? findMatches(mine, others, profile) : []
    return { mine, others, matches }
  },
)

/** Where the time slider starts: now, or just before your ride when that is later. */
export const sliderStart = (s: App) => {
  const mine = getView(s).mine
  const t = mine ? Date.parse(mine.time) : 0
  return t > s.bootAt + 150 * 60000 ? t - 90 * 60000 : s.bootAt
}

/** The same people after the filter chips, the time slider and the sort order. */
export const getShown = memo(
  (s) => [getView(s), s.filters, s.sort, s.leavingBy, sliderStart(s)] as [ReturnType<typeof getView>, Filter[], Sort, number, number],
  ({ others, matches }, filters, sort, leavingBy, start) => {
    const has = (a: Filter, b: Filter, ok: (f: Filter) => boolean) => !(filters.includes(a) || filters.includes(b)) || [a, b].some((f) => filters.includes(f) && ok(f))
    const keep = ({ person, post }: Other) =>
      (leavingBy >= 180 || Date.parse(post.time) <= start + leavingBy * 60000) &&
      (!filters.includes('women') || person.gender === 'female') &&
      (!filters.includes('verified') || (person.verified && !!person.uni)) &&
      has('bike', 'car', (f) => post.vehicle === f) &&
      has('free', 'split', (f) => post.prefs.cost.type === f)
    const order: Record<Sort, (a: Match, b: Match) => number> = {
      best: (a, b) => b.score - a.score,
      soonest: (a, b) => Date.parse(a.post.time) - Date.parse(b.post.time),
      closest: (a, b) => a.pickupM - b.pickupM,
    }
    return { others: others.filter(keep), matches: matches.filter(keep).sort(order[sort]) }
  },
)

export const useView = () => useApp(getView)
export const useShown = () => useApp(getShown)

/** A confirmed ride with a demo person doesn't have to wait for its time. */
export const canStartNow = (conns: Connection[]) => LIVE && conns.length > 0 && conns.every((c) => c.status === 'scheduled' && !!c.other.person.demo)

/** Looks a person's post up by id: on the map now, or kept with a connection. */
export const findOther = (s: App, postId: string): Other | undefined =>
  s.conns.find((c) => c.other.post.id === postId)?.other ?? getView(s).others.find((o) => o.post.id === postId)

export const isOpen = (c: Connection) => OPEN.includes(c.status)
export const isSeated = (c: Connection) => SEATED.includes(c.status)
