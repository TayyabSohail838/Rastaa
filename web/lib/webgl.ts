let supported: boolean | undefined

/** Checked once, and the test context is released, because browsers only allow a few at a time. */
export const hasWebGL = () => {
  if (supported !== undefined) return supported
  try {
    const gl = document.createElement('canvas').getContext('webgl2')
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
    supported = !!gl
  } catch {
    supported = false
  }
  return supported
}
