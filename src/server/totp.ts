// Authenticator-app codes (TOTP, RFC 6238), ticket 05: checking a code, once, against a
// person's secret. Shared by sign-in (auth.ts) and setup (two-factor.ts). Kept apart from
// two-factor.ts so auth.ts can use it without importing the user-admin code.
import '@tanstack/react-start/server-only'
import { createOTP } from '@better-auth/utils/otp'
import { symmetricDecrypt, symmetricEncrypt } from 'better-auth/crypto'
import { and, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { Tx } from './audit'
import type { Db } from './db/client'
import { authTwoFactors } from './db/schema'

export const TOTP_DIGITS = 6
export const TOTP_PERIOD_SECONDS = 30
/** Steps either side of now that are accepted, for a phone clock a little off. Same as Better Auth's default. */
export const TOTP_WINDOW = 1
export const ISSUER = 'ABMS'

export const WRONG_CODE = "That code isn't right. Check your phone's clock is set automatically, and use the newest code."
/** Better Auth's encryption key (its `secretConfig`), so what we store is what the plugin reads. */
export type TwoFactorKey = Parameters<typeof symmetricEncrypt>[0]['key']

// ---------------------------------------------------------------------------------------
// Codes

const codeInput = z
  .string()
  .transform((s) => s.replace(/\s+/g, ''))
  .pipe(z.string().regex(/^\d{6}$/, 'Enter the 6-digit code from your authenticator app.'))

/** The 6 digits typed, without spaces, or null if it isn't 6 digits. */
export function normaliseCode(value: unknown): string | null {
  const parsed = codeInput.safeParse(value)
  return parsed.success ? parsed.data : null
}

function constantTimeEqual(a: string, b: string) {
  let diff = a.length ^ b.length
  for (let i = 0; i < b.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

/**
 * The 30-second step `code` belongs to, within TOTP_WINDOW of now, or null. Checks every step
 * in the window, whatever matches, so the time taken doesn't say which one did.
 */
export async function matchStep(secret: string, code: string, now = Date.now()): Promise<number | null> {
  const otp = createOTP(secret, { digits: TOTP_DIGITS, period: TOTP_PERIOD_SECONDS })
  const current = Math.floor(now / (TOTP_PERIOD_SECONDS * 1000))
  let found: number | null = null
  for (let step = current - TOTP_WINDOW; step <= current + TOTP_WINDOW; step++) {
    if (constantTimeEqual(code, await otp.hotp(step)) && found === null) found = step
  }
  return found
}

export const encrypt = (key: TwoFactorKey, data: string) => symmetricEncrypt({ key, data })
export const decrypt = (key: TwoFactorKey, data: string) => symmetricDecrypt({ key, data })


export type CodeCheck = { ok: true; step: number } | { ok: false; reason: 'wrong' | 'used' }

/**
 * Accept `code` for this person's secret in use, once. Moves `last_used_step` forward in one
 * statement, so two requests with the same code can't both pass. Used at sign-in (auth.ts)
 * and before moving to a new phone. `wrong`: no match (or nothing set up); `used`: it matched
 * a step that was already used, i.e. a replay.
 */
export async function consumeCode(database: Db | Tx, key: TwoFactorKey, userId: string, code: string): Promise<CodeCheck> {
  const [row] = await database
    .select({ secret: authTwoFactors.secret })
    .from(authTwoFactors)
    .where(and(eq(authTwoFactors.userId, userId), eq(authTwoFactors.verified, true)))
  if (!row?.secret) return { ok: false, reason: 'wrong' }
  const step = await matchStep(await decrypt(key, row.secret), code)
  if (step === null) return { ok: false, reason: 'wrong' }
  const moved = await database
    .update(authTwoFactors)
    .set({ lastUsedStep: step })
    .where(
      and(
        eq(authTwoFactors.userId, userId),
        eq(authTwoFactors.verified, true),
        eq(authTwoFactors.secret, row.secret),
        sql`(${authTwoFactors.lastUsedStep} IS NULL OR ${authTwoFactors.lastUsedStep} < ${step})`,
      ),
    )
    .returning({ id: authTwoFactors.id })
  return moved.length === 1 ? { ok: true, step } : { ok: false, reason: 'used' }
}
