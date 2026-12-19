// The rules that read a spoken ride when the AI isn't available.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hearRide } from '../web/lib/rideWords.ts'

const now = new Date(2026, 11, 20, 15, 30) // a Sunday
const cases = [
  ['Kal subah 8 baje Johar Town se LUMS jana hai, sirf ladies', { from: 'johar town', to: 'lums', date: '2026-12-21', time: '08:00', gender: 'women' }],
  ['کل صبح آٹھ بجے جوہر ٹاؤن سے لمز جانا ہے', { from: 'johar town', to: 'lums', date: '2026-12-21', time: '08:00' }],
  ['I need a ride from Emporium Mall to Liberty Market at 5:30 pm', { mode: 'need', from: 'emporium mall', to: 'liberty market', date: '2026-12-20', time: '17:30' }],
  ['Lahore se Islamabad ja raha hoon kal shaam saarhe 6 baje, 3 seats free, meri car hai', { mode: 'going', from: 'lahore', to: 'islamabad', time: '18:30', seats: 3, vehicle: 'car', cost: null }],
  ['mujhe LUMS jana hai', { from: null, to: 'lums', date: null, time: null }],
  ['to airport from DHA tonight at 9', { from: 'dha', to: 'airport', time: '21:00' }],
  ['Model Town se Fortress Stadium, abhi, 200 rupees', { from: 'model town', to: 'fortress stadium', time: '15:40', cost: 'fixed', amount: 200 }],
  ['I am driving from Karachi to Hyderabad on Friday at 10, two seats', { mode: 'going', from: 'karachi', to: 'hyderabad', date: '2026-12-25', time: '10:00', seats: 2 }],
  ['roz subah 9 baje Gulberg se UCP jana hai split fuel', { from: 'gulberg', to: 'ucp', date: '2026-12-21', time: '09:00', repeatDays: [0, 1, 2, 3, 4, 5, 6], cost: 'split' }],
  ['Liberty jana hai 4 baje', { to: 'liberty', date: '2026-12-20', time: '16:00' }],
  ['hello', { from: null, to: null }],
]
for (const [said, want] of cases) test(said, () => {
  const got = hearRide(said, now)
  assert.deepEqual(Object.fromEntries(Object.keys(want).map((k) => [k, got[k]])), want)
})
