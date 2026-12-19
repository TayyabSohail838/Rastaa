import type { FeatureId } from '@/lib/scenes'

const line = { fill: 'none', stroke: '#0a0a0a', strokeWidth: 3, strokeLinecap: 'round', strokeLinejoin: 'round' } as const
const ARROW = 'M0 -15 11 12 0 6 -11 12Z'

export function TabIcon({ id, className }: { id: FeatureId; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden {...line} strokeWidth={2.2}>
      {id === 'need' && (
        <>
          <path d="M12 21c-4-5-6-8-6-11a6 6 0 0 1 12 0c0 3-2 6-6 11Z" />
          <circle cx="12" cy="10" r="1.6" />
        </>
      )}
      {id === 'going' && (
        <>
          <circle cx="5.5" cy="16" r="3.5" />
          <circle cx="18.5" cy="16" r="3.5" />
          <path d="M5.5 16 9 9h6l3.5 7M9 9l3 7 3-7-1-3h3" />
        </>
      )}
      {id === 'again' && (
        <>
          <path d="M19 9a7.5 7.5 0 1 0 .5 5" />
          <path d="M20 4v5h-5" />
        </>
      )}
    </svg>
  )
}

export function FeatureArt({ id, className }: { id: FeatureId; className?: string }) {
  return (
    <svg viewBox="0 0 160 120" className={className} aria-hidden {...line}>
      {id === 'need' && (
        <>
          <path d="M20 104h120" />
          <path d="M44 96c22-6 20-36 44-40" strokeDasharray="1 9" strokeWidth={5} />
          <circle cx="40" cy="97" r="6" fill="#fff" />
          <path d="M108 82c-13-17-20-26-20-37a20 20 0 0 1 40 0c0 11-7 20-20 37Z" fill="#b8e600" />
          <circle cx="108" cy="45" r="6" fill="#fff" />
        </>
      )}
      {id === 'going' && (
        <>
          <path d="M8 104h144" />
          <circle cx="42" cy="82" r="21" fill="#fff" />
          <circle cx="118" cy="82" r="21" fill="#fff" />
          <path d="m42 82 22-34h38l16 34M64 48l16 34 22-34M102 48l-6-18h16" />
          <path d="M50 42h28" strokeWidth={10} />
          <path d="M50 42h28" stroke="#b8e600" strokeWidth={5} />
        </>
      )}
      {id === 'again' && (
        <>
          <path d="M14 104h132" />
          <path d="M40 92h80" strokeDasharray="1 9" strokeWidth={5} />
          {[40, 80, 120].map((x, i) => (
            <path key={x} d={ARROW} transform={`translate(${x} ${i === 1 ? 42 : 60}) scale(1.5)`} fill="#b8e600" strokeWidth={2} />
          ))}
        </>
      )}
    </svg>
  )
}
