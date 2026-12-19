import path from 'node:path'
import type { NextConfig } from 'next'

const config: NextConfig = {
  // The backend folder above has its own lockfile, so pin the root to this app.
  devIndicators: false, // it covers the scene label
  turbopack: { root: path.resolve(__dirname) },
}
export default config
