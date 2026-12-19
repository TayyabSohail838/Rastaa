// Turns "Kal subah 8 baje Johar Town se LUMS jana hai, sirf ladies" into the fields of a post.
// AI does this in app/api/ride. These rules do it when there is no API key or no answer.

/** What a sentence says. Null means it wasn't said. */
export type Heard = {
  mode: 'need' | 'going' | null
  /** Null means from where they are now. */
  from: string | null
  to: string | null
  date: string | null // YYYY-MM-DD
  time: string | null // HH:MM, 24 hours
  flexMin: 0 | 15 | 30 | 60 | null
  repeatDays: number[] // 0 = Sunday
  seats: number | null
  vehicle: 'bike' | 'car' | null
  gender: 'women' | 'men' | 'any' | null
  verifiedOnly: boolean | null
  cost: 'free' | 'split' | 'fixed' | null
  amount: number | null
}

const URDU: [RegExp, string][] = ([
  ['صبح', 'subah'], ['شام', 'shaam'], ['رات', 'raat'], ['دوپہر', 'dopahar'], ['کل', 'kal'], ['آج', 'aaj'], ['پرسوں', 'parson'], ['ابھی', 'abhi'], ['بجے', 'baje'],
  ['ساڑھے', 'saarhe'], ['سوا', 'sawa'], ['پونے', 'paune'], ['سے', 'se'], ['تک', 'tak'], ['جانا', 'jana'], ['جا', 'ja'], ['ہے', 'hai'], ['رہا', 'raha'], ['رہی', 'rahi'], ['ہوں', 'hoon'],
  ['مجھے', 'mujhe'], ['میں', 'main'], ['چاہیے', 'chahiye'], ['چاہئے', 'chahiye'], ['صرف', 'sirf'], ['خواتین', 'ladies'], ['لیڈیز', 'ladies'], ['لڑکیاں', 'ladies'], ['گاڑی', 'gari'], ['بائیک', 'bike'], ['موٹرسائیکل', 'bike'],
  ['میری', 'meri'], ['رائیڈ', 'ride'], ['لفٹ', 'lift'], ['مفت', 'free'], ['روزانہ', 'rozana'], ['سیٹ', 'seat'], ['سیٹیں', 'seats'], ['کو', 'ko'], ['اور', 'aur'], ['یہاں', 'yahan'],
  ['لمز', 'lums'], ['جوہر ٹاؤن', 'johar town'], ['ماڈل ٹاؤن', 'model town'], ['گلبرگ', 'gulberg'], ['لبرٹی', 'liberty'], ['ڈیفنس', 'dha'], ['لاہور', 'lahore'], ['کراچی', 'karachi'], ['اسلام آباد', 'islamabad'], ['نسٹ', 'nust'], ['یو سی پی', 'ucp'], ['ایئرپورٹ', 'airport'], ['ائیرپورٹ', 'airport'],
  ['ایک', 'ek'], ['دو', 'do'], ['تین', 'teen'], ['چار', 'chaar'], ['پانچ', 'paanch'], ['چھ', 'chay'], ['سات', 'saat'], ['آٹھ', 'aath'], ['نو', 'nau'], ['دس', 'das'], ['گیارہ', 'gyarah'], ['بارہ', 'barah'],
] as [string, string][]).map(([u, r]) => [new RegExp(`(?<![\\u0600-\\u06FF])${u}(?![\\u0600-\\u06FF])`, 'g'), r])
const NUMBERS = ['ek|aik|one', 'do|two', 'teen|three', 'chaar|char|four', 'paanch|panch|five', 'chay|chhay|che|six', 'saat|sat|seven', 'aath|ath|eight', 'nau|no|nine', 'das|dus|ten', 'gyarah|gyara|eleven', 'barah|bara|twelve']
const WEEK = ['sunday|itwar', 'monday|peer|pir', 'tuesday|mangal', 'wednesday|budh', 'thursday|jumerat|jumeraat', 'friday|juma|jumma', 'saturday|hafta']

const pad = (n: number) => String(n).padStart(2, '0')

/** `now` is a wall clock: the same date and time the person sees. */
export function hearRide(said: string, now = new Date()): Heard {
  let t = ` ${said.toLowerCase().replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0)).replace(/[،۔,.!?;]+(?!\d)/g, ' , ').replace(/[’']/g, '')} `
  for (const [u, r] of URDU) t = t.replace(u, r)
  NUMBERS.forEach((w, i) => { t = t.replace(new RegExp(`\\b(?:${w})(?= (?:baje|bje|bajay|seats?|o ?clock|am|pm)\\b)`, 'g'), String(i + 1)) })
  /** Finds something and takes it out, so what is left over is the places. */
  const take = (re: RegExp) => {
    const m = t.match(re)
    if (m) t = t.replace(re, ' ')
    return m
  }

  const seats = take(/\b(\d) ?seats?( free| available| khali| chahiye)*\b/)
  const price = take(/\b(?:rs|rupees) ?(\d{1,4})\b|\b(\d{1,4}) ?(?:rs|rupees|rupay|rupaye|rupe)\b/)
  const cost = take(/\b(split( the)? (fuel|petrol|cost)|(fuel|petrol) (split|share)|aadha petrol)\b/) ? 'split' : take(/\b(for free|free|muft)\b/) ? 'free' : price ? 'fixed' : null
  const gender = take(/\b(only |sirf )?(ladies|women|girls|females?|larkiyan|larkiyon|khawateen)( ke sath| only)?\b/) ? 'women' : take(/\b(only |sirf )?(gents|mens?|boys|males?|larke|larkon)( ke sath| only)?\b/) ? 'men' : null
  const verifiedOnly = take(/\b(only |sirf )?verified( students?)?( only)?\b/) ? true : null

  let mode: Heard['mode'] = /\b(chahiye|chaiye|need|want a (ride|lift)|looking for)\b/.test(t) ? 'need' : null
  if (!mode && (seats || /\b(driving|drive|offer(ing)?|lift de|meri (gari|gaari|car|bike)|apni (gari|gaari|car|bike)|(gari|gaari|car|bike) (hai|pe|par|se|mein))\b/.test(t))) mode = 'going'
  const ride = take(/\b(?:(?:meri|apni|my|by|on|in|a) )*(bike|motorcycle|car|gari|gaari)(?: (?:hai|pe|par|se|mein|chahiye))*\b/)
  const vehicle = !ride ? null : /^(bike|motorcycle)$/.test(ride[1]) ? 'bike' : 'car'

  // When?
  const daily = take(/\b(rozana|roz|har roz|daily|every ?day)\b/)
  const weekdays = take(/\b(weekdays|every weekday)\b/)
  const ahead = take(/\b(parson|day after tomorrow)\b/) ? 2 : take(/\b(kal|tomorrow|tmrw)\b/) ? 1 : take(/\b(aaj|today)\b/) ? 0 : null
  const weekday = WEEK.findIndex((w) => take(new RegExp(`\\b(?:on |next )?(?:${w})(?: ko)?\\b`)))
  const part = take(/\b(?:in the |at |this )?(subah|subha|morning|dopahar|dopeher|afternoon|noon|shaam|sham|evening|raat|rat|night|tonight)\b(?: ko| ke)?/)?.[1] ?? ''
  const soon = take(/\b(abhi|right now|now)\b/)
  const hm = take(/(?:\b(saarhe|sarhe|saadhe|sadhe|sawa|paune|pone) )?\b(\d{1,2})(?:[:.](\d{2}))? ?(baje|bje|bajay|o ?clock|am|pm)\b(?: ?(am|pm)\b)?/) ?? take(/\b(?:at )()(\d{1,2})(?:[:.](\d{2}))?\b/) ?? take(/()\b(\d{1,2}):(\d{2})\b/)
  let day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + (ahead ?? 0))
  if (weekday >= 0) day.setDate(now.getDate() + ((weekday - now.getDay() + 7) % 7))
  let time: string | null = null
  if (hm) {
    const shift = !hm[1] ? 0 : /^sawa/.test(hm[1]) ? 15 : /^p/.test(hm[1]) ? -15 : 30
    const h = Number(hm[2])
    const half = /^(am|pm)$/.test(hm[4] ?? '') ? hm[4] : hm[5]
    const at = (hour: number) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, Number(hm[3] ?? 0) + shift)
    let when = at(h)
    if (h <= 12) {
      const am = at(h % 12)
      const pm = at((h % 12) + 12)
      const night = /^(raat|rat|night|tonight)$/.test(part)
      if (half) when = half === 'am' ? am : pm
      else if (/^(subah|subha|morning)$/.test(part)) when = am
      else if (night) when = h === 12 || h < 5 ? am : pm
      else if (part) when = pm
      else if (ahead || weekday >= 0) when = h >= 6 && h < 12 ? am : pm
      else when = am > now ? am : pm
    }
    if (h < 24 && when <= now && ahead === null && weekday < 0) when.setDate(when.getDate() + 1)
    if (when <= now && weekday >= 0) when.setDate(when.getDate() + 7)
    if (h < 24) { day = when; time = `${pad(when.getHours())}:${pad(when.getMinutes())}` }
  } else if (soon) {
    const when = new Date(now.getTime() + 10 * 60000)
    day = when
    time = `${pad(when.getHours())}:${pad(when.getMinutes())}`
  }
  const dated = time !== null || ahead !== null || weekday >= 0

  // Where? Only the places and the little words around them are left.
  t = t.replace(/\b(please|plz|mujhe|mujhay|main|mai|mein|i|im|am|we|need|want|would like|looking for|a|an|the|ride|lift|chahiye|chaiye|driving|drive|offering|going|leaving|go|travel|get|hoon|hun|hai|hain|hy|raha|rahi|rha|rhi|wala|wali|sirf|only|bhai|yaar|with|for|baje|ko|at)\b/g, ' ').replace(/\s+/g, ' ')
  const clean = (x?: string) => (x ?? '').split(',')[0].replace(/\b(jana|jaana|jaunga|jaungi|jao|ja|jaa|tak|aur|and|se|to|from|is|there)\b.*$/, '').trim() || null
  const pair = t.match(/\bfrom (.+?) (?:to|tak) (.+)/) ?? t.match(/^ *(?:from )?(\S.*?) (?:se|to) (.+)/)
  const back = t.match(/\bto (.+?) (?:from|se) (.+)/)
  let from: string | null = null
  let to: string | null
  if (back && !/\bfrom .+ to /.test(t)) { to = clean(back[1]); from = clean(back[2]) }
  else if (pair) { from = clean(pair[1].replace(/^.*,/, '')); to = clean(pair[2]) }
  else to = clean(t.match(/\bto (.+)/)?.[1] ?? t.match(/(\S.*?) (?:jana|jaana|ja|jaa|tak)\b/)?.[1]?.replace(/^.*,/, ''))
  if (from && /^(here|yahan|yahaan|idhar|my (location|place)|home|ghar)$/.test(from)) from = null

  return {
    mode, from, to, time, date: dated ? `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}` : null,
    flexMin: null, repeatDays: daily ? [0, 1, 2, 3, 4, 5, 6] : weekdays ? [1, 2, 3, 4, 5] : [],
    seats: seats ? Number(seats[1]) : null, vehicle, gender, verifiedOnly, cost, amount: cost === 'fixed' && price ? Number(price[1] ?? price[2]) : null,
  }
}
