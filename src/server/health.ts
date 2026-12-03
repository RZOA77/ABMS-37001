import '@tanstack/react-start/server-only'
import { sql } from 'drizzle-orm'
import { db } from './db/client'
import { describeError, newReference } from './errors'

export type HealthResult =
  | { status: 200; body: { status: 'ok' } }
  | { status: 503; body: { status: 'unavailable'; reference: string } }

// The endpoint is public, so answer repeat calls from a short cache instead of
// opening a database connection for every request.
const CACHE_MS = 5_000
let cached: { at: number; result: Promise<HealthResult> } | undefined

export function checkDatabase(now = Date.now()): Promise<HealthResult> {
  if (!cached || now - cached.at >= CACHE_MS) {
    cached = { at: now, result: probe() }
  }
  return cached.result
}

/** Test hook: forget the cached answer. */
export function resetHealthCache() {
  cached = undefined
}

async function probe(): Promise<HealthResult> {
  try {
    await db().execute(sql`select 1`)
    return { status: 200, body: { status: 'ok' } }
  } catch (err) {
    // The reference ties the public response to this one log line.
    const reference = newReference()
    console.error(`[health] database check failed ref=${reference} ${describeError(err)}`)
    return { status: 503, body: { status: 'unavailable', reference } }
  }
}
