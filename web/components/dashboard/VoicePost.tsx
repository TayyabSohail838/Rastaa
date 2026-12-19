'use client'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { draftFrom } from '@/lib/hear'
import { useApp } from '@/lib/store'
import { Icon } from './Icons'
import { Choice, useDialog } from './ui'

type Heard = { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }
type Ears = {
  lang: string; interimResults: boolean; continuous: boolean
  onresult: ((e: Heard) => void) | null; onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null
  start: () => void; abort: () => void; stop: () => void
}
type EarsClass = new () => Ears
const ears = () => {
  const w = window as unknown as { SpeechRecognition?: EarsClass; webkitSpeechRecognition?: EarsClass }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition
}

const LANGS = [{ value: 'ur-PK', label: 'Urdu' }, { value: 'en-IN', label: 'English' }]
const EXAMPLES: Record<string, string> = { 'ur-PK': 'Kal subah 8 baje Johar Town se LUMS jana hai, sirf ladies', 'en-IN': 'I need a ride from Johar Town to LUMS tomorrow at 8 am' }
const PROBLEMS: Record<string, string> = {
  'not-allowed': 'Allow the microphone in your browser, or type it below.',
  'audio-capture': "We can't find a microphone. Type it below.",
  'no-speech': "We didn't hear anything. Try again, or type it below.",
}

function VoiceBox() {
  const { set } = useApp.getState()
  const [lang, setLang] = useState('ur-PK')
  const [text, setText] = useState('')
  const [state, setState] = useState<'idle' | 'listening' | 'working'>('idle')
  const [problem, setProblem] = useState('')
  const [can] = useState(() => !!ears())
  const mic = useRef<Ears | null>(null)
  const open = useRef(true)
  const close = () => set({ voice: false })
  const box = useDialog<HTMLDivElement>(close)

  const fill = useCallback(async (said: string) => {
    if (said.trim().length < 3) return
    setState('working')
    setProblem('')
    const draft = await draftFrom(said.trim().slice(0, 300), useApp.getState()).catch(() => null)
    if (!open.current) return
    if (draft) return set({ voice: false, draft })
    setState('idle')
    setProblem("We couldn't find a place in that. Say where you start and where you're going.")
  }, [set])

  const listen = useCallback((language: string) => {
    const Class = ears()
    if (!Class) return
    if (mic.current) mic.current.onend = null
    mic.current?.abort()
    const m = (mic.current = new Class())
    m.lang = language
    m.interimResults = true
    m.continuous = false
    let said = ''
    let failed = false
    m.onresult = (e) => {
      said = Array.from(e.results, (r) => r[0].transcript).join(' ')
      setText(said)
    }
    m.onerror = (e) => {
      if (e.error === 'aborted') return
      failed = true
      setProblem(PROBLEMS[e.error] ?? "Speech doesn't work in this browser. Use Chrome, or type it below.")
    }
    m.onend = () => {
      mic.current = null
      if (said && !failed) void fill(said)
      else setState('idle')
    }
    setText('')
    setProblem('')
    setState('listening')
    try { m.start() } catch { setState('idle') }
  }, [fill])

  useEffect(() => {
    open.current = true
    return () => {
      open.current = false
      if (mic.current) mic.current.onend = null
      mic.current?.abort()
    }
  }, [])

  const submit = (e: FormEvent) => { e.preventDefault(); if (state === 'idle') void fill(text) }
  const busy = state === 'working'
  return (
    <div className="fixed inset-0 z-[60] grid place-items-center max-md:items-end md:p-6">
      <div aria-hidden className="absolute inset-0 bg-white/70" onClick={close} />
      <div ref={box} role="dialog" aria-modal tabIndex={-1} aria-labelledby="voice-title" className="float scroll-slim relative max-h-dvh w-full overflow-y-auto p-5 outline-none max-md:rounded-b-none md:w-[460px]">
        <div className="flex items-start justify-between gap-3">
          <h2 id="voice-title" className="font-display text-[28px] leading-none tracking-tight">{can ? 'Say your ride' : 'Describe your ride'}</h2>
          <button type="button" aria-label="Close" className="icon-btn -mr-2 -mt-2" onClick={close}><Icon name="close" className="size-[18px]" /></button>
        </div>
        <p className="mt-2 text-mute">Like: &ldquo;{EXAMPLES[lang]}&rdquo;</p>
        {can && (
          <div className="mt-4 flex items-center gap-4">
            <button
              type="button" disabled={busy} aria-label={state === 'listening' ? 'Stop and use this' : 'Start speaking'} onClick={() => (state === 'listening' ? mic.current?.stop() : listen(lang))}
              className={`relative grid size-[72px] shrink-0 place-items-center rounded-full border-2 border-ink disabled:opacity-50 ${state === 'listening' ? 'bg-ink text-lime' : 'bg-lime'}`}
            >
              {state === 'listening' && <span aria-hidden className="ring-pulse absolute inset-0 rounded-full border-2 border-ink" />}
              <Icon name="mic" className="relative size-8" />
            </button>
            <div>
              <p role="status" className="mb-2 font-semibold">{busy ? 'Filling in your ride…' : state === 'listening' ? 'Listening…' : 'Tap and speak'}</p>
              <Choice label="Language you speak" value={lang} options={LANGS} onChange={(l) => { setLang(l); if (state === 'listening') listen(l) }} />
            </div>
          </div>
        )}
        <form onSubmit={submit} className="mt-4">
          <label className="block font-semibold">{can ? 'Or type it' : 'Your ride'}
            <textarea
              dir="auto" rows={3} maxLength={300} className="input mt-1.5 font-normal" value={text} readOnly={state !== 'idle'} onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.currentTarget.form?.requestSubmit() } }}
            />
          </label>
          {problem && <p role="alert" className="mt-2 font-medium text-[#b62a10]">{problem}</p>}
          {busy && <div className="lane mt-4" />}
          <button type="submit" disabled={state !== 'idle' || text.trim().length < 3} className="abtn lime mt-4 w-full">{busy ? 'One moment…' : 'Fill in my ride'}</button>
          <p className="mt-2 text-center text-sm text-mute">You check everything before it goes live.</p>
        </form>
      </div>
    </div>
  )
}

/** Post a ride with one sentence, spoken or typed. */
export function VoicePost() {
  return useApp((s) => s.voice) ? <VoiceBox /> : null
}
