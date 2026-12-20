'use client'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { checkCode, currentRider, DEMO, demoLogin, googleLogin, LIVE, logIn, logOut, needsGender, PREVIEW, resendCode, saveGender, signInWays, signUp, type Gender } from '@/lib/auth'
import { ride } from '@/lib/ride'
import { useApp } from '@/lib/store'

type Mode = 'login' | 'signup'
type Step = 'details' | 'code' | 'gender' | 'done'

/** Where each step stops on the road (0..1). Sign-up ends at the big pin. */
const STOPS: Record<Mode, Record<Step, number>> = {
  login: { details: 0.28, code: 0.32, gender: 0.34, done: 0.37 },
  signup: { details: 0.935, code: 0.985, gender: 0.99, done: 1 },
}
const STEPS: Step[] = ['details', 'code', 'done']
const stepNo = (s: Step) => Math.max(1, STEPS.indexOf(s)) - (s === 'details' ? 1 : 0)
const RESEND_AFTER = 60
const GENDERS: [Gender, string][] = [['female', 'Woman'], ['male', 'Man'], ['other', 'Other']]

function GoogleMark() {
  return (
    <svg aria-hidden viewBox="0 0 48 48" className="size-5">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  )
}

// Kept between the two pages, so "no account, sign up" doesn't lose the email.
let lastEmail = ''

export function AuthForm({ mode }: { mode: Mode }) {
  const signup = mode === 'signup'
  const router = useRouter()
  const [step, setStep] = useState<Step>('details')
  const [email, setEmail] = useState(lastEmail)
  const [name, setName] = useState('')
  const [gender, setGender] = useState<Gender | null>(null)
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [shown, setShown] = useState(false)
  const [error, setError] = useState<{ field: 'name' | 'email' | 'password' | 'gender' | 'code' | null; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [wait, setWait] = useState(0)
  const [sentAgain, setSentAgain] = useState(false)
  const [google, setGoogle] = useState(false)
  const title = useRef<HTMLHeadingElement>(null)
  const codeInput = useRef<HTMLInputElement>(null)

  useEffect(() => { ride.target = STOPS[mode][step] }, [mode, step])

  // Already signed in on this device: skip the form.
  useEffect(() => {
    let live = true
    // Coming back from Google, go straight on to the map. Read before the address is cleaned up.
    const back = new URLSearchParams(location.search)
    void signInWays().then((on) => { if (live) setGoogle(on.google) })
    void currentRider().then(async (who) => {
      const ask = who !== null && (await needsGender())
      if (!live) return
      if (back.has('from')) history.replaceState(history.state, '', location.pathname)
      if (who === null) {
        if (back.has('from')) setError({ field: null, text: back.get('error') === 'access_denied' ? 'Google sign-in was cancelled.' : "Google sign-in didn't work. Please try again." })
        return
      }
      setName(who)
      if (ask) setStep('gender')
      else if (back.has('from')) router.replace('/dashboard')
      else setStep('done')
    })
    return () => { live = false }
  }, [router])

  // Pressing Back on Google's page brings this one back as it was, so free the buttons.
  useEffect(() => {
    const shown = (e: PageTransitionEvent) => { if (e.persisted) setBusy(false) }
    addEventListener('pageshow', shown)
    return () => removeEventListener('pageshow', shown)
  }, [])

  // Move focus with the steps, for keyboards and screen readers.
  const first = useRef(true)
  useEffect(() => {
    if (first.current) first.current = false
    else if (step === 'code') codeInput.current?.focus()
    else title.current?.focus()
  }, [step])

  useEffect(() => {
    if (!wait) return
    const t = setTimeout(() => setWait(wait - 1), 1000)
    return () => clearTimeout(t)
  }, [wait])

  const enter = async () => {
    setName((await currentRider()) ?? name)
    // In preview there is no account, so hand the sign-up details to the demo dashboard.
    if (PREVIEW) {
      await useApp.persist.rehydrate()
      useApp.getState().setProfile({ email: email.trim(), ...(signup ? { name: name.trim(), gender } : {}) })
      return setStep('done')
    }
    if (await needsGender()) return setStep('gender')
    router.replace('/dashboard')
  }

  const withGoogle = async () => {
    if (busy) return
    setBusy(true)
    setError(null)
    const problem = await googleLogin()
    if (!problem) return // the browser is leaving for Google
    setError({ field: null, text: problem })
    setBusy(false)
  }

  const submitGender = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    if (!gender) return setError({ field: 'gender', text: 'Choose one so women-only rides work.' })
    setBusy(true)
    setError(null)
    const problem = await saveGender(gender)
    if (!problem) return router.replace('/dashboard')
    setError({ field: null, text: problem })
    setBusy(false)
  }

  const tryDemo = async (who: (typeof DEMO)[number][0]) => {
    if (busy) return
    setBusy(true)
    setError(null)
    const problem = await demoLogin(who)
    if (!problem) return router.push('/dashboard')
    setError({ field: null, text: problem })
    setBusy(false)
  }

  const submitDetails = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    const bad = (field: 'name' | 'email' | 'password' | 'gender', text: string) => {
      setError({ field, text })
      document.getElementById(field)?.focus()
    }
    if (signup && name.trim().length < 2) return bad('name', 'Enter your name.')
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return bad('email', 'Enter a full email address, like sara@gmail.com.')
    if (signup ? password.length < 8 : !password) return bad('password', signup ? 'Use at least 8 characters.' : 'Enter your password.')
    if (signup && !gender) return bad('gender', 'Choose one so women-only rides work.')
    setBusy(true)
    setError(null)
    const { problem, code: needsCode } = signup ? await signUp(email.trim(), password, { full_name: name.trim(), gender: gender! }) : await logIn(email.trim(), password)
    if (problem) setError({ field: null, text: problem })
    else if (needsCode) {
      setCode('')
      setSentAgain(false)
      setWait(RESEND_AFTER)
      setStep('code')
    } else await enter()
    setBusy(false)
  }

  const verify = async (token: string) => {
    if (busy) return
    if (token.length < 6) return setError({ field: 'code', text: 'Enter all 6 digits.' })
    setBusy(true)
    setError(null)
    const problem = await checkCode(email.trim(), token)
    if (problem) {
      setCode('')
      setError({ field: 'code', text: problem })
    } else await enter()
    setBusy(false)
  }

  const typeCode = (value: string) => {
    const digits = value.replace(/\D/g, '').slice(0, 6)
    setCode(digits)
    setError(null)
    if (digits.length === 6 && digits !== code) void verify(digits)
  }

  const resend = async () => {
    setBusy(true)
    setError(null)
    const problem = await resendCode(email.trim())
    if (problem) setError({ field: null, text: problem })
    else setWait(RESEND_AFTER)
    setSentAgain(!problem)
    setBusy(false)
  }

  const leave = async () => {
    await logOut()
    setName('')
    setCode('')
    setPassword('')
    setStep('details')
  }

  const firstName = name.trim().split(' ')[0]
  const heading = step === 'details' ? (signup ? 'Join the ride.' : 'Welcome back.') : step === 'code' ? 'Check your email.' : step === 'gender' ? `Welcome${firstName ? `, ${firstName}` : ''}.` : `You're in${firstName ? `, ${firstName}` : ''}.`
  const errorFor = (field: string) => (error?.field === field ? { 'aria-invalid': true as const, 'aria-describedby': 'problem' } : {})
  const problem = error && <p id="problem" role="alert" className="mt-4 rounded-lg border-2 border-ink bg-white px-3 py-2 font-medium">{error.text}</p>

  const genderField = (
    <fieldset className="mt-4" {...errorFor('gender')}>
      <legend className="mb-1.5 font-semibold">I am a</legend>
      <div className="grid grid-cols-3 gap-2">
        {GENDERS.map(([value, label], i) => (
          <label key={value} className="choice">
            <input type="radio" id={i ? undefined : 'gender'} name="gender" value={value} checked={gender === value} onChange={() => setGender(value)} className="sr-only" />
            {label}
          </label>
        ))}
      </div>
      <p className="mt-2 text-sm">Used for women-only rides. You can&apos;t change it later.</p>
    </fieldset>
  )

  return (
    <div className="board-in mx-auto flex w-full max-w-[460px] grow flex-col lg:mx-0">
      <nav aria-label="Account" className="flex">
        {(['login', 'signup'] as Mode[]).map((m) => (
          <Link key={m} href={`/${m}`} className="board-tab" aria-current={m === mode ? 'page' : undefined} onClick={() => { lastEmail = email }}>
            {m === 'login' ? 'Log in' : 'Sign up'}
          </Link>
        ))}
      </nav>

      <div className="board px-5 pb-5 pt-6 sm:px-8 sm:pt-7">
        <h1 ref={title} tabIndex={-1} className="font-display text-[clamp(2rem,9vw,2.7rem)] leading-none tracking-[-.03em] outline-none [overflow-wrap:anywhere]">{heading}</h1>

        {step === 'details' && (
          <form noValidate onSubmit={submitDetails}>
            {google && (
              <>
                <button type="button" disabled={busy} className="btn mt-5 w-full gap-3" onClick={() => void withGoogle()}><GoogleMark />Continue with Google</button>
                <p className="mt-5 flex items-center gap-3 text-sm font-semibold before:grow before:border-t-2 before:border-dashed before:border-ink after:grow after:border-t-2 after:border-dashed after:border-ink">or use your email</p>
              </>
            )}
            {!google && <p className="mt-3">{signup ? 'Find people going your way.' : 'Good to see you again.'}</p>}
            {signup && (
              <>
                <label htmlFor="name" className="mb-1.5 mt-5 block font-semibold">Full name</label>
                <input id="name" className="field" autoComplete="name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} {...errorFor('name')} />
              </>
            )}
            <label htmlFor="email" className="mb-1.5 mt-4 block font-semibold">Email</label>
            <input
              id="email" type="email" inputMode="email" className="field" autoComplete="email" autoCapitalize="none" spellCheck={false}
              placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} {...errorFor('email')}
            />
            <div className="mb-1.5 mt-4 flex items-baseline justify-between">
              <label htmlFor="password" className="font-semibold">Password</label>
              <button type="button" className="text-link text-sm" aria-pressed={shown} onClick={() => setShown(!shown)}>{shown ? 'Hide' : 'Show'}<span className="sr-only"> password</span></button>
            </div>
            <input
              id="password" type={shown ? 'text' : 'password'} className="field" autoComplete={signup ? 'new-password' : 'current-password'} autoCapitalize="none" spellCheck={false}
              maxLength={72} placeholder={signup ? 'At least 8 characters' : undefined} value={password} onChange={(e) => setPassword(e.target.value)} {...errorFor('password')}
            />
            {signup && genderField}
            {problem}
            <button type="submit" disabled={busy} className="btn btn-lime mt-5 w-full">{busy ? 'One moment…' : signup ? 'Create my account' : 'Log in'}</button>
            {LIVE && (
              <div className="mt-5 border-t-2 border-dashed border-ink pt-4">
                <p className="mb-2 font-semibold">Just looking? Try a demo account</p>
                <div className="grid grid-cols-2 gap-2">
                  {DEMO.map(([id, label, does]) => (
                    <button key={id} type="button" disabled={busy} className="choice !h-[60px] content-center leading-snug" onClick={() => void tryDemo(id)}><strong>{label}</strong><span className="text-sm">{does}</span></button>
                  ))}
                </div>
              </div>
            )}
          </form>
        )}

        {step === 'code' && (
          <form noValidate onSubmit={(e) => { e.preventDefault(); void verify(code) }}>
            <p className="mt-3 [overflow-wrap:anywhere]">
              Enter the 6-digit code we sent to <strong>{email.trim()}</strong>.{' '}
              <button type="button" className="text-link" onClick={() => { setError(null); setStep('details') }}>Change email</button>
            </p>
            <div className="code mt-5">
              <input
                ref={codeInput} aria-label="6-digit code" inputMode="numeric" autoComplete="one-time-code" value={code}
                onChange={(e) => typeCode(e.target.value)} {...errorFor('code')}
              />
              {Array.from({ length: 6 }, (_, i) => (
                <span key={i} aria-hidden className={`code-box pointer-events-none ${i === Math.min(code.length, 5) ? 'now' : ''}`}>{code[i]}</span>
              ))}
            </div>
            {problem}
            <button type="submit" disabled={busy} className="btn btn-lime mt-5 w-full">{busy ? 'One moment…' : signup ? 'Create my account' : 'Log in'}</button>
            <p className="mt-4 text-center" aria-live="polite">
              {sentAgain && wait > 0 && 'New code sent. '}
              <button type="button" className="text-link min-h-11" disabled={busy || wait > 0} onClick={resend}>
                {wait > 0 ? <span aria-live="off">Send again in {wait}s</span> : 'Send a new code'}
              </button>
            </p>
          </form>
        )}

        {step === 'gender' && (
          <form noValidate onSubmit={submitGender}>
            <p className="mt-3">One last thing before the map.</p>
            {genderField}
            {problem}
            <button type="submit" disabled={busy} className="btn btn-lime mt-5 w-full">{busy ? 'One moment…' : 'Open the map'}</button>
          </form>
        )}

        {step === 'done' && (
          <>
            <p className="mt-3">{PREVIEW ? 'This is a preview, so no account was made. You can still try everything.' : "You're logged in."}</p>
            <Link href="/dashboard" className="btn btn-lime mt-6 w-full">Open the map</Link>
            <button type="button" className="text-link mt-3 min-h-11 w-full" onClick={leave}>{PREVIEW ? 'Start over' : 'Log out'}</button>
          </>
        )}

        {/* The trip so far: a lime dot on a small road. */}
        <div className="mt-5 flex items-center gap-4">
          <span className="sr-only">Step {stepNo(step) + 1} of 3</span>
          <div aria-hidden className="relative h-3 grow">
            <span className="absolute inset-x-0 top-1/2 border-t-2 border-dashed border-ink" />
            <span className="absolute top-0 size-3 rounded-full border-2 border-ink bg-lime transition-[left] duration-700" style={{ left: `calc(${stepNo(step) * 50}% - ${stepNo(step) * 6}px)` }} />
          </div>
          {PREVIEW && <span className="tag">Preview mode</span>}
        </div>
      </div>
      <div aria-hidden className="flex min-h-10 grow justify-between px-[16%]"><span className="board-post" /><span className="board-post" /></div>
    </div>
  )
}
