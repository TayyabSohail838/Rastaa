import Link from 'next/link'
import { CHAT, FEATURES, JUNCTION, SCENES } from '@/lib/scenes'
import { FeatureArt } from './FeatureArt'
import { NightSky, ThemeToggle } from './theme'

/** The same story as a flat page, for devices that can't run the 3D road. */
export function StaticStory() {
  return (
    <main className="static-story relative mx-auto max-w-2xl px-5 pb-24">
      <NightSky />
      <div className="relative">
      <header className="flex items-center justify-between py-5">
        <span className="on-sky font-display text-xl tracking-tight">RASTAA</span>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <Link href="/login" className="btn !min-h-11 !px-5 !text-[15px]">Log in</Link>
        </div>
      </header>
      <h1 className="on-sky py-20 text-center font-display text-[19vw] leading-none tracking-[-.05em] sm:text-9xl">RASTAA</h1>
      <div className="relative space-y-14 before:absolute before:inset-y-0 before:left-1/2 before:border-l-2 before:border-dashed before:border-ink">
        {SCENES.filter((s) => s.sign).map((s) => {
          const f = s.sign!.feature
          return (
            <section key={s.id} className={`relative w-[86%] rounded-lg border-2 border-ink bg-paper p-6 ${s.sign!.side === 'right' ? 'ml-auto' : ''}`}>
              <h2 className="font-display text-3xl leading-tight tracking-tight">{s.sign!.text}</h2>
              {f && (
                <>
                  <p className="mt-3">{FEATURES[f].copy}</p>
                  <FeatureArt id={f} className="mt-4 w-32" />
                </>
              )}
              {s.id === 'chat' && (
                <div className="mt-5 flex flex-col items-start gap-2">
                  {CHAT.map((c) => <span key={c.text} className={`bubble ${c.mine ? 'mine' : ''}`}>{c.text}</span>)}
                </div>
              )}
            </section>
          )
        })}
        <ul className="relative rounded-lg border-2 border-ink bg-paper py-4 text-center">
          {JUNCTION.map((j) => <li key={j} className="tag leading-8">{j}</li>)}
        </ul>
      </div>
      <section className="pt-20 text-center">
        <h2 className="on-sky font-display text-5xl tracking-tight">Drop your pin.</h2>
        <div className="mt-6 flex justify-center gap-3">
          <Link href="/login" className="btn">Log in</Link>
          <Link href="/signup" className="btn btn-lime">Sign up</Link>
        </div>
      </section>
      </div>
    </main>
  )
}
