'use client'
import dynamic from 'next/dynamic'

/** Browser only: the map and the demo data both live there. */
export const Dashboard = dynamic(() => import('./Shell'), { ssr: false, loading: () => <div className="min-h-dvh bg-paper" /> })
