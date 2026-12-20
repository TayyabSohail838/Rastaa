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
const TAKEN = 'You already have an account with that email. Log in, or continue with Google.'

const explain = (e: AuthError) => {
  if (e.code === 'invalid_credentials') return 'That email or password is wrong. If you joined with Google, use Continue with Google.'
  if (e.code === 'user_already_exists' || e.code === 'email_exists') return TAKEN
  if (e.code === 'weak_password') return 'That password is too easy to guess. Try a longer one.'
  if (e.code === 'email_address_invalid') return "That email address doesn't look right. Check it and try again."
  if (e.code === 'otp_expired') return 'That code is wrong or has expired. Try again, or send a new one.'
  if (e.code === 'email_address_not_authorized') return "We can't email that address yet. Please use another way to sign in."
  if (e.code?.startsWith('over_') || e.status === 429) return 'Too many tries. Wait a few minutes, then try again.'
  if (e.name === 'AuthRetryableFetchError') return "We couldn't reach the server. Check your connection and try again."
  return e.message
}

/** `code` means we emailed a code that has to be typed in first. That only happens with "Confirm email" on in Supabase. */
export type Entry = { problem: string | null; code?: boolean }

export async function signUp(email: string, password: string, rider: NewRider): Promise<Entry> {
  if (PREVIEW) return { problem: null }
  if (!supabase) return { problem: NOT_CONNECTED }
  const { data, error } = await supabase.auth.signUp({ email, password, options: { data: rider } })
  if (error) return { problem: explain(error) }
  if (data.session) {
    // An account left over from when we emailed codes: Supabase lets its owner in, but keeps the old name and password.
    if (data.user && Date.parse(data.user.email_confirmed_at ?? '') - Date.parse(data.user.created_at) > 10_000) {
      const { error } = await supabase.auth.updateUser({ password, data: rider })
      if (error && error.code !== 'same_password') return { problem: explain(error) }
    }
    return { problem: null }
  }
  // Supabase doesn't say that an address is taken, it just returns a user without identities.
  return data.user?.identities?.length ? { problem: null, code: true } : { problem: TAKEN }
}

export async function logIn(email: string, password: string): Promise<Entry> {
  if (PREVIEW) return { problem: null }
  if (!supabase) return { problem: NOT_CONNECTED }
  const { error } = await supabase.auth.signInWithPassword({ email, password })
  if (error?.code === 'email_not_confirmed') return { problem: await resendCode(email), code: true }
  return { problem: error && explain(error) }
}

/** For people who joined with Google or a code, so they can also log in with their email. */
export async function setPassword(password: string): Promise<string | null> {
  if (!supabase) return NOT_CONNECTED
  const { error } = await supabase.auth.updateUser({ password })
  if (error?.code === 'same_password') return null
  if (error?.code === 'reauthentication_needed') return 'Log out, log in again, then set your password.'
  return error && explain(error)
}

/** This and the calls below resolve to an error message, or null when it worked. */
export async function resendCode(email: string): Promise<string | null> {
  if (!supabase) return NOT_CONNECTED
  const { error } = await supabase.auth.resend({ type: 'signup', email })
  return error && explain(error)
}

/** What is switched on in Supabase. `codes`: new addresses are checked with an emailed code. */
export async function signInWays(): Promise<{ google: boolean; codes: boolean }> {
  try {
    if (!supabase) throw new Error(NOT_CONNECTED)
    const s = await (await fetch(`${url}/auth/v1/settings`, { headers: { apikey: key! } })).json()
    return { google: !!s.external?.google, codes: !s.mailer_autoconfirm }
  } catch {
    return { google: false, codes: false }
  }
}

/** Leaves for Google, which comes back to /login?from=google. */
export async function googleLogin(): Promise<string | null> {
  if (!supabase) return NOT_CONNECTED
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    // always ask which account, for phones and laptops that several people use
    options: { redirectTo: `${location.origin}/login?from=google`, queryParams: { prompt: 'select_account' } },
  })
  return error && explain(error)
}

/** Google doesn't tell us this, so new people are asked once. */
export async function needsGender(): Promise<boolean> {
  if (!supabase) return false
  const { data } = await supabase.rpc('my_profile')
  return !!data && !data.gender
}

export async function saveGender(gender: Gender): Promise<string | null> {
  if (!supabase) return NOT_CONNECTED
  const { error } = await supabase.rpc('set_gender', { p_gender: gender })
  return error && "We couldn't save that. Check your connection and try again."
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
  return error && (error.code === 'invalid_credentials' ? "The demo accounts aren't set up. Run supabase/seed.sql first." : explain(error))
}

export async function checkCode(email: string, token: string): Promise<string | null> {
  if (PREVIEW) return null
  if (!supabase) return NOT_CONNECTED
  const { error } = await supabase.auth.verifyOtp({ email, token, type: 'email' })
  return error && explain(error)
}

/** Name of the signed-in rider ('' if they have none). Null when signed out, or just looking around as a guest. */
export async function currentRider(): Promise<string | null> {
  if (!supabase) return null
  const { data } = await supabase.auth.getSession()
  const user = data.session?.user
  return user && !user.is_anonymous ? String(user.user_metadata.full_name ?? '') : null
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
  return error && (error.code === 'email_exists' ? 'Another account already uses that email.' : explain(error))
}

/** `sentTo` is the address the code arrived at. */
export async function checkEmailChange(sentTo: string, token: string): Promise<string | null> {
  if (!supabase) return NOT_CONNECTED
  const { error } = await supabase.auth.verifyOtp({ email: sentTo, token, type: 'email_change' })
  return error && explain(error)
}

export async function logOut() {
  await supabase?.auth.signOut({ scope: 'local' })
}
