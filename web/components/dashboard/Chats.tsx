'use client'
import { ago, day } from '@/lib/format'
import { isSeated, useApp } from '@/lib/store'
import type { Connection, Message } from '@/lib/types'
import { Icon } from './Icons'
import { Dropdown } from './TopBar'
import { Avatar } from './ui'

type Room = { id: string; names: string[]; open: boolean; last?: Message; at: number; unread: string[] }

/** Every chat you have had, running ones first. Finished ones can still be read. */
export function Chats() {
  const conns = useApp((s) => s.conns)
  const messages = useApp((s) => s.messages)
  const notices = useApp((s) => s.notices)
  const set = useApp((s) => s.set)
  const read = useApp((s) => s.readNotices)

  const byRoom = new Map<string, Connection[]>()
  for (const c of conns) if (isSeated(c) || c.status === 'done') byRoom.set(c.room, [...(byRoom.get(c.room) ?? []), c])
  const rooms: Room[] = [...byRoom].map(([id, list]) => {
    const last = messages.filter((m) => m.room === id).at(-1)
    return {
      id, last,
      names: [...new Set(list.map((c) => c.other.person.name))],
      open: list.some(isSeated),
      at: last?.at ?? Math.max(...list.map((c) => Date.parse(c.time))),
      unread: notices.filter((x) => !x.read && x.open?.kind === 'chat' && x.open.id === id).map((x) => x.id),
    }
  }).sort((a, b) => Number(b.open) - Number(a.open) || b.at - a.at)
  const unread = rooms.filter((r) => r.unread.length).length

  return (
    <Dropdown
      label={unread ? `Chats, ${unread} unread` : 'Chats'} className="w-[min(340px,calc(100vw-24px))] max-sm:-right-[50px]"
      button={<><Icon name="chat" />{unread > 0 && <span className="absolute right-0 top-0 grid h-[18px] min-w-[18px] place-items-center rounded-full border-[1.5px] border-ink bg-lime px-0.5 text-[11px] font-bold leading-none">{unread}</span>}</>}
    >
      {(close) => (
        <>
          <h2 className="px-4 pb-1 pt-3 font-display text-lg">Chats</h2>
          <div className="scroll-slim max-h-[min(420px,60vh)] overflow-y-auto p-2">
            {!rooms.length && <p className="px-2 pb-3 pt-1 text-mute">No chats yet. A chat opens when you and another rider connect.</p>}
            {rooms.map((r) => (
              <button
                key={r.id} type="button"
                onClick={() => { if (r.unread.length) read(r.unread); set({ panel: { kind: 'chat', id: r.id } }); close() }}
                className="flex w-full items-center gap-3 rounded-lg p-2 text-left hover:bg-paper"
              >
                <Avatar name={r.names[0]} />
                <span className="min-w-0 grow">
                  <span className="flex items-baseline gap-2">
                    <strong className="min-w-0 grow truncate">{r.names.join(', ')}</strong>
                    <span className="shrink-0 text-xs text-mute">{r.last ? ago(r.last.at) : day(r.at)}</span>
                  </span>
                  <span className={`block truncate text-sm ${r.unread.length ? 'font-semibold' : 'text-mute'}`}>
                    {!r.open && 'Finished · '}{r.last ? `${r.last.from === 'me' ? 'You: ' : ''}${r.last.text}` : 'No messages'}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </>
      )}
    </Dropdown>
  )
}
