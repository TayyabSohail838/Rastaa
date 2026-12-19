import type { Metadata } from 'next'
import { AuthForm } from '@/components/auth/AuthForm'

export const metadata: Metadata = { title: 'Log in · Rastaa' }

export default function Page() {
  return <AuthForm key="login" mode="login" />
}
