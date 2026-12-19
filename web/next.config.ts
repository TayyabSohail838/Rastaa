import { existsSync } from 'node:fs'
import path from 'node:path'
import type { NextConfig } from 'next'

// The Supabase keys live in the folder above, next to the backend. Anything set in web/.env.local still wins.
const shared = path.resolve(__dirname, '..', '.env.local')
if (existsSync(shared)) process.loadEnvFile(shared)

const config: NextConfig = {
  // The backend folder above has its own lockfile, so pin the root to this app.
  devIndicators: false, // it covers the scene label
  turbopack: { root: path.resolve(__dirname) },
}
export default config
