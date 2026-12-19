import { z } from 'zod'
import { toInputs } from '@/lib/format'
import { metres } from '@/lib/geo'
import type { Draft } from '@/lib/store'
import type { Flex, Place, Prefs } from '@/lib/types'

const place = (message: string) => z.custom<Place | null>((v) => !!v && typeof v === 'object', message)

export const schema = z
  .object({
    mode: z.enum(['need', 'going']),
    from: place('Choose a start point from the list, or pick it on the map.'),
    to: place('Choose where you are going from the list, or pick it on the map.'),
    date: z.string().min(1, 'Choose a date.'),
    time: z.string().min(1, 'Choose a time.'),
    flexMin: z.union([z.literal(0), z.literal(15), z.literal(30), z.literal(60)]),
    repeats: z.boolean(),
    repeatDays: z.array(z.number()),
    vehicle: z.enum(['bike', 'car']),
    seats: z.number().min(1).max(4),
    notes: z.string().max(140),
    gender: z.enum(['women', 'men', 'any']),
    verifiedOnly: z.boolean(),
    sameUni: z.boolean(),
    cost: z.enum(['free', 'split', 'fixed']),
    amount: z.string(),
  })
  .superRefine((v, ctx) => {
    const fail = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message })
    if (v.from && v.to && metres(v.from, v.to) < 300) fail('to', 'This is right next to your start. Choose somewhere further away.')
    if (new Date(`${v.date}T${v.time}`).getTime() < Date.now() - 60000) fail('time', 'That time has passed. Choose a later one.')
    if (v.repeats && !v.repeatDays.length) fail('repeatDays', 'Choose at least one day.')
    if (v.cost === 'fixed' && !(Number(v.amount) >= 1 && Number(v.amount) <= 5000)) fail('amount', 'Enter an amount from 1 to 5000.')
  })
export type Form = z.infer<typeof schema>

/** The fields each step must get right before Next works. */
export const STEP_FIELDS: (keyof Form)[][] = [['from', 'to'], ['date', 'time', 'flexMin', 'repeatDays'], ['vehicle', 'seats', 'notes'], ['gender', 'verifiedOnly', 'cost', 'amount'], []]

export function startValues(d: Draft, defaults: Prefs): Form {
  const prefs = d.prefs ?? defaults
  const soon = new Date(Math.ceil((Date.now() + 30 * 60000) / 300000) * 300000).toISOString()
  return {
    mode: d.mode, from: d.from ?? null, to: d.to ?? null, ...toInputs(d.time ?? soon), flexMin: (d.flexMin ?? 15) as Flex,
    repeats: !!d.repeatDays?.length, repeatDays: d.repeatDays ?? [], vehicle: d.vehicle ?? 'bike', seats: d.seats ?? 1, notes: d.notes ?? '',
    gender: prefs.gender, verifiedOnly: prefs.verifiedOnly, sameUni: !!prefs.sameUni, cost: prefs.cost.type, amount: prefs.cost.amount ? String(prefs.cost.amount) : '',
  }
}

export const toPrefs = (v: Form): Prefs => ({
  gender: v.gender, verifiedOnly: v.verifiedOnly, sameUni: v.verifiedOnly && v.sameUni,
  cost: v.cost === 'fixed' ? { type: 'fixed', amount: Number(v.amount) } : { type: v.cost },
})
