'use client'
import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { loadImpact } from '@/lib/backend'
import { plural } from '@/lib/format'
import { useApp } from '@/lib/store'
import { Section } from './Sections'
import { Avatar, Lanes, Verified } from './ui'

const num = (n: number) => n.toLocaleString('en-PK')

const Tile = ({ label, value, note }: { label: string; value: string; note: string }) => (
  <div className="card p-4">
    <dt className="text-sm font-medium">{label}</dt>
    <dd><span className="mt-1 block font-display text-[26px] leading-tight tracking-tight">{value}</span><span className="text-sm text-mute">{note}</span></dd>
  </div>
)

export function ImpactPage() {
  const router = useRouter()
  // Finishing a ride changes every number here.
  const done = useApp((s) => s.conns.filter((c) => c.status === 'done').length)
  const [data, setData] = useState<Awaited<ReturnType<typeof loadImpact>> | null>(null)
  const load = useCallback(() => {
    let live = true
    void loadImpact().then((d) => { if (live) setData(d) })
    return () => { live = false }
  }, [])
  useEffect(() => load(), [load, done])

  if (!data) return <Section title="Your impact"><Lanes label="Loading your impact" /></Section>
  if (typeof data === 'string') {
    return (
      <Section title="Your impact">
        <p role="alert" className="mb-4">{data}</p>
        <button type="button" className="abtn lime" onClick={() => { setData(null); load() }}>Try again</button>
      </Section>
    )
  }

  const { mine, leaders, community } = data
  const rides = mine.rides_taken + mine.riders_helped
  return (
    <Section title="Your impact">
      <div className="card bg-lime p-5">
        <p className="font-medium">Points</p>
        <p className="font-display text-[56px] leading-none tracking-tight">{num(mine.points)}</p>
        <p className="mt-2">{mine.riders_helped ? `You've given ${plural(mine.riders_helped, 'ride')} to others.` : 'Give someone a ride to earn your first points.'}</p>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-3">
        <Tile label="Fuel money saved" value={`Rs ${num(mine.pkr_saved)}`} note="across the rides you shared" />
        <Tile label="CO₂ saved" value={`${num(mine.co2_kg_saved)} kg`} note="from one less vehicle" />
        <Tile label="Distance shared" value={`${num(mine.km_shared)} km`} note="on the same road together" />
        <Tile label="Rides shared" value={num(rides)} note={`${mine.rides_taken} as rider, ${mine.riders_helped} as driver`} />
      </dl>
      {!rides && <button type="button" className="abtn lime mt-4" onClick={() => router.push('/dashboard')}>Find a ride</button>}

      <h2 className="mb-2 mt-7 text-lg font-semibold">How it works</h2>
      <p>Drivers earn 10 points for each rider, plus 1 for each kilometre shared. Share your location until the end of the ride, or the points don&apos;t count.</p>
      <p className="mt-2 text-sm text-mute">Savings are estimates of the petrol a second vehicle would have used over the distance you shared.</p>

      <h2 className="mb-3 mt-7 text-lg font-semibold">Top drivers</h2>
      {leaders.length ? (
        <ol className="card divide-y divide-ink/15 overflow-hidden">
          {leaders.map((p, i) => (
            <li key={p.id} className={`flex items-center gap-3 px-4 py-2.5 ${p.me ? 'bg-lime' : ''}`}>
              <span className="w-6 font-display">{i + 1}</span>
              <Avatar name={p.name} className="size-9 text-sm" />
              <span className="flex min-w-0 grow items-center gap-1.5 font-semibold"><span className="truncate">{p.name}{p.me && p.name !== 'You' && ' (you)'}</span><Verified person={p} /></span>
              <span className="whitespace-nowrap font-medium">{num(p.points)} pts</span>
            </li>
          ))}
        </ol>
      ) : <p className="text-mute">Nobody has earned points yet. You could be first.</p>}

      {community && community.rides_shared > 0 && (
        <>
          <h2 className="mb-2 mt-7 text-lg font-semibold">Everyone on Rastaa</h2>
          <p>{plural(community.rides_shared, 'ride')} shared over {num(community.km_shared)} km. Together that saved Rs {num(community.pkr_saved)} of petrol and {num(community.co2_kg_saved)} kg of CO₂.</p>
        </>
      )}
    </Section>
  )
}
