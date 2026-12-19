'use client'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { clock, costTag, day, toInputs, vehicleName } from '@/lib/format'
import { isSeated, useApp } from '@/lib/store'
import type { Message } from '@/lib/types'
import { Icon, Pin } from './Icons'
import { Dropdown } from './TopBar'
import { ShareButton, TrackButton } from './TrackPanel'
import { Avatar, Verified } from './ui'

const QUICK = ['On my way', '5 min', 'At the gate']
const REASONS = ['Made me uncomfortable', 'Fake profile', "Didn't show up", 'Something else']

export function ChatPanel({ room }: { room: string }) {
  const all = useApp((s) => s.conns)
  const messages = useApp((s) => s.messages)
  const { send, confirm, setTime, finish, arrive, block, report, set } = useApp.getState()
  const conns = all.filter((c) => c.room === room && (isSeated(c) || c.status === 'done'))
  const list = messages.filter((m) => m.room === room)
  const [text, setText] = useState('')
  const [editing, setEditing] = useState(false)
  const [reporting, setReporting] = useState<string | null>(null)
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [list.length])

  if (!conns.length) return <p className="p-5 font-semibold">This chat has ended.</p>
  const lead = conns[0]
  const people = conns.map((c) => c.other.person)
  const names = people.map((p) => p.name).join(', ')
  const driverPost = lead.mine.mode === 'going' ? lead.mine : lead.other.post
  const pickup = conns.find((c) => c.pickup)?.pickup
  const open = conns.some(isSeated)
  const waiting = conns.some((c) => c.status === 'connected' && c.youConfirmed)
  const canConfirm = conns.some((c) => c.status === 'connected') && !waiting
  const live = conns.some((c) => c.status === 'live')

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!text.trim()) return
    const sent = text.trim()
    setText('')
    // Give the words back when the message didn't go out.
    void Promise.resolve(send(room, sent)).then((ok) => { if (ok === false) setText((now) => now || sent) })
  }
  const saveTime = (value: string) => {
    const at = new Date(`${toInputs(lead.time).date}T${value}`)
    if (value && !Number.isNaN(at.getTime()) && at.toISOString() !== lead.time) setTime(room, at.toISOString())
    setEditing(false)
  }
  const bubble = (m: Message) => {
    if (m.from === 'system') return <p key={m.id} className="py-1 text-center text-sm text-mute">{m.text}</p>
    const mine = m.from === 'me'
    const who = people.find((p) => p.id === m.from)
    return (
      <div key={m.id} className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
        {!mine && people.length > 1 && <span className="mb-0.5 ml-3 text-sm text-mute">{who?.name ?? 'Someone'}</span>}
        <div className={`max-w-[85%] rounded-[18px] border-[1.5px] border-ink px-3.5 py-2 [overflow-wrap:anywhere] ${mine ? 'rounded-br-[5px] bg-lime' : 'rounded-bl-[5px] bg-white'}`}>
          {m.kind === 'pickup' ? (
            <button type="button" className="flex items-center gap-3 text-left" onClick={() => m.place && set({ fly: { ...m.place, zoom: 15.5 } })}>
              <Pin className="h-9 w-7 shrink-0" /><span><span className="block text-sm">Pickup point</span><strong>{m.text}</strong></span>
            </button>
          ) : m.kind === 'confirm' ? (
            <div><strong className="block">{m.text}</strong><span className="text-sm">{day(lead.time)} at {clock(lead.time)} · {conns.some((c) => c.status === 'connected') ? 'waiting for an answer' : 'confirmed by both'}</span></div>
          ) : m.text}
        </div>
        <time className="mt-0.5 px-2 text-xs text-mute">{clock(m.at)}</time>
      </div>
    )
  }

  return (
    <div className="flex min-h-0 grow flex-col">
      <div className="flex items-center gap-3 px-4 pb-3">
        <div className="flex -space-x-3">{people.map((p) => <Avatar key={p.id} name={p.name} />)}</div>
        <h2 className="min-w-0 grow truncate font-display text-lg leading-tight">{names} {people.length === 1 && <Verified person={people[0]} />}{people.length > 1 && <span className="block font-sans text-sm font-normal text-mute">Group ride, {people.length + 1} people</span>}</h2>
        <Dropdown label="More" button={<Icon name="dots" />} className="w-52 p-2">
          {(close) => conns.map((c) => (
            <div key={c.id} className="border-b border-ink/15 last:border-0">
              <button type="button" className="min-h-10 w-full rounded-lg px-3 text-left hover:bg-paper" onClick={() => set({ panel: { kind: 'person', id: c.other.post.id } })}>View {c.other.person.name}</button>
              <button type="button" className="min-h-10 w-full rounded-lg px-3 text-left hover:bg-paper" onClick={() => { setReporting(c.other.person.id); close() }}>Report {c.other.person.name}</button>
              <button type="button" className="min-h-10 w-full rounded-lg px-3 text-left text-[#b62a10] hover:bg-paper" onClick={() => { block(c.other.person.id, c.other.person.name) }}>Block {c.other.person.name}</button>
            </div>
          ))}
        </Dropdown>
      </div>

      {editing ? (
        <form className="flex items-center gap-2 border-y-[1.5px] border-ink bg-paper px-4 py-2" onSubmit={(e) => { e.preventDefault(); saveTime(String(new FormData(e.currentTarget).get('time'))) }}>
          <input type="time" name="time" required autoFocus aria-label="Ride time" defaultValue={toInputs(lead.time).time} className="input min-h-10 w-32" />
          <button type="submit" className="abtn lime sm">Save</button>
          <button type="button" className="abtn sm" onClick={() => { setEditing(false); set({ picking: room }) }}>Pickup</button>
          <button type="button" aria-label="Stop editing" className="icon-btn size-9" onClick={() => setEditing(false)}><Icon name="close" className="size-4" /></button>
        </form>
      ) : (
        <button type="button" disabled={!open} onClick={() => setEditing(true)} className="flex items-center gap-3 border-y-[1.5px] border-ink bg-paper px-4 py-2.5 text-left">
          <span className="min-w-0 grow">
            <strong className="block">{day(lead.time)}, {clock(lead.time)}</strong>
            <span className="block truncate text-sm">Pickup: {pickup?.label ?? 'not set'} · {vehicleName(driverPost.vehicle)} · {costTag(driverPost.prefs.cost)}</span>
          </span>
          {open && <span className="text-sm font-semibold underline underline-offset-2">Edit</span>}
        </button>
      )}

      {reporting && (
        <div className="border-b-[1.5px] border-ink p-4">
          <p className="mb-2 font-semibold">What happened?</p>
          <div className="flex flex-wrap gap-2">
            {REASONS.map((r) => <button key={r} type="button" className="chip" onClick={() => { setReporting(null); report(reporting, r) }}>{r}</button>)}
            <button type="button" className="chip border-transparent underline" onClick={() => setReporting(null)}>Cancel</button>
          </div>
        </div>
      )}

      <div className="scroll-slim min-h-0 grow overflow-y-auto p-4" role="log" aria-label={`Messages with ${names}`}>
        <div className="space-y-2">{list.map(bubble)}</div>
        <div ref={end} />
      </div>

      {open ? (
        <div className="shrink-0 border-t-[1.5px] border-ink p-3 short:max-h-28 short:overflow-y-auto short:pb-0">
          {canConfirm && <button type="button" className="abtn lime mb-2 w-full" onClick={() => confirm(room)}>Confirm ride</button>}
          <div className="flex flex-wrap gap-2 [&>*]:mb-2 [&>*]:grow"><TrackButton room={room} className="lime" /><ShareButton conn={lead} /></div>
          {live && (
            <div className="mb-2 flex gap-2">
              <button type="button" aria-pressed={lead.arrival === 'here'} className="chip min-h-10 grow" onClick={() => arrive(room, 'here')}>I&apos;m here</button>
              <button type="button" aria-pressed={lead.arrival === 'late'} className="chip min-h-10 grow" onClick={() => arrive(room, 'late')}>Running late</button>
              <button type="button" className="chip min-h-10 grow" onClick={() => finish(room)}>Finish ride</button>
            </div>
          )}
          <div className="no-bar -mx-3 flex gap-1.5 overflow-x-auto px-3 pb-2">
            <button type="button" className="chip" onClick={() => set({ picking: room })}><Icon name="pin" className="size-4" />Suggest pickup point</button>
            {QUICK.map((q) => <button key={q} type="button" className="chip" onClick={() => send(room, q)}>{q}</button>)}
          </div>
          <form onSubmit={submit} className="flex gap-2 short:sticky short:bottom-0 short:bg-white short:py-1">
            <input className="input" aria-label="Message" placeholder="Message" maxLength={500} autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} />
            <button type="submit" aria-label="Send" disabled={!text.trim()} className="abtn lime size-[46px] shrink-0 p-0"><Icon name="send" /></button>
          </form>
        </div>
      ) : <p className="border-t-[1.5px] border-ink p-4 text-mute">This ride is finished, so the chat is closed.</p>}
    </div>
  )
}
