'use client'
import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { clock, costTag, day, DAYS, flexTag, toInputs, vehicleName } from '@/lib/format'
import { roadRoute } from '@/lib/places'
import { useApp, type Draft } from '@/lib/store'
import type { Flex } from '@/lib/types'
import { Arrow, Icon } from '../Icons'
import { PlaceInput } from '../PlaceInput'
import { Choice, Stepper, Switch, useDialog } from '../ui'
import { PickMap } from './PickMap'
import { PrefFields } from './PrefFields'
import { schema, startValues, STEP_FIELDS, toPrefs, type Form } from './schema'

const STEPS = ['Where?', 'When?', 'Ride details', 'Preferences', 'Review']
const LAST = STEPS.length - 1

/** The steps as a small road, with the lime arrow driving along it. */
const RoadProgress = ({ step }: { step: number }) => (
  <div className="relative mx-3 h-9" role="img" aria-label={`Step ${step + 1} of ${STEPS.length}`}>
    <span className="absolute inset-x-0 top-1/2 border-t-2 border-dashed border-ink" />
    {STEPS.map((s, i) => <span key={s} className={`absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-ink ${i < step ? 'bg-ink' : 'bg-white'}`} style={{ left: `${(i / LAST) * 100}%` }} />)}
    <motion.span initial={false} animate={{ left: `${(step / LAST) * 100}%` }} transition={{ duration: 0.45, ease: 'easeInOut' }} className="absolute top-1/2 -ml-3 -mt-3.5"><Arrow fill="#b8e600" turn={90} className="h-7 w-6" /></motion.span>
  </div>
)

const Problem = ({ children }: { children?: string }) => (children ? <p role="alert" className="mt-1.5 text-sm font-medium text-[#b62a10]">{children}</p> : null)

function Ticket({ v }: { v: Form }) {
  const at = `${v.date}T${v.time}`
  const who = v.gender === 'women' ? 'Women only' : v.gender === 'men' ? 'Men only' : 'Anyone'
  const cells: [string, string][] = [
    ['When', `${day(at)} ${clock(at)}`], ['Flexible', flexTag(v.flexMin)],
    v.mode === 'going' ? ['Ride', `${vehicleName(v.vehicle)}, ${v.seats} free`] : ['Seats', `Needs ${v.seats}`], ['Cost', costTag(toPrefs(v).cost)],
    ['Rides with', who], ['Verified', v.verifiedOnly ? (v.sameUni ? 'Same uni' : 'Students only') : 'Not required'],
  ]
  return (
    <div className="card relative overflow-hidden">
      <div className="flex items-center justify-between border-b-[1.5px] border-ink bg-lime px-5 py-2.5"><strong className="font-display">RASTAA</strong><span className="tag">{v.mode === 'need' ? 'Need a ride' : "I'm going"}</span></div>
      <div className="px-5 py-4">
        <p className="font-display text-2xl leading-tight [overflow-wrap:anywhere]">{v.from?.label}</p>
        <div aria-hidden className="my-2 flex items-center gap-2"><span className="grow border-t-2 border-dashed border-ink" /><Arrow fill="#b8e600" turn={90} className="h-6 w-5" /></div>
        <p className="text-right font-display text-2xl leading-tight [overflow-wrap:anywhere]">{v.to?.label}</p>
      </div>
      <div aria-hidden className="relative border-t-2 border-dashed border-ink">
        <span className="absolute -left-3 -top-3 size-6 rounded-full border-[1.5px] border-ink bg-white" /><span className="absolute -right-3 -top-3 size-6 rounded-full border-[1.5px] border-ink bg-white" />
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 px-5 py-4">
        {cells.map(([k, val]) => <div key={k}><dt className="text-sm text-mute">{k}</dt><dd className="font-semibold">{val}</dd></div>)}
        {v.repeats && <div className="col-span-2"><dt className="text-sm text-mute">Repeats</dt><dd className="font-semibold">{[...v.repeatDays].sort().map((d) => DAYS[d]).join(', ')}</dd></div>}
        {v.notes && <div className="col-span-2"><dt className="text-sm text-mute">Note, shown after you connect</dt><dd className="[overflow-wrap:anywhere]">{v.notes}</dd></div>}
      </dl>
    </div>
  )
}

function Popup({ draft }: { draft: Draft }) {
  const { profile, center, set, publish } = useApp()
  const form = useForm<Form>({ resolver: zodResolver(schema), defaultValues: startValues(draft, profile.prefs) })
  const v = form.watch()
  const { errors, isDirty } = form.formState
  const [step, setStep] = useState(draft.startAt ?? 0)
  const [text, setText] = useState({ from: draft.from?.label ?? (draft.said?.from ?? ''), to: draft.to?.label ?? (draft.said?.to ?? '') })
  const [pick, setPick] = useState<'from' | 'to' | null>(null)
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const title = useRef<HTMLHeadingElement>(null)

  const put = <K extends keyof Form>(k: K, value: Form[K]) => form.setValue(k, value as never, { shouldDirty: true, shouldValidate: !!errors[k] })
  const leave = () => {
    if (pick) setPick(null)
    else if (isDirty || text.from || text.to) setAsking(!asking)
    else set({ draft: null })
  }
  const box = useDialog<HTMLDivElement>(leave)
  const first = useRef(true)
  useEffect(() => {
    if (first.current) first.current = false
    else title.current?.focus()
  }, [step])

  const next = async () => {
    if (!(await form.trigger(STEP_FIELDS[step]))) return
    setStep(step + 1)
  }
  const goLive = async () => {
    if (busy || !v.from || !v.to) return
    // Time may have passed while the popup was open.
    if (!(await form.trigger())) return setStep(Math.max(0, STEP_FIELDS.findIndex((f) => f.some((k) => form.getFieldState(k).invalid))))
    setBusy(true)
    const route = await roadRoute(v.from, v.to)
    const done = await publish({
      mode: v.mode, from: v.from, to: v.to, time: new Date(`${v.date}T${v.time}`).toISOString(), flexMin: v.flexMin, repeatDays: v.repeats ? v.repeatDays : undefined,
      vehicle: v.mode === 'going' ? v.vehicle : undefined, seats: v.seats, prefs: toPrefs(v), notes: v.notes.trim() || undefined, route,
    }, { edit: draft.edit, direct: draft.direct?.id })
    if (done === false) setBusy(false)
  }
  const swap = () => {
    const { from, to } = v
    put('from', to)
    put('to', from)
    setText({ from: text.to, to: text.from })
  }

  const where = (
    <div className="relative space-y-4">
      {(['from', 'to'] as const).map((k) => (
        <div key={k}>
          <PlaceInput
            id={`post-${k}`} label={k === 'from' ? 'From' : 'To'} placeholder={k === 'from' ? 'Where do you start?' : 'Where are you going?'}
            value={v[k]} text={text[k]} error={errors[k]?.message as string | undefined}
            onText={(t) => { setText({ ...text, [k]: t }); if (v[k]) put(k, null) }}
            onPick={(p) => { setText({ ...text, [k]: p.label }); form.setValue(k, p, { shouldDirty: true }); form.clearErrors(k) }}
          />
          <button type="button" className="text-link mt-1.5 min-h-8 text-sm" onClick={() => setPick(k)}>Pick on map</button>
        </div>
      ))}
      <button type="button" onClick={swap} aria-label="Swap start and end" className="abtn absolute -top-4 right-0 size-9 min-h-9 p-0"><Icon name="swap" className="size-[18px]" /></button>
    </div>
  )

  const when = (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3">
        <label className="font-semibold">Date<input type="date" className="input mt-1.5 font-normal" min={toInputs(new Date().toISOString()).date} value={v.date} onChange={(e) => put('date', e.target.value)} aria-invalid={!!errors.date} /></label>
        <label className="font-semibold">Time<input type="time" className="input mt-1.5 font-normal" value={v.time} onChange={(e) => put('time', e.target.value)} aria-invalid={!!errors.time} /></label>
      </div>
      <Problem>{errors.date?.message ?? errors.time?.message}</Problem>
      <div>
        <p className="mb-2 font-semibold">How flexible are you?</p>
        <Choice<Flex> label="Flexibility" value={v.flexMin} onChange={(f) => put('flexMin', f)} options={[{ value: 0, label: 'Exact' }, { value: 15, label: '±15 min' }, { value: 30, label: '±30 min' }, { value: 60, label: '±60 min' }]} />
      </div>
      <div>
        <Switch checked={v.repeats} onChange={(on) => { put('repeats', on); if (on && !v.repeatDays.length) put('repeatDays', [1, 2, 3, 4, 5]) }}>Repeat every week</Switch>
        {v.repeats && (
          <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Days">
            {[1, 2, 3, 4, 5, 6, 0].map((d) => <button key={d} type="button" aria-pressed={v.repeatDays.includes(d)} className="chip min-h-10" onClick={() => put('repeatDays', v.repeatDays.includes(d) ? v.repeatDays.filter((x) => x !== d) : [...v.repeatDays, d])}>{DAYS[d]}</button>)}
          </div>
        )}
        <Problem>{errors.repeatDays?.message}</Problem>
      </div>
    </div>
  )

  const max = v.mode === 'need' ? 3 : v.vehicle === 'bike' ? 1 : 4
  const details = (
    <div className="space-y-5">
      {v.mode === 'going' && (
        <div>
          <p className="mb-2 font-semibold">What are you driving?</p>
          <div className="grid grid-cols-2 gap-3" role="radiogroup" aria-label="Vehicle">
            {(['bike', 'car'] as const).map((x) => (
              <button key={x} type="button" role="radio" aria-checked={v.vehicle === x} onClick={() => { put('vehicle', x); if (x === 'bike') put('seats', 1) }} className={`card flex min-h-20 items-center justify-center gap-3 font-semibold ${v.vehicle === x ? 'bg-lime' : 'hover:bg-paper'}`}><Icon name={x} className="size-8" />{vehicleName(x)}</button>
            ))}
          </div>
        </div>
      )}
      <div>
        <p className="mb-2 font-semibold">{v.mode === 'need' ? 'Seats you need' : 'Free seats'}</p>
        <Stepper label="Seats" value={v.seats} min={1} max={max} onChange={(s) => put('seats', s)} />
        {v.mode === 'going' && v.vehicle === 'bike' && <p className="mt-2 text-sm text-mute">A bike can take one person.</p>}
      </div>
      <label className="block font-semibold">Note (optional)
        <textarea className="input mt-1.5 font-normal" rows={2} maxLength={140} placeholder="Only shown after you connect" value={v.notes} onChange={(e) => put('notes', e.target.value)} />
      </label>
    </div>
  )

  // Asked every time, starting from the defaults in Profile.
  const prefs = <PrefFields value={v} amountError={errors.amount?.message} onChange={(p) => { for (const [k, x] of Object.entries(p)) put(k as keyof Form, x as never) }} />

  return (
    <motion.div className="fixed inset-0 z-[60] grid place-items-center md:p-6 short:md:p-2" initial="hide" animate="show" exit="gone">
      <motion.div aria-hidden variants={{ hide: { opacity: 0 }, show: { opacity: 1 }, gone: { opacity: 0 } }} transition={{ duration: 0.25 }} className="absolute inset-0 bg-white/70" onClick={leave} />
      <motion.div
        ref={box} role="dialog" aria-modal tabIndex={-1} aria-labelledby="post-title"
        variants={{ hide: { opacity: 0, y: 24 }, show: { opacity: 1, y: 0 }, gone: busy ? { opacity: 0, scale: 0.04, borderRadius: 400, backgroundColor: '#b8e600' } : { opacity: 0, y: 24 } }}
        transition={{ duration: busy ? 0.4 : 0.25, ease: 'easeOut' }}
        className="float relative flex w-full flex-col outline-none max-md:h-dvh max-md:rounded-none max-md:border-0 md:max-h-[calc(100dvh-48px)] md:w-[500px] short:md:max-h-[calc(100dvh-16px)]"
      >
        <div className="flex shrink-0 items-center justify-between pl-5 pr-2 pt-3">
          <p className="text-sm font-semibold text-mute">{draft.direct ? `Ride again with ${draft.direct.name}` : `${draft.edit ? 'Edit' : 'Post'} ${v.mode === 'need' ? 'a request' : 'a trip'}`}</p>
          <button type="button" aria-label="Close" className="icon-btn" onClick={leave}><Icon name="close" className="size-[18px]" /></button>
        </div>
        <div className="shrink-0 px-5"><RoadProgress step={step} /></div>
        <div className="scroll-slim min-h-0 grow overflow-y-auto px-5 pb-5 pt-3 md:min-h-[440px] short:md:min-h-0">
          <h2 ref={title} id="post-title" tabIndex={-1} className="mb-5 font-display text-[28px] leading-none tracking-tight outline-none">{STEPS[step]}</h2>
          {!pick && draft.said && step === (draft.startAt ?? 0) && (
            <div className="mb-5 rounded-xl bg-paper p-3">
              <p className="font-semibold">{draft.said.ai ? 'Filled in by AI from what you said. Please check it.' : 'Filled in from what you said. Please check it.'}</p>
              <p dir="auto" className="mt-1 text-mute [overflow-wrap:anywhere]">&ldquo;{draft.said.text}&rdquo;</p>
              {draft.said.missing && <p role="status" className="mt-1 font-medium text-[#b62a10]">{draft.said.missing}</p>}
            </div>
          )}
          {!pick && !draft.said && !draft.edit && !draft.direct && step === 0 && (
            <button type="button" className="abtn mb-5 w-full" onClick={() => set({ draft: null, voice: true })}><Icon name="mic" className="size-[18px]" />Say it in one sentence instead</button>
          )}
          {pick
            ? <PickMap key={pick} start={v[pick] ?? v.from ?? center} what={pick === 'from' ? 'your start' : 'your destination'} onCancel={() => setPick(null)} onPick={(p) => { setText({ ...text, [pick]: p.label }); form.setValue(pick, p, { shouldDirty: true }); form.clearErrors(pick); setPick(null) }} />
            : [where, when, details, prefs, <Ticket key="t" v={v} />][step]}
        </div>
        {!pick && (
          <div className="flex shrink-0 items-center gap-2 border-t-[1.5px] border-ink p-4 short:p-2">
            {asking ? (
              <div role="alertdialog" aria-label="Discard draft?" className="flex w-full flex-wrap items-center justify-between gap-2">
                <strong>Discard this draft?</strong>
                <span className="flex gap-2"><button type="button" className="abtn danger sm" onClick={() => set({ draft: null })}>Discard</button><button type="button" autoFocus className="abtn sm" onClick={() => setAsking(false)}>Keep editing</button></span>
              </div>
            ) : (
              <>
                {step > 0 && <button type="button" className="abtn" disabled={busy} onClick={() => setStep(step - 1)}>Back</button>}
                <button type="button" className="abtn lime ml-auto min-w-32" disabled={busy} onClick={() => void (step < LAST ? next() : goLive())}>
                  {step < LAST ? 'Next' : busy ? 'Finding the road…' : draft.direct ? `Ask ${draft.direct.name}` : draft.edit ? 'Save changes' : 'Go live'}
                </button>
              </>
            )}
          </div>
        )}
      </motion.div>
    </motion.div>
  )
}

export function PostModal() {
  const draft = useApp((s) => s.draft)
  return <AnimatePresence>{draft && <Popup key="post" draft={draft} />}</AnimatePresence>
}
