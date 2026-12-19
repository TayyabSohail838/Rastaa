'use client'
import { useEffect } from 'react'
import { ride, useUI } from '@/lib/ride'

/** Soft wind and a low bike hum, synthesised so there is no audio file to load. Off by default. */
export function SoundToggle() {
  const on = useUI((s) => s.sound)
  useEffect(() => {
    if (!on) return
    const ac = new AudioContext()
    const buffer = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
    const noise = new AudioBufferSourceNode(ac, { buffer, loop: true })
    const filter = new BiquadFilterNode(ac, { type: 'lowpass', frequency: 350 })
    const wind = new GainNode(ac, { gain: 0 })
    noise.connect(filter).connect(wind).connect(ac.destination)
    const osc = new OscillatorNode(ac, { type: 'triangle', frequency: 55 })
    const hum = new GainNode(ac, { gain: 0 })
    osc.connect(hum).connect(ac.destination)
    noise.start()
    osc.start()
    const timer = setInterval(() => {
      const s = ride.speed
      wind.gain.setTargetAtTime(0.025 + s * 0.09, ac.currentTime, 0.25)
      filter.frequency.setTargetAtTime(320 + s * 900, ac.currentTime, 0.25)
      hum.gain.setTargetAtTime(0.018 + s * 0.035, ac.currentTime, 0.25)
      osc.frequency.setTargetAtTime(52 + s * 45, ac.currentTime, 0.3)
    }, 80)
    return () => {
      clearInterval(timer)
      void ac.close()
    }
  }, [on])
  return (
    <button type="button" aria-pressed={on} onClick={() => useUI.getState().set({ sound: !on })} className="tag min-h-11 px-2">
      Sound {on ? 'on' : 'off'}
    </button>
  )
}
