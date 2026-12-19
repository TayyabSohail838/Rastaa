import type { Metadata } from 'next'
import Link from 'next/link'

export const metadata: Metadata = { title: 'Page not found | Rastaa' }

/** A road that stops before the pin. */
export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center bg-paper px-5 py-10">
      <div className="w-full max-w-[520px]">
        <p className="font-display text-xl tracking-tight">RASTAA</p>
        <svg viewBox="0 0 520 150" aria-hidden className="mt-8 w-full" fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path d="M14 122C90 122 92 52 168 52s84 58 150 58" stroke="#0a0a0a" strokeWidth="26" />
          <path d="M14 122C90 122 92 52 168 52s84 58 150 58" stroke="#b8e600" strokeWidth="5" strokeDasharray="20 16" />
          <path d="M350 110h92" stroke="#9a9a9a" strokeWidth="3" strokeDasharray="2 14" />
          <path d="M480 124s26-27 26-48a26 26 0 1 0-52 0c0 21 26 48 26 48Z" fill="#fff" stroke="#0a0a0a" strokeWidth="4" />
          <circle cx="480" cy="76" r="8" stroke="#0a0a0a" strokeWidth="4" />
        </svg>
        <h1 className="mt-6 font-display text-[clamp(2.2rem,9vw,3.4rem)] leading-none tracking-[-.03em]">This road ends here.</h1>
        <p className="mt-4">The page you were looking for doesn&apos;t exist, or it has moved.</p>
        <div className="mt-7 flex flex-wrap gap-3">
          <Link href="/dashboard" className="btn btn-lime">Open the map</Link>
          <Link href="/" className="btn">Go to the start</Link>
        </div>
      </div>
    </main>
  )
}
