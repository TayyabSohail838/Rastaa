'use client'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { motion, MotionConfig } from 'motion/react'
import { account, demoLogin, logOut } from '@/lib/auth'
import { startLive } from '@/lib/backend'
import { FALLBACK, locate } from '@/lib/places'
import { useApp } from '@/lib/store'
import { AppCursor } from './AppCursor'
import { Icon, type IconName } from './Icons'
import { LiveMap } from './LiveMap'
import { MatchesPanel, newPost, TimeSlider } from './MatchesPanel'
import { Toasts } from './Notifications'
import { PostModal } from './PostModal/PostModal'
import { SidePanel } from './SidePanel'
import { TopBar } from './TopBar'
import { VoicePost } from './VoicePost'
import { Lanes } from './ui'

const NAV: [string, string, IconName][] = [['/dashboard', 'Map', 'map'], ['/rides', 'My rides', 'rides'], ['/ride-again', 'Ride again', 'again'], ['/impact', 'Impact', 'impact'], ['/profile', 'Profile', 'profile']]

function LeftRail() {
  const path = usePathname()
  return (
    <nav aria-label="Main" className="float pointer-events-auto absolute z-30 flex max-md:inset-x-0 max-md:bottom-0 max-md:h-[60px] max-md:rounded-none max-md:border-x-0 max-md:border-b-0 md:left-3 md:top-[84px] md:flex-col md:gap-1 md:p-1.5 short:md:left-2 short:md:top-[68px]">
      {NAV.map(([href, label, icon]) => (
        <Link key={href} href={href} aria-current={path === href ? 'page' : undefined} className="group relative flex items-center justify-center max-md:flex-1 max-md:flex-col max-md:gap-0.5 md:size-[45px]">
          {path === href && <motion.span layoutId="nav" transition={{ duration: 0.25, ease: 'easeOut' }} className="absolute rounded-xl bg-lime max-md:top-1 max-md:h-7 max-md:w-12 md:inset-0 md:border-[1.5px] md:border-ink" />}
          <Icon name={icon} className="relative size-[22px]" />
          <span className="relative text-xs font-medium md:pointer-events-none md:absolute md:left-full md:ml-3 md:rounded-md md:bg-ink md:px-2 md:py-1 md:text-sm md:whitespace-nowrap md:text-white md:opacity-0 md:transition-opacity md:group-hover:opacity-100 md:group-focus-visible:opacity-100">{label}</span>
        </Link>
      ))}
    </nav>
  )
}

/** The map stays mounted here, so moving between sections never reloads it. */
export default function Shell({ children }: { children: ReactNode }) {
  const path = usePathname()
  const router = useRouter()
  const [ready, setReady] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const { mode, picking, location, set } = useApp()
  const started = useRef(false)
  const onMap = path === '/dashboard'
  // A tracked ride needs the map, so on phones the list and its controls step aside.
  const tracking = useApp((s) => s.panel?.kind === 'track')
  // On tablets the side panel and the list don't fit next to each other.
  const side = useApp((s) => !!s.panel)

  useEffect(() => {
    if (!started.current) {
      started.current = true
      void (async () => {
        let who = await account()
        // On your own computer /dashboard opens straight away, as a demo person. The real site asks you to log in.
        if (who === 'signed-out' && process.env.NODE_ENV === 'development' && !(await demoLogin('fatima'))) who = await account()
        if (who === 'signed-out') return router.replace('/login')
        if (who) {
          const failed = await startLive()
          if (failed === 'signed-out') {
            await logOut()
            return router.replace('/login')
          }
          if (failed) return setProblem(failed)
        } else {
          await useApp.persist.rehydrate()
          useApp.getState().resume()
        }
        const s = useApp.getState()
        setReady(true)
        const saved = () => s.profile.places[0] ?? s.posts[0]?.from ?? FALLBACK
        // If the permission question stays unanswered, show the map anyway.
        const wait = setTimeout(() => useApp.getState().setCenter(saved(), 'denied'), 8000)
        const spot = await locate()
        clearTimeout(wait)
        useApp.getState().setCenter(spot ?? saved(), spot ? 'ok' : 'denied')
      })()
    }
    const t = setInterval(() => useApp.getState().tick(), 15000)
    return () => clearInterval(t)
  }, [router])

  useEffect(() => {
    if (!picking) return
    if (path !== '/dashboard') router.push('/dashboard')
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); set({ picking: null }) } }
    addEventListener('keydown', esc)
    return () => removeEventListener('keydown', esc)
  }, [picking, path, router, set])

  if (problem) return <Splash problem={problem} />
  if (!ready) return <Splash />
  return (
    <MotionConfig reducedMotion="user">
      <div className="fixed inset-0 overflow-hidden">
        <LiveMap />
        <div className="pointer-events-none absolute inset-0 [&>*]:pointer-events-auto">
          <TopBar />
          {!picking && (
            <>
              <LeftRail />
              <div className={tracking ? 'contents max-lg:hidden' : side ? 'contents md:max-lg:hidden' : 'contents'}>
                {onMap && <MatchesPanel />}
                {onMap && location !== 'asking' && (
                  <div className="absolute z-10 max-md:inset-x-3 max-md:top-[82px] md:bottom-[76px] md:left-[446px] md:w-[min(400px,calc(100vw-460px))] lg:bottom-3 lg:w-[min(400px,calc(100vw-650px))]"><TimeSlider /></div>
                )}
                {onMap && (
                  <div className="absolute right-3 z-20 flex gap-2 max-md:hidden md:bottom-3">
                    <button type="button" onClick={() => set({ voice: true })} className="abtn min-h-[52px] px-5 text-base shadow-[0_6px_24px_rgb(10_10_10/0.18)]"><Icon name="mic" />Say it</button>
                    <button type="button" onClick={newPost} className="abtn lime min-h-[52px] px-6 text-base shadow-[0_6px_24px_rgb(10_10_10/0.18)]"><Icon name="plus" />{mode === 'need' ? 'Post a request' : 'Post a trip'}</button>
                  </div>
                )}
                {onMap && (
                  <div className="absolute right-3 top-[134px] z-20 flex gap-2 md:hidden">
                    <button type="button" onClick={() => set({ voice: true })} aria-label="Say your ride" className="abtn size-11 p-0 shadow-[0_6px_24px_rgb(10_10_10/0.18)]"><Icon name="mic" /></button>
                    <button type="button" onClick={newPost} aria-label={mode === 'need' ? 'Post a request' : 'Post a trip'} className="abtn lime min-h-11 px-4 shadow-[0_6px_24px_rgb(10_10_10/0.18)]"><Icon name="plus" />Post</button>
                  </div>
                )}
              </div>
              {!onMap && children}
            </>
          )}
          {onMap && location === 'denied' && !picking && <NoLocation />}
          {picking && (
            <div role="status" className="float absolute left-1/2 top-[84px] z-30 flex w-max max-w-[calc(100vw-24px)] -translate-x-1/2 items-center gap-3 py-2 pl-4 pr-2">
              <strong>Tap the map where you want to meet</strong><button type="button" className="abtn sm" onClick={() => set({ picking: null })}>Cancel</button>
            </div>
          )}
          <SidePanel />
        </div>
        <PostModal />
        <VoicePost />
        <Toasts />
        <AppCursor />
      </div>
    </MotionConfig>
  )
}

function NoLocation() {
  const [gone, setGone] = useState(false)
  const posts = useApp((s) => s.posts.length)
  if (gone || posts) return null
  return (
    <div role="status" className="float absolute left-1/2 z-20 flex w-max max-w-[calc(100vw-24px)] -translate-x-1/2 items-center gap-3 py-2 pl-4 pr-2 max-md:top-[190px] md:top-[84px]">
      <span>We can&apos;t see your location. Set your start point instead.</span>
      <button type="button" className="abtn sm" onClick={newPost}>Set start</button>
      <button type="button" aria-label="Dismiss" className="icon-btn size-9" onClick={() => setGone(true)}><Icon name="close" className="size-4" /></button>
    </div>
  )
}

export const Splash = ({ problem }: { problem?: string }) => (
  <div className="grid min-h-dvh place-items-center bg-paper"><div className="w-56"><p className="font-display text-3xl">RASTAA</p>{problem ? <><p role="alert" className="my-4">{problem}</p><button type="button" className="abtn lime" onClick={() => location.reload()}>Try again</button></> : <Lanes label="Loading the map" />}</div></div>
)
