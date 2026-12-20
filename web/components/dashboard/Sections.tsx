'use client'
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { motion } from 'motion/react'
import { changeEmail, checkEmailChange, LIVE, setPassword, signInWays } from '@/lib/auth'
import { refreshProfile } from '@/lib/backend'
import { clock, costTag, day, DAYS, plural, seatTag, vehicleName } from '@/lib/format'
import { isOpen, useApp } from '@/lib/store'
import type { Connection, Place, Post, Profile } from '@/lib/types'
import { rideAgain, Rate } from './ConnectPanel'
import { Arrow, Icon } from './Icons'
import { newPost } from './MatchesPanel'
import { PlaceInput } from './PlaceInput'
import { PrefFields } from './PostModal/PrefFields'
import { TrackButton } from './TrackPanel'
import { useLogOut } from './TopBar'
import { Avatar, Choice, Verified } from './ui'

/** A section slides over the left of the map. The map stays visible beside it. */
export const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <motion.main
    initial={{ opacity: 0, x: -24 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.25, ease: 'easeOut' }}
    className="float scroll-slim absolute z-20 overflow-y-auto p-4 max-md:inset-x-0 max-md:bottom-[60px] max-md:top-[74px] max-md:rounded-none max-md:border-x-0 md:bottom-3 md:left-[84px] md:top-[84px] md:w-[min(520px,calc(100vw-100px))] short:md:bottom-2 short:md:left-[76px] short:md:top-[68px] md:p-6"
  >
    <h1 className="mb-4 font-display text-[32px] leading-none tracking-tight">{title}</h1>
    {children}
  </motion.main>
)

const RouteLine = ({ from, to }: { from: string; to: string }) => (
  <p className="flex items-center gap-2 font-semibold"><span className="max-w-[45%] truncate">{from}</span><span aria-hidden className="min-w-6 grow border-t-2 border-dashed border-ink" /><Arrow fill="#b8e600" turn={90} className="h-5 w-4 shrink-0" /><span className="max-w-[45%] truncate">{to}</span></p>
)

const STATUS: Record<Connection['status'], string> = { sent: 'Waiting', received: 'Wants to ride', connected: 'Not confirmed yet', scheduled: 'Scheduled', live: 'Today', done: 'Done', declined: 'Declined' }
const until = (time: string, now: number) => {
  const min = Math.round((Date.parse(time) - now) / 60000)
  return min > 0 ? `Starts in ${min} min` : 'Happening now'
}

function RideCard({ group }: { group: Connection[] }) {
  const c = group[0]
  const set = useApp((s) => s.set)
  const now = useApp((s) => s.now)
  const { mine } = c
  const done = c.status === 'done'
  const [rating, setRating] = useState(false)
  return (
    <article className="flex flex-col">
      <span className="folder-tab tag">{c.status === 'live' ? until(c.time, now) : STATUS[c.status]}</span>
      <div className="card p-4">
        <div className="mb-3 flex items-center gap-3">
          <span className="flex -space-x-3">{group.map((x) => <Avatar key={x.id} name={x.other.person.name} />)}</span>
          <div className="min-w-0 grow"><h3 className="truncate font-semibold">{group.map((x) => x.other.person.name).join(', ')}</h3><p className="text-sm text-mute">{day(c.time)}, {clock(c.time)}</p></div>
        </div>
        <RouteLine from={mine.from.label} to={mine.to.label} />
        <div className="mt-4 flex flex-wrap gap-2">
          {done ? (
            <>
              <button type="button" className="abtn lime sm" onClick={() => rideAgain(c)}>Ride again</button>
              {c.rating ? <span className="self-center">Rated {c.rating.up ? '👍' : '👎'}</span> : !rating && <button type="button" className="abtn sm" onClick={() => setRating(true)}>Rate</button>}
            </>
          ) : c.status === 'sent' || c.status === 'received'
            ? <button type="button" className="abtn sm" onClick={() => set({ panel: { kind: 'person', id: c.other.post.id } })}>{c.status === 'sent' ? 'View request' : 'Answer'}</button>
            : (
              <>
                <TrackButton room={c.room} className="lime sm" />
                <button type="button" className={`abtn sm ${c.status === 'live' ? '' : 'lime'}`} onClick={() => set({ panel: { kind: 'chat', id: c.room } })}>Open chat</button>
              </>
            )}
        </div>
        {rating && !c.rating && <div className="mt-4 border-t border-ink/15 pt-4"><Rate conn={c} /></div>}
      </div>
    </article>
  )
}

function PostCard({ post }: { post: Post }) {
  const { set, patchPost, deletePost, showPost } = useApp.getState()
  const router = useRouter()
  const [sure, setSure] = useState(false)
  const live = post.status === 'live'
  return (
    <article className="flex flex-col">
      <span className="folder-tab tag">{live ? 'Live' : post.status === 'paused' ? 'Paused' : 'Expired'} · {post.mode === 'need' ? 'Need a ride' : "I'm going"}</span>
      <div className={`card p-4 ${live ? '' : 'bg-paper'}`}>
        <RouteLine from={post.from.label} to={post.to.label} />
        <p className="mt-2 text-sm text-mute">{day(post.time)}, {clock(post.time)} · {post.vehicle ? `${vehicleName(post.vehicle)}, ` : ''}{seatTag(post)} · {costTag(post.prefs.cost)}{post.repeatDays?.length ? ` · every ${[...post.repeatDays].sort().map((d) => DAYS[d]).join(', ')}` : ''}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          {sure ? (
            <><button type="button" className="abtn danger sm" onClick={() => deletePost(post.id)}>Delete for good</button><button type="button" className="abtn sm" onClick={() => setSure(false)}>Keep</button></>
          ) : (
            <>
              {live && <button type="button" className="abtn lime sm" onClick={() => { showPost(post.id); router.push('/dashboard') }}>Show on map</button>}
              <button type="button" className="abtn sm" onClick={() => set({ draft: { ...post, edit: post.id, ...(post.status === 'expired' ? { time: undefined } : {}) } })}>{post.status === 'expired' ? 'Post again' : 'Edit'}</button>
              {post.status !== 'expired' && <button type="button" className="abtn sm" onClick={() => patchPost(post.id, { status: live ? 'paused' : 'live' })}>{live ? 'Pause' : 'Resume'}</button>}
              <button type="button" className="abtn sm" onClick={() => setSure(true)}>Delete</button>
            </>
          )}
        </div>
      </div>
    </article>
  )
}

const TABS = ['Upcoming', 'Live', 'Past', 'My posts'] as const
const NOTHING: Record<(typeof TABS)[number], string> = {
  Upcoming: 'No rides planned. Connect with someone on the map to get started.',
  Live: 'Nothing right now. Rides show up here 45 minutes before they start.',
  Past: 'Rides you finish will be kept here.',
  'My posts': "You haven't posted a route yet.",
}

export function Rides() {
  const conns = useApp((s) => s.conns)
  const posts = useApp((s) => s.posts)
  const router = useRouter()
  const inTab = (c: Connection, t: string) => (t === 'Live' ? c.status === 'live' : t === 'Past' ? c.status === 'done' : t === 'Upcoming' && isOpen(c) && c.status !== 'live')
  const [tab, setTab] = useState<(typeof TABS)[number]>(() => (conns.some((c) => c.status === 'live') ? 'Live' : 'Upcoming'))
  const rooms = new Map<string, Connection[]>()
  for (const c of conns) if (inTab(c, tab)) {
    // Requests still waiting for an answer get their own card. Accepted riders share one.
    const key = c.status === 'sent' || c.status === 'received' ? c.id : `${c.room}${c.status}`
    rooms.set(key, [...(rooms.get(key) ?? []), c])
  }
  const list = [...rooms.values()].sort((a, b) => (Date.parse(a[0].time) - Date.parse(b[0].time)) * (tab === 'Past' ? -1 : 1))
  const empty = tab === 'My posts' ? !posts.length : !list.length
  return (
    <Section title="My rides">
      <div role="tablist" aria-label="Rides" className="no-bar flex overflow-x-auto border-b-[1.5px] border-ink">
        {TABS.map((t) => (
          <button
            key={t} type="button" role="tab" aria-selected={tab === t} aria-controls="rides" tabIndex={tab === t ? 0 : -1} onClick={() => setTab(t)}
            onKeyDown={(e) => {
              const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key]
              if (!step) return
              const i = (TABS.indexOf(t) + step + TABS.length) % TABS.length
              setTab(TABS[i])
              ;(e.currentTarget.parentElement!.children[i] as HTMLElement).focus()
            }}
            className={`-mr-[1.5px] min-h-11 shrink-0 rounded-t-[10px] border-[1.5px] border-b-0 border-ink px-3.5 font-semibold sm:px-5 ${tab === t ? 'bg-lime' : 'bg-white hover:bg-paper'}`}
          >{t}</button>
        ))}
      </div>
      <div id="rides" role="tabpanel" aria-label={tab} className="space-y-4 pt-5">
        {empty ? (
          <div><p className="font-semibold">{NOTHING[tab]}</p>{tab !== 'Past' && <button type="button" className="abtn lime mt-4" onClick={() => { if (tab === 'My posts') newPost(); else router.push('/dashboard') }}>{tab === 'My posts' ? 'Post a route' : 'Open the map'}</button>}</div>
        ) : tab === 'My posts' ? posts.map((p) => <PostCard key={p.id} post={p} />) : list.map((g) => <RideCard key={g[0].id} group={g} />)}
      </div>
    </Section>
  )
}

export function RideAgain() {
  const conns = useApp((s) => s.conns)
  const blocked = useApp((s) => s.blocked)
  const set = useApp((s) => s.set)
  const done = conns.filter((c) => c.status === 'done').sort((a, b) => Date.parse(b.time) - Date.parse(a.time))
  const tally = (key: (c: Connection) => string, of: Connection[]) => {
    const m = new Map<string, Connection[]>()
    for (const c of of) m.set(key(c), [...(m.get(key(c)) ?? []), c])
    return [...m.values()].sort((a, b) => b.length - a.length)
  }
  const route = (c: Connection) => `${c.mine.from.label} → ${c.mine.to.label}`
  const people = tally((c) => c.other.person.id, done.filter((c) => !blocked.some((b) => b.id === c.other.person.id)))
  const routes = tally(route, done)
  return (
    <Section title="Ride again">
      {!done.length ? <p className="font-semibold">People you ride with will show up here, so you can ask them again.</p> : (
        <>
          <h2 className="mb-3 text-lg font-semibold">Companions</h2>
          <ul className="grid grid-cols-2 gap-3">
            {people.map((list) => {
              const { person } = list[0].other
              return (
                <li key={person.id} className="card flex flex-col items-start p-4">
                  <Avatar name={person.name} className="size-12 text-xl" />
                  <h3 className="mt-3 flex items-center gap-1.5 font-semibold">{person.name}<Verified person={person} /></h3>
                  <p className="text-sm text-mute">{plural(list.length, 'ride')} together</p>
                  <p className="mb-4 max-w-full truncate text-sm text-mute">{route(tally(route, list)[0][0])}</p>
                  <button type="button" className="abtn lime sm mt-auto w-full" onClick={() => rideAgain(list[0])}>Ride again</button>
                </li>
              )
            })}
          </ul>
          <h2 className="mb-3 mt-7 text-lg font-semibold">Frequent routes</h2>
          <ul className="space-y-3">
            {routes.map((list) => {
              const { mine } = list[0]
              return (
                <li key={route(list[0])} className="card p-4">
                  <RouteLine from={mine.from.label} to={mine.to.label} />
                  <div className="mt-3 flex items-center justify-between"><p className="text-mute">{plural(list.length, 'ride')}</p><button type="button" className="abtn sm" onClick={() => set({ draft: { mode: mine.mode, from: mine.from, to: mine.to, seats: mine.seats, vehicle: mine.vehicle, startAt: 1 } })}>Post this route</button></div>
                </li>
              )
            })}
          </ul>
        </>
      )}
    </Section>
  )
}

const Block = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="border-t-[1.5px] border-ink py-5"><h2 className="mb-3 text-lg font-semibold">{title}</h2>{children}</section>
)

const UNI_EMAIL = /^\S+@[\w-]+(\.[\w-]+)*\.(edu|ac)(\.\w+)?$/i
const CHIP = { none: 'Not verified', pending: 'Pending', verified: 'Verified ✓' }

function VerifyRow({ kind, label, placeholder, check, hint }: { kind: 'email' | 'phone'; label: string; placeholder: string; check: (v: string) => boolean; hint: string }) {
  const profile = useApp((s) => s.profile)
  const setProfile = useApp((s) => s.setProfile)
  const status = kind === 'email' ? profile.emailStatus : profile.phoneStatus
  const [value, setValue] = useState(kind === 'email' ? (/\.edu(\.|$)|\.ac\./.test(profile.email) ? profile.email : '') : profile.phone)
  const [bad, setBad] = useState(false)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const v = value.trim()
    if (!check(v)) return setBad(true)
    const uni = v.split('@')[1]?.split('.')[0].toUpperCase()
    setProfile(kind === 'email' ? { email: v, emailStatus: 'pending' } : { phone: v, phoneStatus: 'pending' })
    // Demo only: nothing is sent, the check passes by itself.
    setTimeout(() => setProfile(kind === 'email' ? { emailStatus: 'verified', uni } : { phoneStatus: 'verified' }), 2500)
  }
  return (
    <form noValidate onSubmit={submit} className="mb-4">
      <div className="mb-1.5 flex items-center justify-between"><label htmlFor={`v-${kind}`} className="font-medium">{label}</label><span className={`tag rounded-full border-[1.5px] border-ink px-2.5 py-0.5 ${status === 'verified' ? 'bg-lime' : ''}`}>{CHIP[status]}</span></div>
      {status === 'none' ? (
        <div className="flex gap-2"><input id={`v-${kind}`} className="input" type={kind === 'email' ? 'email' : 'tel'} placeholder={placeholder} value={value} aria-invalid={bad} onChange={(e) => { setValue(e.target.value); setBad(false) }} /><button type="submit" className="abtn">Verify</button></div>
      ) : (
        <p className="flex items-center justify-between gap-3"><span className="truncate">{kind === 'email' ? profile.email : profile.phone}</span>{status === 'verified' && <button type="button" className="text-link text-sm" onClick={() => setProfile(kind === 'email' ? { emailStatus: 'none', uni: '' } : { phoneStatus: 'none' })}>Change</button>}</p>
      )}
      {bad && <p role="alert" className="mt-1.5 text-sm font-medium text-[#b62a10]">{hint}</p>}
    </form>
  )
}

/** University email with a real code. The address also becomes the login email. */
function VerifyEmail() {
  const { email, emailStatus, uni } = useApp((s) => s.profile)
  const [value, setValue] = useState('')
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [codes, setCodes] = useState(false)
  useEffect(() => { void signInWays().then((on) => setCodes(on.codes)) }, [])
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    const v = value.trim().toLowerCase()
    if (!sentTo && !UNI_EMAIL.test(v)) return setError('Use your university address. It usually ends in .edu or .edu.pk.')
    if (sentTo && code.length < 6) return setError('Enter all 6 digits.')
    setBusy(true)
    const old = email
    const failed = sentTo ? await checkEmailChange(sentTo, code) : await changeEmail(v)
    if (!failed && sentTo) {
      await refreshProfile()
      // Supabase can be set to ask the old address as well.
      setSentTo(useApp.getState().profile.emailStatus === 'verified' || sentTo === old ? null : old)
    } else if (!failed) setSentTo(v)
    if (!failed) setCode('')
    setError(failed)
    setBusy(false)
  }
  return (
    <form noValidate onSubmit={(e) => void submit(e)} className="mb-4">
      <div className="mb-1.5 flex items-center justify-between">{codes && emailStatus !== 'verified' ? <label htmlFor="v-email" className="font-medium">University email</label> : <span className="font-medium">University email</span>}<span className={`tag rounded-full border-[1.5px] border-ink px-2.5 py-0.5 ${emailStatus === 'verified' ? 'bg-lime' : ''}`}>{CHIP[emailStatus]}</span></div>
      {emailStatus === 'verified' ? <p className="truncate">{email} · {uni}</p> : !codes ? (
        <p className="text-mute">To get the verified badge, log out and choose <strong>Continue with Google</strong> with your university&apos;s Google account.</p>
      ) : (
        <>
          {sentTo && <p className="mb-2 [overflow-wrap:anywhere]">Enter the 6-digit code we sent to <strong>{sentTo}</strong>. <button type="button" className="text-link" onClick={() => { setSentTo(null); setError(null) }}>Change email</button></p>}
          <div className="flex gap-2">
            {sentTo
              ? <input key="code" id="v-email" className="input" aria-label="6-digit code" inputMode="numeric" autoComplete="one-time-code" autoFocus value={code} aria-invalid={!!error} onChange={(e) => { setCode(e.target.value.replace(/\D/g, '').slice(0, 6)); setError(null) }} />
              : <input key="email" id="v-email" className="input" type="email" placeholder="you@university.edu.pk" value={value} aria-invalid={!!error} onChange={(e) => { setValue(e.target.value); setError(null) }} />}
            <button type="submit" disabled={busy} className="abtn">{busy ? 'One moment…' : sentTo ? 'Check' : 'Verify'}</button>
          </div>
          {!sentTo && <p className="mt-1.5 text-sm text-mute">This becomes the email you log in with.</p>}
        </>
      )}
      {error && <p role="alert" className="mt-1.5 text-sm font-medium text-[#b62a10]">{error}</p>}
    </form>
  )
}

function PasswordForm({ email }: { email: string }) {
  const [value, setValue] = useState('')
  const [shown, setShown] = useState(false)
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    if (value.length < 8) return setNote({ ok: false, text: 'Use at least 8 characters.' })
    setBusy(true)
    const failed = await setPassword(value)
    if (!failed) setValue('')
    setNote(failed ? { ok: false, text: failed } : { ok: true, text: 'Password saved.' })
    setBusy(false)
  }
  return (
    <form noValidate onSubmit={(e) => void submit(e)}>
      <p className="mb-3 [overflow-wrap:anywhere]">Set a password to log in with <strong>{email}</strong>, also if you joined with Google.</p>
      {/* tells password managers which account this is for */}
      <input type="email" autoComplete="username" value={email} readOnly hidden />
      <div className="mb-1.5 flex items-baseline justify-between">
        <label htmlFor="new-password" className="font-medium">New password</label>
        <button type="button" className="text-link text-sm" aria-pressed={shown} onClick={() => setShown(!shown)}>{shown ? 'Hide' : 'Show'}<span className="sr-only"> password</span></button>
      </div>
      <div className="flex gap-2">
        <input id="new-password" className="input" type={shown ? 'text' : 'password'} autoComplete="new-password" autoCapitalize="none" spellCheck={false} maxLength={72} placeholder="At least 8 characters" value={value} aria-invalid={note?.ok === false} onChange={(e) => { setValue(e.target.value); setNote(null) }} />
        <button type="submit" disabled={busy} className="abtn">{busy ? 'One moment…' : 'Save'}</button>
      </div>
      {note && <p role={note.ok ? 'status' : 'alert'} className={`mt-1.5 text-sm font-medium ${note.ok ? '' : 'text-[#b62a10]'}`}>{note.text}</p>}
    </form>
  )
}

function Places() {
  const places = useApp((s) => s.profile.places)
  const setProfile = useApp((s) => s.setProfile)
  const [name, setName] = useState('')
  const [text, setText] = useState('')
  const [spot, setSpot] = useState<Place | null>(null)
  const [error, setError] = useState('')
  const add = (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return setError('Give the place a name, like Home.')
    if (!spot) return setError('Choose the place from the list.')
    setProfile({ places: [...places.filter((p) => p.label !== name.trim()), { ...spot, label: name.trim() }] })
    setName('')
    setText('')
    setSpot(null)
    setError('')
  }
  return (
    <>
      {places.length > 0 && (
        <ul className="mb-3">{places.map((p) => <li key={p.label} className="flex min-h-11 items-center gap-2.5"><Icon name="pin" /><span className="grow truncate font-medium">{p.label}</span><button type="button" aria-label={`Remove ${p.label}`} className="icon-btn" onClick={() => setProfile({ places: places.filter((x) => x !== p) })}><Icon name="close" className="size-4" /></button></li>)}</ul>
      )}
      <form onSubmit={add} className="space-y-2">
        <input className="input" aria-label="Place name" placeholder="Name, like Home" maxLength={30} value={name} onChange={(e) => setName(e.target.value)} />
        <PlaceInput id="saved-place" label="Where is it?" hideLabel placeholder="Where is it?" value={spot} text={text} onText={(t) => { setText(t); setSpot(null) }} onPick={(p) => { setSpot(p); setText(p.label) }} />
        {error && <p role="alert" className="text-sm font-medium text-[#b62a10]">{error}</p>}
        <button type="submit" className="abtn">Save place</button>
      </form>
    </>
  )
}

export function ProfilePage() {
  const { profile: p, conns, blocked, setProfile, unblock } = useApp()
  const done = conns.filter((c) => c.status === 'done')
  const rated = done.filter((c) => c.theirs)
  const up = rated.length ? Math.round((rated.filter((c) => c.theirs === 'up').length / rated.length) * 100) : null
  const leave = useLogOut()
  const contact = (x: Partial<Profile['emergency']>) => setProfile({ emergency: { ...p.emergency, ...x } })
  return (
    <Section title="Profile">
      <div className="mb-5 flex items-center gap-4">
        <Avatar name={p.name || 'You'} className="size-16 text-3xl" />
        <div className="min-w-0"><p className="flex items-center gap-2 text-xl font-semibold"><span className="truncate">{p.name || 'Add your name'}</span><Verified person={{ verified: p.emailStatus === 'verified', uni: p.uni }} /></p><p className="text-mute">{plural(done.length, 'ride')} completed{up !== null && ` · 👍 ${up}%`}</p></div>
      </div>
      <div className="mb-5 space-y-4">
        <label className="block font-medium">Name<input className="input mt-1.5 font-normal" maxLength={60} autoComplete="name" value={p.name} onChange={(e) => setProfile({ name: e.target.value })} /></label>
        <label className="block font-medium">About you<input className="input mt-1.5 font-normal" maxLength={80} placeholder="One line, like: morning classes, always on time" value={p.bio} onChange={(e) => setProfile({ bio: e.target.value })} /></label>
        <div>
          <p className="mb-2 font-medium">Gender</p>
          {p.gender ? <p>{{ female: 'Woman', male: 'Man', other: 'Other' }[p.gender]} <span className="text-mute">(this can&apos;t be changed)</span></p> : <Choice<string> label="Gender" value="" onChange={(g) => setProfile({ gender: g as 'female' })} options={[{ value: 'female', label: 'Woman' }, { value: 'male', label: 'Man' }, { value: 'other', label: 'Other' }]} />}
        </div>
      </div>
      <Block title="Verification">
        {LIVE ? <VerifyEmail /> : <>
        <VerifyRow kind="email" label="University email" placeholder="you@university.edu.pk" check={(v) => UNI_EMAIL.test(v)} hint="Use your university address. It usually ends in .edu or .edu.pk." />
        <VerifyRow kind="phone" label="Phone number" placeholder="0300 1234567" check={(v) => v.replace(/\D/g, '').length >= 10} hint="Enter a full phone number." />
        <p className="text-sm text-mute">Demo: no email or text is sent, and checks pass by themselves.</p>
        </>}
      </Block>
      {/* guests have no email, and the demo accounts are shared */}
      {LIVE && p.email && !p.email.endsWith('.test') && <Block title="Password"><PasswordForm email={p.email} /></Block>}
      <Block title="Default preferences">
        <PrefFields
          value={{ gender: p.prefs.gender, verifiedOnly: p.prefs.verifiedOnly, sameUni: !!p.prefs.sameUni, cost: p.prefs.cost.type, amount: p.prefs.cost.amount ? String(p.prefs.cost.amount) : '' }}
          onChange={({ cost, amount, ...rest }) => setProfile({ prefs: { ...p.prefs, ...rest, cost: { type: cost ?? p.prefs.cost.type, amount: amount !== undefined ? Number(amount) || undefined : p.prefs.cost.amount } } })}
        />
      </Block>
      <Block title="Saved places"><Places /></Block>
      <Block title="Safety">
        <p className="mb-2 font-medium">Emergency contact (optional)</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <input className="input" aria-label="Contact name" placeholder="Name" value={p.emergency.name} onChange={(e) => contact({ name: e.target.value })} />
          <input className="input" aria-label="Contact phone" type="tel" placeholder="Phone" value={p.emergency.phone} onChange={(e) => contact({ phone: e.target.value })} />
        </div>
        <p className="mb-2 mt-5 font-medium">Blocked people</p>
        {blocked.length ? blocked.map((b) => <p key={b.id} className="flex min-h-11 items-center justify-between">{b.name}<button type="button" className="abtn sm" onClick={() => unblock(b.id)}>Unblock</button></p>) : <p className="text-mute">You haven&apos;t blocked anyone.</p>}
      </Block>
      <div className="border-t-[1.5px] border-ink pt-5"><button type="button" className="abtn" onClick={() => void leave()}>Log out</button></div>
    </Section>
  )
}
