import type { Metadata } from 'next'
import { AuthForm } from '@/components/auth/AuthForm'

export const metadata: Metadata = { title: 'Sign up · Rastaa' }

export default function Page() {
  return <AuthForm key="signup" mode="signup" />
}
