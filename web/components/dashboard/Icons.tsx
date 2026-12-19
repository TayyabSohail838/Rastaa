const PATHS = {
  map: 'M12 3 20 21l-8-4-8 4Z',
  rides: 'M4 7h16v12H4zM4 7V5h6l2 2M8 12h8M8 15h5',
  again: 'M4 12a8 8 0 0 1 14-5.3L20 9M20 4v5h-5M20 12a8 8 0 0 1-14 5.3L4 15M4 20v-5h5',
  profile: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21c.6-4 3.8-6 8-6s7.4 2 8 6',
  impact: 'M5 20c0-9 5-15 15-16 0 10-5 15-12 15M5 20c2-5 5-8 9-10',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM16 16l5 5',
  chat: 'M4 5h16v11H10l-5 4v-4H4ZM8 9h8M8 12h5',
  bell:'M6 16v-5a6 6 0 1 1 12 0v5l2 2H4ZM10 21h4',
  close: 'M5 5l14 14M19 5 5 19',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  down: 'M6 9l6 6 6-6',
  up: 'M6 15l6-6 6 6',
  swap: 'M8 4v16l-4-4M8 20l4-4M16 20V4l-4 4M16 4l4 4',
  send: 'M4 12 20 4l-5 16-4-6.5Z',
  dots: 'M5 12h.01M12 12h.01M19 12h.01',
  wide: 'M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7',
  check: 'M5 13l4 4L19 7',
  pin: 'M12 21s7-6.3 7-11.5a7 7 0 1 0-14 0C5 14.7 12 21 12 21ZM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
  mic: 'M12 15a3 3 0 0 0 3-3V6a3 3 0 1 0-6 0v6a3 3 0 0 0 3 3ZM5 11.500a7 7 0 0 0 14 0M12 18.500V22',
  share: 'M12 15V3M7.500 7.500 12 3l4.500 4.500M5 12v8h14v-8',
  lock: 'M6 11h12v9H6zM9 11V8a3 3 0 0 1 6 0v3',
  bike: 'M6 18.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM18 18.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM6 15l4-6h5l3 6M10 9l3 6H6M15 9l-1-3h-2',
  car: 'M4 16H3v-4l2-1 2-5h9l3 5 2 1v4h-2M8.500 16H15M6.500 18.500a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM17 18.500a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z',
  person: 'M12 8a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM9 21v-6l-2-1 1-4h8l1 4-2 1v6M12 15v6',
  me: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 2v4M12 18v4M2 12h4M18 12h4',
} as const
export type IconName = keyof typeof PATHS

export const Icon = ({ name, className = 'size-5' }: { name: IconName; className?: string }) => (
  <svg viewBox="0 0 24 24" aria-hidden className={`shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth={name === 'dots' ? 3 : 1.8} strokeLinecap="round" strokeLinejoin="round">
    <path d={PATHS[name]} />
  </svg>
)

/** The location arrow, our one shape for people. Points north at 0 degrees. */
export const Arrow = ({ fill, turn = 0, className = 'size-7' }: { fill: string; turn?: number; className?: string }) => (
  <svg viewBox="0 0 28 31" aria-hidden className={className} style={{ rotate: `${turn}deg` }}>
    <path d="M14 2 26 28.5 14 22.5 2 28.5Z" fill={fill} stroke="#0a0a0a" strokeWidth="2.2" strokeLinejoin="round" />
  </svg>
)

export const Pin = ({ className = 'h-10 w-8' }: { className?: string }) => (
  <svg viewBox="0 0 32 42" aria-hidden className={className}>
    <path d="M16 40S30 25 30 15.5a14 14 0 1 0-28 0C2 25 16 40 16 40Z" fill="#b8e600" stroke="#0a0a0a" strokeWidth="2.2" />
    <circle cx="16" cy="15.5" r="5" fill="#fff" stroke="#0a0a0a" strokeWidth="2.2" />
  </svg>
)
