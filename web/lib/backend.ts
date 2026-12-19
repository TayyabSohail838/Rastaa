import { supabase } from './auth'
import { PEOPLE } from './mock'
import { savings } from './savings'
import { savedText, useApp, type App, type NewPost } from './store'
import { saveLatest } from './track'
import type { Community, Connection, Impact, Leader, Match, Message, Notice, Other, Post, Profile, SharedRide } from './types'

// The real data behind the dashboard. `startLive` swaps the demo actions in `store.ts` for calls to
// Supabase. Every function is described in docs/BACKEND.md.

type Fail = { message: string; code?: string }
const problem = (e: unknown) => {
  const { message = '', code } = (e ?? {}) as Partial<Fail>
  if (code === 'P0001') return message // raised by our own functions, written for people
  if (/fetch|network/i.test(message)) return "We couldn't reach the server. Check your connection and try again."
  console.error(e)
  return 'Something went wrong. Please try again.'
}

async function rpc<T = void>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase!.rpc(name, args)
  if (error) throw error
  return data as T
}

/** Keeps the old object wherever nothing changed, so a refresh doesn't redraw the map. */
function reuse<T>(old: unknown, next: T): T {
  if (old === next || typeof old !== 'object' || typeof next !== 'object' || !old || !next || Array.isArray(old) !== Array.isArray(next)) return next
  if (Array.isArray(next)) {
    const before = old as unknown[]
    const byId = new Map(before.flatMap((x) => (x && typeof x === 'object' && 'id' in x ? [[x.id, x] as const] : [])))
    const out = next.map((x, i) => reuse(x && typeof x === 'object' && 'id' in x ? byId.get(x.id) : before[i], x))
    return (out.length === before.length && out.every((x, i) => x === before[i]) ? before : out) as T
  }
  const a = old as Record<string, unknown>
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(next)) out[k] = reuse(a[k], v)
  const keys = Object.keys(out)
  return (keys.length === Object.keys(a).length && keys.every((k) => k in a && out[k] === a[k]) ? old : out) as T
}

/** Runs one refresh at a time. Asking again while it is busy waits for a fresh one. */
const solo = (job: () => Promise<void>) => {
  let run: Promise<void> | null = null
  let next: Promise<void> | null = null
  const go = () => (run = job().finally(() => { run = null }))
  return () => (run ? (next ??= run.catch(() => {}).then(() => { next = null; return go() })) : go())
}

let session = 0
let me = ''
let stopWatching = () => {}
const get = useApp.getState
/** Saves an answer, unless you logged out while it was on its way. */
const put = (from: number, s: Partial<App>) => { if (from === session) useApp.setState(s) }

const loadProfile = solo(async () => {
  const s = session
  const p = await rpc<Profile>('my_profile')
  put(s, { profile: { ...get().profile, ...p } })
})
const loadPosts = solo(async () => {
  const s = session
  const posts = await rpc<Post[]>('my_posts')
  put(s, { posts: reuse(get().posts, posts) })
})
const loadConns = solo(async () => {
  const s = session
  const conns = await rpc<Connection[]>('my_connections')
  put(s, { conns: reuse(get().conns, conns) })
})
const loadBlocked = solo(async () => {
  const s = session
  const blocked = await rpc<App['blocked']>('my_blocks')
  put(s, { blocked })
})
const loadMessages = solo(async () => {
  const s = session
  const { data, error } = await supabase!.from('messages').select('*').order('created_at', { ascending: false }).limit(400)
  if (error) throw error
  const messages = data.reverse().map((m): Message => ({
    id: m.id, room: m.room, from: m.sender_id === me ? 'me' : m.sender_id ?? 'system', at: Date.parse(m.created_at), text: m.body,
    kind: m.kind ?? undefined, place: m.place ?? undefined,
  }))
  put(s, { messages: reuse(get().messages, messages) })
})

let seen: Set<string> | null = null
const loadNotices = solo(async () => {
  const s = session
  const { data, error } = await supabase!.from('notices').select('*').order('created_at', { ascending: false }).limit(40)
  if (error) throw error
  if (s !== session) return
  const fresh: Notice[] = []
  const { panel } = get()
  const notices = data.map((n): Notice => {
    const x: Notice = { id: n.id, at: Date.parse(n.created_at), kind: n.kind, text: n.body, read: n.read, open: n.open_kind ? { kind: n.open_kind, id: n.open_id } : undefined }
    if (!seen || seen.has(x.id) || x.read) return x
    // The open chat already shows it.
    const looking = panel?.kind === 'chat' && x.open?.kind === 'chat' && panel.id === x.open.id
    if (!looking) fresh.push(x)
    else void rpc('mark_notices_read', { p_ids: [x.id] }).catch(() => {})
    return looking ? { ...x, read: true } : x
  })
  seen = new Set(notices.map((n) => n.id))
  put(s, { notices: reuse(get().notices, notices) })
  for (const n of fresh.reverse()) get().toast(n.text, n.kind, n.open)
  if (fresh.some((n) => n.kind === 'match')) void loadMap().catch(() => {})
})

const activePost = (s: App) => {
  const usable = s.posts.filter((p) => p.mode === s.mode && p.status === 'live')
  return usable.find((p) => p.id === s.active[s.mode]) ?? usable[0]
}
/** What the people on the map depend on. */
const mapScope = (s: App) => {
  const mine = activePost(s)
  return s.location === 'asking' ? '' : [s.mode, s.center.lat, s.center.lng, mine?.id, mine?.time, mine?.flexMin].join()
}
const loadMap = solo(async () => {
  const s = session
  const now = get()
  if (now.location === 'asking') return
  const { mode, center } = now
  const mine = activePost(now)
  const [near, matches] = await Promise.all([
    rpc<Other[]>('nearby_posts', { p_mode: mode, p_lat: center.lat, p_lng: center.lng }),
    mine ? rpc<Match[]>('post_matches', { p_post: mine.id }) : [],
  ])
  // Others only care about the seats that are still free.
  const free = <T extends Other>(o: T): T => ({ ...o, post: { ...o.post, seats: o.post.seatsLeft ?? o.post.seats } })
  // These rows have no id of their own, so a refresh compares them by post.
  const keep = <T extends Other>(old: T[], next: T[]): T[] => {
    const before = new Map(old.map((o) => [o.post.id, o]))
    const out = next.map((o) => reuse(before.get(o.post.id), free(o)))
    return out.length === old.length && out.every((o, i) => o === old[i]) ? old : out
  }
  const matched: Match[] = matches
  const old = get().remote
  const next = {
    mode, mine: mine?.id ?? null,
    others: keep<Other>(old?.others ?? [], [...matched, ...near.filter((o) => !matched.some((m) => m.post.id === o.post.id))]),
    matches: keep(old?.matches ?? [], matched),
  }
  const same = old && old.mode === next.mode && old.mine === next.mine && old.others === next.others && old.matches === next.matches
  if (!same) put(s, { remote: next })
})

const quietly = (...jobs: (() => Promise<void>)[]) => Promise.all(jobs.map((j) => j().catch((e) => console.warn('Refresh failed', e))))

/** Runs something you pressed. Shows what went wrong, and ignores a second press while the first is busy. */
const busy = new Set<string>()
async function act(key: string, job: () => Promise<unknown>): Promise<boolean> {
  if (busy.has(key)) return false
  busy.add(key)
  try {
    await job()
    return true
  } catch (e) {
    get().toast(problem(e))
    return false
  } finally {
    busy.delete(key)
  }
}

/** A post that already had a ride is history and can't change, so the new details become a new post. */
async function savePost(p: NewPost, edit?: string): Promise<Post> {
  const rides = get().conns.filter((c) => c.mine.id === edit).map((c) => c.status)
  const replace = !!edit && rides.includes('done') && !rides.includes('scheduled') && !rides.includes('live')
  const post = await rpc<Post>('save_post', { p, p_id: replace ? null : edit ?? null })
  if (replace) await rpc('delete_post', { p_id: edit })
  return post
}

// Profile fields save a moment after you stop typing.
let draft: Partial<Profile> = {}
let typing: ReturnType<typeof setTimeout> | undefined
async function saveProfile() {
  clearTimeout(typing)
  const p = draft
  draft = {}
  if (p.name !== undefined && !p.name.trim()) delete p.name
  if (!Object.keys(p).length) return
  await act(`profile${Date.now()}`, () => rpc('save_profile', { p }))
}

const actions: Partial<App> = {
  setProfile: (p) => {
    useApp.setState((s) => ({ profile: { ...s.profile, ...p } }))
    const { name, bio, prefs, places, emergency, gender } = p
    for (const [k, v] of Object.entries({ name, bio, prefs, places, emergency })) if (v !== undefined) Object.assign(draft, { [k]: v })
    clearTimeout(typing)
    typing = setTimeout(() => void saveProfile(), 500)
    if (gender) void act('gender', () => rpc('set_gender', { p_gender: gender })).then((ok) => { if (!ok) void quietly(loadProfile) })
  },
  setCenter: (center, location) => useApp.setState({ center, location }),

  publish: (p, { edit, direct }) => act('publish', async () => {
    const post = await savePost(p, edit)
    await loadPosts()
    useApp.setState((s) => ({
      mode: post.mode, active: { ...s.active, [post.mode]: post.id }, draft: null, fresh: post.id, panel: null, found: null, leavingBy: 180, filters: [],
    }))
    if (direct) {
      const id = await rpc<string>('connect_again', { p_my_post: post.id, p_user: direct })
      await loadConns()
      const c = get().conns.find((x) => x.id === id)
      if (c) useApp.setState({ panel: { kind: 'person', id: c.other.post.id } })
    }
    void quietly(loadConns, loadMap)
  }),
  patchPost: (id, p) => void act(`post${id}`, async () => {
    const post = get().posts.find((x) => x.id === id)
    if (!post) return
    if (p.status) await rpc('set_post_status', { p_id: id, p_status: p.status })
    else await savePost({ ...post, ...p }, id)
    await quietly(loadPosts, loadMap)
  }),
  deletePost: (id) => void act(`post${id}`, async () => {
    await rpc('delete_post', { p_id: id })
    await quietly(loadPosts, loadConns)
  }),

  connect: (other) => {
    const mine = activePost(get())
    if (mine) void act('connect', async () => {
      await rpc('connect_posts', { p_my_post: mine.id, p_their_post: other.post.id })
      await quietly(loadConns)
    }).then((ok) => { if (!ok) void quietly(loadConns, loadMap) })
  },
  cancel: (id) => void act(`conn${id}`, async () => { await rpc('cancel_connection', { p_id: id }); await quietly(loadConns, loadMap) }),
  answer: (id, yes) => void act(`conn${id}`, async () => { await rpc('answer_connection', { p_id: id, p_yes: yes }); await quietly(loadConns, loadMessages) }),

  send: (room, text) => act(`send${room}${text}`, async () => { await rpc('send_message', { p_room: room, p_text: text }); await quietly(loadMessages) }),
  setPickup: (room, place) => {
    useApp.setState({ picking: null, panel: { kind: 'chat', id: room } })
    void act(`pickup${room}`, async () => { await rpc('set_pickup', { p_room: room, p_place: place }); await quietly(loadConns, loadMessages) })
  },
  setTime: (room, time) => void act(`time${room}`, async () => { await rpc('set_ride_time', { p_room: room, p_time: time }); await quietly(loadConns, loadMessages) }),
  confirm: (room) => void act(`confirm${room}`, async () => { await rpc('confirm_ride', { p_room: room }); await quietly(loadConns, loadMessages) }),
  arrive: (room, arrival) => void act(`arrive${room}`, async () => { await rpc('set_arrival', { p_room: room, p_arrival: arrival }); await quietly(loadConns, loadMessages) }),
  startDemo: async (room, quiet) => {
    const job = async () => { await rpc('start_demo_ride', { p_room: room }); await quietly(loadConns, loadMessages) }
    return quiet ? job().then(() => true, (e) => { console.warn('Demo drive not started', e); return false }) : act(`demo${room}`, job)
  },
  finish: (room) => void act(`finish${room}`, async () => {
    const first = get().conns.find((c) => c.room === room && c.status === 'live')
    await saveLatest(room)
    const sum = await rpc<{ kmShared: number; pkrSaved: number; pointsAwarded: number }>('finish_ride', { p_room: room })
    await quietly(loadConns, loadPosts)
    if (first) useApp.setState({ panel: { kind: 'person', id: first.other.post.id } })
    if (sum.pkrSaved > 0) get().toast(savedText(sum.kmShared, sum.pkrSaved, first?.mine.mode === 'going' ? sum.pointsAwarded : 0), 'accepted')
  }),
  rate: (id, up, tags) => void act(`rate${id}`, async () => { await rpc('rate_ride', { p_id: id, p_up: up, p_tags: tags }); await quietly(loadConns, loadNotices) }),

  block: (id, name) => void act(`block${id}`, async () => {
    await rpc('block_user', { p_user: id })
    useApp.setState({ panel: null, hover: null })
    get().toast(`${name} is blocked`)
    await quietly(loadBlocked, loadConns, loadMap)
  }),
  unblock: (id) => void act(`block${id}`, async () => { await rpc('unblock_user', { p_user: id }); await quietly(loadBlocked, loadMap) }),
  report: (id, reason) => void act(`report${id}`, async () => {
    await rpc('report_user', { p_user: id, p_reason: reason })
    get().toast('Thanks for telling us. Your report is saved.')
  }),
  readNotices: (ids) => {
    useApp.setState((s) => ({ notices: s.notices.map((n) => (!ids || ids.includes(n.id) ? { ...n, read: true } : n)) }))
    void rpc('mark_notices_read', { p_ids: ids ?? null }).catch(() => {})
  },

  // Live updates do most of the work. This catches what they can't see: other people's posts,
  // and anything missed while the connection was down.
  tick: () => {
    useApp.setState({ now: Date.now() })
    void quietly(loadConns, loadNotices, ...(document.hidden ? [] : [loadMessages, loadPosts, loadMap]))
  },
  resume: () => {},
}

/** Loads your account and starts live updates. Resolves to a problem to show, or null when it worked. */
export async function startLive(): Promise<'signed-out' | string | null> {
  await stopLive()
  const { data } = await supabase!.auth.getSession()
  if (!data.session) return 'signed-out'
  me = data.session.user.id
  useApp.setState({ ...actions, remote: { mode: get().mode, mine: null, others: [], matches: [] } })
  try {
    await Promise.all([loadProfile(), loadPosts(), loadConns(), loadMessages(), loadNotices(), loadBlocked()])
  } catch (e) {
    // The account behind this login no longer exists, or the login ran out.
    const { code = '', message = '' } = e as Fail
    if (code === '28000' || code.startsWith('PGRST30') || /sign in|log in|jwt/i.test(message)) return 'signed-out'
    return problem(e)
  }
  useApp.setState((s) => ({ mode: s.posts.find((p) => p.status === 'live')?.mode ?? (data.session!.user.user_metadata.mode === 'going' ? 'going' : 'need') }))

  const watch = (job: () => Promise<void>) => () => void quietly(job)
  const channel = supabase!.channel('me')
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, watch(loadMessages))
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notices' }, watch(loadNotices))
    // A new connection also opens messages that were sent before we knew about it.
    .on('postgres_changes', { event: '*', schema: 'public', table: 'connections' }, () => void quietly(loadConns, loadMessages))
    .subscribe()
  const unfollow = useApp.subscribe((s, old) => { if (mapScope(s) !== mapScope(old)) void quietly(loadMap) })
  const back = () => { if (!document.hidden) get().tick() }
  document.addEventListener('visibilitychange', back)
  stopWatching = () => {
    void supabase!.removeChannel(channel)
    unfollow()
    document.removeEventListener('visibilitychange', back)
  }
  return null
}

/** Call before logging out: saves what you were typing and stops listening. */
export async function stopLive() {
  if (me) await saveProfile()
  session++
  me = ''
  seen = null
  stopWatching()
  stopWatching = () => {}
}

/** Points and savings. In the demo they come from your demo rides, and there are no community totals. */
export async function loadImpact(): Promise<{ mine: Impact; leaders: Leader[]; community: Community | null } | string> {
  if (!supabase) {
    const { conns, profile } = get()
    const mine = savings(conns.filter((c) => c.status === 'done'))
    const others: Leader[] = PEOPLE.slice(0, 6).map((p) => ({ ...p, points: p.rides * 4 }))
    const you: Leader[] = mine.points ? [{ id: 'me', name: profile.name || 'You', verified: profile.emailStatus === 'verified', uni: profile.uni, points: mine.points, me: true }] : []
    return { mine, leaders: [...others, ...you].sort((a, b) => b.points - a.points), community: null }
  }
  try {
    const [mine, leaders, community] = await Promise.all([rpc<Impact>('my_impact'), rpc<Leader[]>('leaderboard', { p_limit: 10 }), rpc<Community>('community_impact')])
    return { mine, leaders: leaders.map((p) => ({ ...p, me: p.id === me })), community }
  } catch (e) {
    return problem(e)
  }
}

/** A ride opened from its share link, without an account. Null when the link is wrong or the ride is long over. */
export async function sharedRide(token: string): Promise<SharedRide | null> {
  if (!supabase) return null
  return rpc<SharedRide | null>('get_shared_ride', { p_token: token })
}

/** Reads your profile again, after your email was verified. */
export const refreshProfile = () => quietly(loadProfile)
