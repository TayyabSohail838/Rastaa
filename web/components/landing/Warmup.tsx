'use client'
import { useEffect } from 'react'
import { useThree } from '@react-three/fiber'

/**
 * Compiles every shader in the background, then calls `onReady`.
 * The canvas stays paused until then: drawing sooner would freeze the page while it waits for them.
 */
export function Warmup({ onReady }: { onReady: () => void }) {
  const { gl, scene, camera } = useThree()
  useEffect(() => {
    let live = true
    const done = () => {
      if (live) onReady()
      live = false
    }
    const limit = setTimeout(done, 4000) // never leave the road blank if a driver stays silent
    gl.compileAsync(scene, camera).then(done, done)
    return () => {
      live = false
      clearTimeout(limit)
    }
  }, [])
  return null
}
