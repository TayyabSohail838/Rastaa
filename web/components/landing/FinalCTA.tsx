'use client'
import Link from 'next/link'
import { useUI } from '@/lib/ride'
import { FEATURE_ORDER, FEATURES } from '@/lib/scenes'
import { TabIcon } from './FeatureArt'

export function FinalCTA() {
  const on = useUI((s) => s.arrived)
  return (
    <section aria-label="Get started" className={`overlay pointer-events-none fixed inset-x-0 bottom-0 z-40 flex flex-col items-center px-4 text-center ${on ? '' : 'off'}`}>
      <h2 className="on-sky font-display text-[clamp(3rem,9vw,8rem)] leading-[.95] tracking-[-.035em]">Drop your pin.</h2>
      <div className="pointer-events-auto mt-6 flex gap-3">
        <Link href="/login" className="btn">Log in</Link>
        <Link href="/signup" className="btn btn-lime">Sign up</Link>
      </div>
      <ul className="pointer-events-auto mt-8 flex w-full max-w-3xl justify-center">
        {FEATURE_ORDER.map((id) => (
          <li key={id} className="-ml-0.5 flex-1">
            <button
              type="button" onClick={() => useUI.getState().set({ card: id })}
              className="flex h-14 w-full translate-y-1 items-center justify-center gap-2 rounded-t-xl border-2 border-ink bg-paper px-2 font-semibold transition-transform hover:translate-y-0 max-sm:text-[13px]"
            >
              <TabIcon id={id} className="size-5 shrink-0" />{FEATURES[id].title}
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
