import { createClient, type AuthError, type SupabaseClient } from '@supabase/supabase-js'

const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

/** Null until the two keys from `.env.example` are in `.env.local`, at the top of the repo or in `web/`. */
export const supabase: SupabaseClient | null = url && key ? createClient(url, key) : null

/** With keys the dashboard uses real accounts and data. Without them it runs the demo in `mock.ts`. */
export const LIVE = !!supabase

/** Without keys, `npm run dev` lets you click through the screens. Nothing is sent or saved. */
export const PREVIEW = !supabase && process.env.NODE_ENV === 'development'

export type Gender = 'female' | 'male' | 'other'
export type NewRider = { full_name: string; gender: Gender }

const NOT_CONNECTED = "Accounts aren't switched on yet. Please try again later."

const explain = (e: AuthError, login: boolean) => {
  if (login && (e.code === 'otp_disabled' || /signups not allowed/i.test(e.message))) return "We can't find an account with that email. Check it, or sign up."
  if (e.code === 'otp_expired') return 'That code is wrong or has expired. Try again, or send a new one.'
  if (e.code?.startsWith('over_') || e.status === 429) return 'Too many tries. Wait a minute, then try again.'
  if (e.name === 'AuthRetryableFetchError') return "We couldn't reach the server. Check your connection and try again."
  return e.message
}

/** Each call resolves to an error message, or null when it worked. */
export async function sendCode(email: string, rider?: NewRider): Promise<string | null> {
  if (PREVIEW) return null
  if (!supabase) return NOT_CONNECTED
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: rider ? { data: rider } : { shouldCreateUser: false },
  })
  return error && explain(error, !rider)
}

/** The invented people in `supabase/seed.sql`. Their password is public, so they must never hold real data. */
export const DEMO = [['fatima', 'Fatima', 'needs a ride'], ['ayesha', 'Ayesha', 'drives']] as const

const GUESTS = { fatima: { full_name: 'Fatima', gender: 'female', mode: 'need' }, ayesha: { full_name: 'Ayesha', gender: 'female', mode: 'going' } } as const

/** A private account for one visitor. False when the backend isn't set up for guests. */
async function guestLogin(who: keyof typeof GUESTS) {
  const { error } = await supabase!.auth.signInAnonymously({ options: { data: GUESTS[who] } })
  if (error) return false
  const { data } = await supabase!.rpc('my_profile')
  if (data?.guest) return true
  await supabase!.auth.signOut({ scope: 'local' })
  return false
}

/** Everyone gets their own Fatima or Ayesha. Without guest accounts, or after too many of them, they share one. */
export async function demoLogin(who: (typeof DEMO)[number][0]): Promise<string | null> {
  if (!supabase) return NOT_CONNECTED
  if (await guestLogin(who)) return null
  const { error } = await supabase.auth.signInWithPassword({ email: `${who}@saathchalo.test`, password: 'SaathChalo123!' })
  return error && (error.code === 'invalid_credentials' ? "The demo accounts aren't set up. Run supabase/seed.sql first." : explain(error, false))
}

export async function checkCode(email: string, token: string): Promise<string | null> {
  if (PREVIEW) return null
  if (!supabase) return NOT_CONNECTED
  const { error } = await supabase.auth.verifyOtp({ email, token, type: 'email' })
  return error && explain(error, false)
}

/** Name of the signed-in rider ('' if they have none), or null when signed out. */
export async function currentRider(): Promise<string | null> {
  if (!supabase) return null
  const { data } = await supabase.auth.getSession()
  return data.session ? String(data.session.user.user_metadata.full_name ?? '') : null
}

export type Account = { name: string; email: string; gender: Gender | null }

/** Who is signed in. Null when accounts aren't set up, because then the app runs as a demo. */
export async function account(): Promise<Account | 'signed-out' | null> {
  if (!supabase) return null
  const { data } = await supabase.auth.getSession()
  const user = data.session?.user
  if (!user) return 'signed-out'
  return { name: String(user.user_metadata.full_name ?? ''), email: user.email ?? '', gender: (user.user_metadata.gender as Gender | undefined) ?? null }
}

/** Sends a code to a new login address. Used to verify a university email. */
export async function changeEmail(email: string): Promise<string | null> {
  if (!supabase) return NOT_CONNECTED
  const { error } = await supabase.auth.updateUser({ email })
  return error && (error.code === 'email_exists' ? 'Another account already uses that email.' : explain(error, false))
}

/** `sentTo` is the address the code arrived at. */
export async function checkEmailChange(sentTo: string, token: string): Promise<string | null> {
  if (!supabase) return NOT_CONNECTED
  const { error } = await supabase.auth.verifyOtp({ email: sentTo, token, type: 'email_change' })
  return error && explain(error, false)
}

export async function logOut() {
  await supabase?.auth.signOut({ scope: 'local' })
}
