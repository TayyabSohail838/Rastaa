import type { Cost, Post } from './types'

export const clock = (t: string | number) => new Date(t).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit' })

export function day(t: string | number) {
  const d = new Date(t)
  const days = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86400000)
  if (days === 0) return 'Today'
  if (days === 1) return 'Tomorrow'
  if (days === -1) return 'Yesterday'
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
}

export const duration = (min: number) => {
  const m = Math.max(1, Math.round(min))
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`
}

export const ago = (t: number) => {
  const min = Math.floor((Date.now() - t) / 60000)
  return min < 1 ? 'now' : min < 60 ? `${min} min ago` : min < 1440 ? `${Math.floor(min / 60)} h ago` : day(t)
}

// No-break spaces keep "2 seats" and "Split fuel" on one line.
export const costTag = (c: Cost) => (c.type === 'free' ? 'Free' : c.type === 'split' ? 'Split\u00a0fuel' : `Rs\u00a0${c.amount ?? 0}`)
export const flexTag = (f: number) => (f ? `±${f} min` : 'exact')
export const seatTag = (p: Post) => (p.mode === 'going' ? `${p.seats}\u00a0seat${p.seats > 1 ? 's' : ''}` : `needs\u00a0${p.seats}`)
export const vehicleName = (v?: string) => (v === 'bike' ? 'Bike' : 'Car')
export const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** Fills an <input type="date"> and <input type="time"> in local time. */
export const toInputs = (iso: string) => {
  const d = new Date(Date.parse(iso) - new Date(iso).getTimezoneOffset() * 60000).toISOString()
  return { date: d.slice(0, 10), time: d.slice(11, 16) }
}
