import Link from 'next/link'
import { AuthBackdrop } from '@/components/auth/AuthBackdrop'

/** The road stays mounted here, so switching between log in and sign up is one continuous ride. */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <AuthBackdrop />
      <header className="absolute inset-x-0 top-2 z-20 flex px-5 py-3 sm:px-8">
        <Link href="/" aria-label="Rastaa, back to the road" className="flex min-h-11 items-center font-display text-xl tracking-tight">
          <span className="-mx-2 rounded bg-white/85 px-2 py-1">RASTAA</span>
        </Link>
      </header>
      <main className="relative z-10 flex min-h-dvh flex-col px-4 pt-24 sm:px-8 lg:pl-[7vw]">{children}</main>
    </>
  )
}
