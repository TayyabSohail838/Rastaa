'use client'
import { useState } from 'react'
import { Marker } from 'react-map-gl/maplibre'
import { motion } from 'motion/react'
import { bearing } from '@/lib/geo'
import { clock, seatTag, vehicleName } from '@/lib/format'
import { useApp } from '@/lib/store'
import type { LatLng, Other } from '@/lib/types'
import { Arrow, Icon } from './Icons'

const fade = { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: 0.3 } }

type Props = { other: Other; matched: boolean; focused: boolean; isNew: boolean; onOpen: (id: string) => void }

/** Black arrow: a driver with seats. White arrow: someone who needs a ride. */
export function PersonMarker({ other: { person, post }, matched, focused, isNew, onOpen }: Props) {
  const [drop] = useState(isNew)
  const driver = post.mode === 'going'
  const hover = (id: string | null) => useApp.getState().set({ hover: id })
  const tag = [person.name, clock(post.time), ...(driver ? [vehicleName(post.vehicle)] : []), seatTag(post)].join(' · ')
  return (
    <Marker longitude={post.from.lng} latitude={post.from.lat} style={{ zIndex: focused ? 5 : matched ? 3 : 2 }}>
      <motion.div {...fade}>
        <button
          type="button" aria-label={tag} className={`relative grid size-11 place-items-center ${drop ? 'arrive ripple' : ''}`}
          onPointerEnter={(e) => e.pointerType === 'mouse' && hover(post.id)}
          onPointerLeave={(e) => e.pointerType === 'mouse' && hover(null)}
          onFocus={(e) => e.currentTarget.matches(':focus-visible') && hover(post.id)}
          onBlur={() => hover(null)}
          onClick={(e) => {
            e.stopPropagation()
            // On touch the first tap shows the name tag and the second opens the card.
            const touch = (e.nativeEvent as PointerEvent).pointerType === 'touch'
            if (touch && useApp.getState().hover !== post.id) hover(post.id)
            else onOpen(post.id)
          }}
        >
          <span className="lean relative grid size-full place-items-center">
            {matched && <span className="match-dot" />}
            <Arrow fill={driver ? '#0a0a0a' : '#fff'} turn={bearing(post.from, post.to)} className={`relative h-7 w-6 transition-transform ${focused ? 'scale-125' : ''}`} />
            {driver && (
              <span className="absolute -right-2 -top-1 flex items-center gap-0.5 rounded-full border-[1.5px] border-ink bg-white px-1 font-mono text-[11px] font-semibold leading-4">
                <Icon name={post.vehicle ?? 'car'} className="size-3.5" />{post.seats}
              </span>
            )}
          </span>
          {focused && <span className="tag pointer-events-none absolute bottom-full left-1/2 mb-2 -translate-x-1/2 rounded-md bg-ink px-2 py-1 text-white">{tag}</span>}
        </button>
      </motion.div>
    </Marker>
  )
}

export const ClusterMarker = ({ at, count, onOpen }: { at: LatLng; count: number; onOpen: () => void }) => (
  <Marker longitude={at.lng} latitude={at.lat} style={{ zIndex: 2 }}>
    <motion.button {...fade} type="button" aria-label={`${count} people here. Zoom in.`} onClick={(e) => { e.stopPropagation(); onOpen() }} className="grid size-11 place-items-center">
      <span className="lean grid size-10 place-items-center rounded-full border-2 border-ink bg-lime font-display text-base">{count}</span>
    </motion.button>
  </Marker>
)

export const YouMarker = ({ at, turn }: { at: LatLng; turn: number }) => (
  <Marker longitude={at.lng} latitude={at.lat} style={{ zIndex: 4, pointerEvents: 'none' }}>
    <span className="relative grid size-14 place-items-center">
      <span className="ring-pulse absolute inset-0 rounded-full border-2 border-ink bg-lime/30" />
      <Arrow fill="#b8e600" turn={turn} className="relative h-9 w-8" />
      <span className="sr-only">You</span>
    </span>
  </Marker>
)
