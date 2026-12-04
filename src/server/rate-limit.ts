// Rate limits counted in the database (security checklist item 4), so every server
// instance shares one count. Fixed windows: the first hit opens a window, and once it has
// passed the next hit starts a new one in the same row.
//
// Keys never hold the raw email or IP: `purpose:` + a keyed hash, so the table can't be
// read back into a list of who tried to sign in from where.
import '@tanstack/react-start/server-only'
import { createHmac } from 'node:crypto'
import { sql } from 'drizzle-orm'
import type { Db } from './db/client'

export type Limit = { max: number; windowSeconds: number }

export const LIMITS = {
  // Per account: slows guessing one person's password. Per IP: slows spraying many accounts.
  signInEmail: { max: 10, windowSeconds: 15 * 60 },
  signInIp: { max: 50, windowSeconds: 15 * 60 },
  resetRequestEmail: { max: 3, windowSeconds: 60 * 60 },
  resetRequestIp: { max: 20, windowSeconds: 60 * 60 },
  resetCompleteIp: { max: 20, windowSeconds: 60 * 60 },
  // Ticket 04: invite links that don't work, per IP. Only failures count (review finding 3):
  // a whole office behind one address can open and accept their own invites freely, while
  // guessing at tokens is still slowed.
  inviteFailIp: { max: 20, windowSeconds: 60 * 60 },
  // Ticket 05: codes from the authenticator app (or backup codes). Per person: 10 tries in 15
  // minutes leaves a 6-digit code about 1 in 33,000 per window. Per IP: slows trying many people.
  // Better Auth also ends one sign-in challenge after 5 wrong codes and locks code entry for 15
  // minutes after 10 wrong in a row (its own counters, on auth_two_factors).
  twoFactorCodeUser: { max: 10, windowSeconds: 15 * 60 },
  twoFactorCodeIp: { max: 50, windowSeconds: 15 * 60 },
  // Starting setup or a move to a new phone (each start writes a secret and an audit event).
  twoFactorStartUser: { max: 10, windowSeconds: 60 * 60 },
} as const satisfies Record<string, Limit>

export function rateKey(secret: string, purpose: string, value: string) {
  const digest = createHmac('sha256', secret).update(`${purpose}\n${value}`).digest('base64url')
  return `${purpose}:${digest}`
}

/**
 * Count one hit against `key`. Returns false once more than `limit.max` hits fall in the
 * current window. One statement, so two requests at once can't both read the old count.
 */
export async function hit(database: Db, key: string, limit: Limit): Promise<boolean> {
  const window = `${limit.windowSeconds} seconds`
  const rows = await database.execute<{ count: number }>(sql`
    insert into rate_limits (key, window_start, count)
    values (${key}, now(), 1)
    on conflict (key) do update set
      count = case when rate_limits.window_start <= now() - ${window}::interval then 1 else rate_limits.count + 1 end,
      window_start = case when rate_limits.window_start <= now() - ${window}::interval then now() else rate_limits.window_start end
    returning count`)
  return Number(rows[0].count) <= limit.max
}

/** True while `key` is under its limit, without counting a hit. For "count only failures". */
export async function under(database: Db, key: string, limit: Limit): Promise<boolean> {
  const window = `${limit.windowSeconds} seconds`
  const rows = await database.execute<{ count: number }>(sql`
    select count from rate_limits where key = ${key} and window_start > now() - ${window}::interval`)
  return rows.length === 0 || Number(rows[0].count) < limit.max
}

/**
 * The caller's IP, for rate limiting only (never stored as is). On Vercel the platform sets
 * x-real-ip and the first x-forwarded-for entry; a client can't override them there.
 */
export function clientIp(headers: Headers): string {
  return headers.get('x-real-ip')?.trim() || headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
}
