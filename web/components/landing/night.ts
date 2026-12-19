import * as THREE from 'three'

/** Colours of the 3D street, by time of day. */
export const DAY = {
  fog: '#ffffff', road: '#f4f4f2', line: '#0a0a0a', dash: '#0a0a0a', pave: '#fafaf8', kerb: '#9a9a9a', joint: '#d2d2d0',
  haze: '#9a9a9a', shopSign: '#ffffff',
}
export const NIGHT: typeof DAY = {
  fog: '#141b35', road: '#222842', line: '#aab4d6', dash: '#ffd56b', pave: '#1a2036', kerb: '#4b557c', joint: '#2b3252',
  haze: '#39436b', shopSign: '#ffdf9e',
}
export const LAMPLIGHT = '#ffc766'

function canvasTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  draw(canvas.getContext('2d')!)
  const t = new THREE.CanvasTexture(canvas)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

/** Soft round spot: street-light halos and the pools under them. */
export const glowTexture = () => canvasTexture(128, 128, (c) => {
  const g = c.createRadialGradient(64, 64, 0, 64, 64, 64)
  g.addColorStop(0, 'rgba(255,255,255,1)')
  g.addColorStop(0.25, 'rgba(255,255,255,0.6)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  c.fillStyle = g
  c.fillRect(0, 0, 128, 128)
})

/** Fades from the top (the bulb) to nothing at the ground. */
export const shaftTexture = () => canvasTexture(4, 128, (c) => {
  const g = c.createLinearGradient(0, 0, 0, 128)
  g.addColorStop(0, 'rgba(255,255,255,1)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  c.fillStyle = g
  c.fillRect(0, 0, 4, 128)
})

/** A headlight patch on the road: narrow by the wheel, wide and faint far ahead. */
export const beamTexture = () => canvasTexture(256, 512, (c) => {
  c.filter = 'blur(18px)'
  const g = c.createLinearGradient(0, 512, 0, 0)
  g.addColorStop(0, 'rgba(255,255,255,0.9)')
  g.addColorStop(0.45, 'rgba(255,255,255,0.55)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  c.fillStyle = g
  c.beginPath()
  c.moveTo(100, 500)
  c.lineTo(156, 500)
  c.lineTo(232, 40)
  c.lineTo(24, 40)
  c.fill()
})
