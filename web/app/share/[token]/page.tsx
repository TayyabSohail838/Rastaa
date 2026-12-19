import type { Metadata } from 'next'
import { SharedRideView } from '@/components/share/SharedRideView'
import '../../dashboard.css'

// The link is private to whoever it was sent to.
export const metadata: Metadata = { title: 'Follow a ride on Rastaa', robots: { index: false, follow: false }, referrer: 'no-referrer' }

export default async function SharePage({ params }: { params: Promise<{ token: string }> }) {
  return <SharedRideView token={(await params).token} />
}
