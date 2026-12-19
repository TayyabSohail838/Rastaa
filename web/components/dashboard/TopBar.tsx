'use client'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { motion } from 'motion/react'
import { logOut } from '@/lib/auth'
import { stopLive } from '@/lib/backend'
import { useApp } from '@/lib/store'
import type { Mode } from '@/lib/types'
import { Chats } from './Chats'
import { Icon } from './Icons'
import { Notifications } from './Notifications'
import { PlaceInput } from './PlaceInput'
import { Avatar } from './ui'

const MODES: [Mode, string][] = [['need', 'Need a ride'], ['going', "I'm going"]]

export function ModeToggle() {
  const mode = useApp((s) => s.mode)
  const set = useApp((s) => s.set)
  const router = useRouter()
  return (
    <div role="radiogroup" aria-label="What do you want to do?" className="flex rounded-full border-[1.5px] border-ink bg-white p-[3px]">
      {MODES.map(([m, label]) => (
        <button
          key={m} type="button" role="radio" aria-checked={mode === m} tabIndex={mode === m ? 0 : -1}
          onClick={() => {
            set({ mode: m, hover: null, filters: [], leavingBy: 180, panel: null })
            if (location.pathname !== '/dashboard') router.push('/dashboard')
          }}
          onKeyDown={(e) => {
            if (!e.key.startsWith('Arrow')) return
            e.preventDefault()
            const next = (e.currentTarget.nextElementSibling ?? e.currentTarget.previousElementSibling) as HTMLElement
            next.click()
            next.focus()
          }}
          className="relative flex h-9 items-center gap-1.5 rounded-full px-4 font-semibold max-sm:px-2.5 max-sm:text-[13px]"
        >
          {mode === m && <motion.span layoutId="mode" transition={{ duration: 0.3, ease: 'easeOut' }} className="absolute inset-0 rounded-full border-[1.5px] border-ink bg-lime" />}
          <Icon name={m === 'need' ? 'person' : 'bike'} className="relative size-4 max-sm:hidden" />
          <span className="relative whitespace-nowrap">{label}</span>
        </button>
      ))}
    </div>
  )
}

/** A button with a panel under it. Closes on Escape, on an outside click, and when the content asks. */
export function Dropdown({ label, button, children, className = '' }: { label: string; button: ReactNode; children: (close: () => void) => ReactNode; className?: string }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      setOpen(false)
      box.current?.querySelector('button')?.focus()
    }
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', key)
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', key) }
  }, [open])
  return (
    <div ref={box} className="relative">
      <button type="button" aria-label={label} aria-expanded={open} className="icon-btn" onClick={() => setOpen(!open)}>{button}</button>
      {open && (
        <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18, ease: 'easeOut' }} className={`float absolute right-0 top-full z-50 mt-2 ${className}`}>
          {children(() => setOpen(false))}
        </motion.div>
      )}
    </div>
  )
}

export function useLogOut() {
  const router = useRouter()
  return async () => {
    await stopLive()
    await logOut()
    useApp.getState().reset()
    router.push('/')
  }
}

export function TopBar() {
  const profile = useApp((s) => s.profile)
  const set = useApp((s) => s.set)
  const router = useRouter()
  const [q, setQ] = useState('')
  const leave = useLogOut()
  return (
    <header className="float absolute inset-x-3 top-3 z-30 flex h-[60px] items-center gap-3 px-2 sm:pl-4 short:inset-x-2 short:top-2 short:h-[52px]">
      <Link href="/dashboard" aria-label="Rastaa, map" className="font-display text-xl tracking-tight max-sm:text-[15px] max-[420px]:hidden">RASTAA</Link>
      <div className="md:absolute md:left-1/2 md:-translate-x-1/2"><ModeToggle /></div>
      <div className="ml-auto flex items-center gap-1">
        <div className="w-56 max-lg:hidden xl:w-72">
          <PlaceInput
            id="map-search" label="Search a place" hideLabel placeholder="Search a place" value={null} text={q} onText={setQ}
            onPick={(p) => { set({ found: p, fly: p }); setQ(''); if (location.pathname !== '/dashboard') router.push('/dashboard') }}
          />
        </div>
        <Chats />
        <Notifications />
        <span className="max-md:hidden">
          <Dropdown label="Your account" button={<Avatar name={profile.name || 'You'} className="size-9 text-sm" />} className="w-56 p-2">
            {(close) => (
              <>
                <p className="truncate px-3 pt-2 font-semibold">{profile.name || 'You'}</p>
                <p className="truncate px-3 pb-2 text-sm text-mute">{profile.email || 'Demo account'}</p>
                <Link href="/profile" onClick={close} className="flex min-h-10 items-center rounded-lg px-3 hover:bg-paper">Profile and settings</Link>
                <Link href="/" className="flex min-h-10 items-center rounded-lg px-3 hover:bg-paper">Back to the road</Link>
                <button type="button" onClick={() => void leave()} className="flex min-h-10 w-full items-center rounded-lg px-3 hover:bg-paper">Log out</button>
              </>
            )}
          </Dropdown>
        </span>
      </div>
    </header>
  )
}
