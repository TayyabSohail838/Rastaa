import type { Metadata } from 'next'
import { Dashboard } from '@/components/dashboard/Dashboard'
import '../dashboard.css'

export const metadata: Metadata = { title: 'Rastaa' }

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <Dashboard>{children}</Dashboard>
}
