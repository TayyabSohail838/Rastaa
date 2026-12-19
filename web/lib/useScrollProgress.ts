'use client'
import { useEffect, type RefObject } from 'react'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import Lenis from 'lenis'
import { ride, sceneSync, useUI } from './rideSync'

let lenis: Lenis | null = null

export function rideTo(progress: number) {
  const y = progress * (document.documentElement.scrollHeight - window.innerHeight)
  if (lenis) lenis.scrollTo(y, { duration: 2.2 })
  else window.scrollTo({ top: y })
}

/** Tall scroll container -> ride.target (0..1). Lenis smooths the wheel, ScrollTrigger measures. */
export function useScrollProgress(track: RefObject<HTMLElement | null>) {
  useEffect(() => {
    gsap.registerPlugin(ScrollTrigger)
    let tick: ((t: number) => void) | undefined
    if (!ride.reduced) {
      lenis = new Lenis()
      lenis.on('scroll', ScrollTrigger.update)
      tick = (t) => lenis?.raf(t * 1000)
      gsap.ticker.add(tick)
      gsap.ticker.lagSmoothing(0)
    }
    const st = ScrollTrigger.create({
      trigger: track.current,
      start: 'top top',
      end: 'bottom bottom',
      onUpdate: (s) => sceneSync(s.progress),
      onRefresh: (s) => sceneSync(s.progress),
    })
    // The road stops while a card is open.
    const unsub = useUI.subscribe((s, prev) => {
      if (s.card !== prev.card) s.card ? lenis?.stop() : lenis?.start()
    })
    return () => {
      unsub()
      st.kill()
      if (tick) gsap.ticker.remove(tick)
      lenis?.destroy()
      lenis = null
    }
  }, [track])
}
