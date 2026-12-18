// Spins up an in-memory Postgres + PostGIS (PGlite), applies the Supabase stub,
// every migration in order, and the seed. Used by the tests.
import { PGlite } from '@electric-sql/pglite'
import { postgis } from '@electric-sql/pglite-postgis'
import { readFileSync, readdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => readFileSync(join(root, p), 'utf8')

export async function createDb({ seed = true } = {}) {
  const db = await PGlite.create({ extensions: { postgis } })
  await db.exec(read('tests/supabase-stub.sql'))
  for (const f of readdirSync(join(root, 'supabase/migrations')).sort()) {
    try {
      await db.exec(read(`supabase/migrations/${f}`))
    } catch (e) {
      throw new Error(`migration ${f} failed: ${e.message}`)
    }
  }
  if (seed) await db.exec(read('supabase/seed.sql'))
  return db
}

// Run queries as a signed-in user (role authenticated + JWT sub), like PostgREST does.
// Pass userId = null to run as anon.
export async function as(db, userId, fn) {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${userId ? 'authenticated' : 'anon'}`)
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [userId ?? ''])
    return fn(tx)
  })
}
