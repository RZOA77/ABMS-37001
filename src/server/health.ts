import '@tanstack/react-start/server-only'
import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { db } from './db/client'

export type HealthResult =
  | { status: 200; body: { status: 'ok' } }
  | { status: 503; body: { status: 'unavailable'; reference: string } }

export async function checkDatabase(): Promise<HealthResult> {
  try {
    await db().execute(sql`select 1`)
    return { status: 200, body: { status: 'ok' } }
  } catch (err) {
    // The reference ties the public response to this one log line.
    const reference = randomUUID().slice(0, 8).toUpperCase()
    // Name and code only: driver messages can contain the host or user name.
    const kind = err instanceof Error ? err.name : 'UnknownError'
    const code = (err as { code?: unknown })?.code
    console.error(`[health] database check failed ref=${reference} kind=${kind} code=${String(code ?? '-')}`)
    return { status: 503, body: { status: 'unavailable', reference } }
  }
}
