'use client'
import { useEffect, useState } from 'react'
import { Layer, Source } from 'react-map-gl/maplibre'
import { slice } from '@/lib/geo'
import type { Line } from '@/lib/types'

const feature = (line: Line) => ({
  type: 'FeatureCollection' as const,
  features: line.length > 1 ? [{ type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: line } }] : [],
})
const round = { 'line-cap': 'round', 'line-join': 'round' } as const

/** Grows a line from its start, for a freshly posted or hovered route. */
function useDraw(line: Line, ms: number) {
  const [shown, setShown] = useState<{ of: Line; line: Line }>({ of: line, line: [] })
  useEffect(() => {
    if (line.length < 2 || !ms || matchMedia('(prefers-reduced-motion: reduce)').matches) return setShown({ of: line, line })
    let raf = 0
    const from = performance.now()
    const frame = (now: number) => {
      const t = Math.min(1, Math.max(0, now - from) / ms)
      setShown({ of: line, line: t < 1 ? slice(line, 0, Math.max(0.01, 1 - (1 - t) ** 3)) : line })
      if (t < 1) raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
    // `ms` only matters when the line changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [line])
  return shown.of === line ? shown.line : []
}

/** Your route is a small road: black with lime lane dashes. Theirs is dashed ink. The shared part is solid lime. */
export function RouteLayer({ mine, fresh, theirs, shared }: { mine: Line; fresh: boolean; theirs: Line; shared: Line }) {
  const road = useDraw(mine, fresh ? 1100 : 0)
  const other = useDraw(theirs, 450)
  return (
    <>
      <Source id="mine" type="geojson" data={feature(road)}>
        <Layer id="mine-road" type="line" layout={round} paint={{ 'line-color': '#0a0a0a', 'line-width': 7 }} />
        <Layer id="mine-dash" type="line" paint={{ 'line-color': '#b8e600', 'line-width': 3.5, 'line-dasharray': [3, 2] }} />
      </Source>
      <Source id="theirs" type="geojson" data={feature(other)}>
        <Layer id="theirs-glow" type="line" layout={round} paint={{ 'line-color': '#ffffff', 'line-width': 6 }} />
        <Layer id="theirs-dash" type="line" paint={{ 'line-color': '#0a0a0a', 'line-width': 3, 'line-dasharray': [2, 1.4] }} />
      </Source>
      <Source id="shared" type="geojson" data={feature(shared)}>
        <Layer id="shared-edge" type="line" layout={round} paint={{ 'line-color': '#0a0a0a', 'line-width': 12 }} />
        <Layer id="shared-lime" type="line" layout={round} paint={{ 'line-color': '#b8e600', 'line-width': 8.5 }} />
      </Source>
    </>
  )
}
