'use client'
import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { useApp } from '@/lib/store'
import { ChatPanel } from './ChatPanel'
import { ConnectPanel } from './ConnectPanel'
import { Icon } from './Icons'
import { TrackPanel } from './TrackPanel'

/** Slides in on the right for a person, a chat or a live ride. Full screen on phones, except a live ride, which needs the map. */
export function SidePanel() {
  const panel = useApp((s) => (s.picking ? null : s.panel))
  const set = useApp((s) => s.set)
  const [wide, setWide] = useState(false)
  const box = useRef<HTMLElement>(null)
  const key = panel && `${panel.kind}${panel.id}`

  useEffect(() => {
    if (!key) return
    box.current?.focus({ preventScroll: true })
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented && !useApp.getState().draft) set({ panel: null }) }
    addEventListener('keydown', esc)
    return () => removeEventListener('keydown', esc)
  }, [key, set])

  return (
    <AnimatePresence>
      {panel && (
        <motion.aside
          ref={box} key="side" tabIndex={-1} aria-label={panel.kind === 'chat' ? 'Chat' : panel.kind === 'track' ? 'Live ride' : 'Ride details'}
          initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 40 }} transition={{ duration: 0.25, ease: 'easeOut' }}
          className={`float pointer-events-auto absolute z-40 flex flex-col outline-none short:overflow-y-auto short:md:bottom-2 short:md:right-2 short:md:top-[68px] ${panel.kind === 'track' ? 'max-md:inset-x-0 max-md:bottom-0 max-md:max-h-[55dvh] short:max-md:max-h-[60dvh] max-md:rounded-b-none max-md:border-x-0 max-md:border-b-0' : 'max-md:inset-0 max-md:rounded-none max-md:border-0'} md:bottom-[76px] md:right-3 md:top-[84px] md:transition-[width] md:duration-200 ${panel.kind === 'chat' && wide ? 'md:w-[min(640px,calc(100vw-110px))]' : 'md:w-[372px]'}`}
        >
          <div className="flex shrink-0 justify-end gap-1 p-2 short:p-0.5">
            {panel.kind === 'chat' && <button type="button" aria-label={wide ? 'Make chat narrower' : 'Make chat wider'} aria-pressed={wide} className="icon-btn max-md:hidden" onClick={() => setWide(!wide)}><Icon name="wide" className="size-[18px]" /></button>}
            <button type="button" aria-label="Close" className="icon-btn" onClick={() => set({ panel: null })}><Icon name="close" className="size-[18px]" /></button>
          </div>
          {panel.kind === 'chat' ? <ChatPanel key={panel.id} room={panel.id} /> : panel.kind === 'track' ? <TrackPanel key={panel.id} room={panel.id} /> : <ConnectPanel key={panel.id} id={panel.id} />}
        </motion.aside>
      )}
    </AnimatePresence>
  )
}
