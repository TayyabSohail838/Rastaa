'use client'
import { AnimatePresence, motion } from 'motion/react'
import { ago } from '@/lib/format'
import { useApp } from '@/lib/store'
import type { Notice, PanelRef } from '@/lib/types'
import { Icon, type IconName } from './Icons'
import { Dropdown } from './TopBar'

const ICONS: Record<Notice['kind'], IconName> = { match: 'map', request: 'person', accepted: 'check', message: 'send', reminder: 'rides', starting: 'bike', rate: 'again' }

export function Notifications() {
  const notices = useApp((s) => s.notices)
  const set = useApp((s) => s.set)
  const unread = notices.filter((x) => !x.read).length
  const today = new Date().setHours(0, 0, 0, 0)
  const groups = [['Today', notices.filter((x) => x.at >= today)], ['Earlier', notices.filter((x) => x.at < today)]] as const
  const open = (id: string, panel?: PanelRef) =>
    set({ notices: notices.map((x) => (x.id === id ? { ...x, read: true } : x)), ...(panel ? { panel } : {}) })

  return (
    <Dropdown
      label={unread ? `Notifications, ${unread} new` : 'Notifications'} className="w-[min(340px,calc(100vw-24px))] max-sm:-right-1"
      button={<><Icon name="bell" />{unread > 0 && <span className="absolute right-0 top-0 grid h-[18px] min-w-[18px] place-items-center rounded-full border-[1.5px] border-ink bg-lime px-0.5 text-[11px] font-bold leading-none">{unread}</span>}</>}
    >
      {(close) => (
        <>
          <div className="flex items-center justify-between px-4 pb-1 pt-3">
            <h2 className="font-display text-lg">Notifications</h2>
            {unread > 0 && <button type="button" className="text-link text-sm" onClick={() => set({ notices: notices.map((x) => ({ ...x, read: true })) })}>Mark all read</button>}
          </div>
          <div className="scroll-slim max-h-[min(420px,60vh)] overflow-y-auto p-2">
            {!notices.length && <p className="px-2 pb-3 pt-1 text-mute">Nothing yet. Matches, requests and messages will show up here.</p>}
            {groups.map(([title, list]) => list.length > 0 && (
              <section key={title}>
                <h3 className="tag px-2 py-1 text-mute">{title}</h3>
                {list.map((x) => (
                  <button key={x.id} type="button" onClick={() => { open(x.id, x.open); close() }} className="flex w-full items-start gap-3 rounded-lg p-2 text-left hover:bg-paper">
                    <span className={`mt-0.5 grid size-8 shrink-0 place-items-center rounded-full border-[1.5px] border-ink ${x.read ? 'bg-white' : 'bg-lime'}`}><Icon name={ICONS[x.kind]} className="size-4" /></span>
                    <span className="min-w-0"><span className={`block [overflow-wrap:anywhere] ${x.read ? '' : 'font-semibold'}`}>{x.text}</span><span className="text-sm text-mute">{ago(x.at)}</span></span>
                  </button>
                ))}
              </section>
            ))}
          </div>
        </>
      )}
    </Dropdown>
  )
}

export function Toasts() {
  const toasts = useApp((s) => s.toasts)
  const set = useApp((s) => s.set)
  return (
    <div aria-live="polite" className="pointer-events-none fixed right-3 top-[84px] z-[70] flex w-[min(320px,calc(100vw-24px))] flex-col gap-2">
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.button
            key={t.id} layout type="button" initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 40 }} transition={{ duration: 0.25, ease: 'easeOut' }}
            onClick={() => set({ toasts: toasts.filter((x) => x.id !== t.id), ...(t.open ? { panel: t.open } : {}) })}
            className="float pointer-events-auto flex items-center gap-3 p-3 text-left font-medium"
          >
            <span className="grid size-8 shrink-0 place-items-center rounded-full border-[1.5px] border-ink bg-lime"><Icon name={ICONS[t.kind]} className="size-4" /></span>
            <span className="min-w-0 [overflow-wrap:anywhere]">{t.text}</span>
          </motion.button>
        ))}
      </AnimatePresence>
    </div>
  )
}
