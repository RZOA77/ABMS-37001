// Two-step sign-in with an authenticator app (ticket 05).
//
// Who does what:
//   - Better Auth's twoFactor plugin asks for the code at sign-in and creates the session
//     (POST /two-factor/verify-totp and /two-factor/verify-backup-code, wrapped in auth.ts).
//   - This file sets the authenticator up, moves it to a new phone, and lets an admin reset it.
//     These are ABMS's own audited writes, because the plugin's enable/disable endpoints can't
//     take our locks or audit events, and its enable would switch the old secret off before the
//     new one is checked. The secret and backup codes are stored exactly as the plugin expects
//     (same encryption, same JSON list), so it can read them at sign-in.
//
// Rules:
//   - Two-step sign-in is optional (decision 1, changed 4 Dec 2026): anyone can turn it on, move
//     it to a new phone, or turn it off, from My profile. Each needs the password; moving and
//     turning off also need a current code.
//   - A new secret only takes effect once a code from it is checked; until then the old one
//     (if any) keeps working.
//   - A code is accepted once: `last_used_step` only moves forward (and a trigger holds it).
//   - An admin can reset someone else's (lost phone), never their own.
//   - Audit events never hold a secret, a code, a URI or a backup code.
import '@tanstack/react-start/server-only'
import { createOTP } from '@better-auth/utils/otp'
import { generateRandomString, verifyPassword } from 'better-auth/crypto'
import { and, eq, ne, sql } from 'drizzle-orm'
import QRCode from 'qrcode'
import { z } from 'zod'
import { type CurrentUser, parseId, requireRole, requireUser } from './access'
import { audited, type Tx } from './audit'
import type { Db } from './db/client'
import { authAccounts, authSessions, authTwoFactors, users } from './db/schema'
import { NotFoundError, parseInput, UnauthenticatedError, UserError } from './errors'
import { hit, LIMITS, rateKey } from './rate-limit'
import {
  consumeCode,
  decrypt,
  encrypt,
  ISSUER,
  matchStep,
  normaliseCode,
  TOTP_DIGITS,
  TOTP_PERIOD_SECONDS,
  type TwoFactorKey,
  WRONG_CODE,
} from './totp'
import { lockUserAdmin } from './users'

export const BACKUP_CODE_COUNT = 10
/** How long a new secret waits for its first code before setup must start again. */
export const PENDING_MINUTES = 15

export const SETUP_EXPIRED = 'This setup has expired. Start again to get a new code to scan.'
export const TOO_MANY_CODES = 'Too many attempts. Please wait 15 minutes and try again.'
const PROOF_FAILED = 'Your password or code is not right.'

export type TwoFactorDeps = {
  /** From `(await auth.$context).secretConfig`. */
  key: TwoFactorKey
  /** The HMAC secret for rate-limit keys (BETTER_AUTH_SECRET). */
  rateSecret: string
  ip: string
}

/** Ten codes like `a1B2c-3D4e5`, the same shape as Better Auth's, which checks them at sign-in. */
function newBackupCodes() {
  return Array.from({ length: BACKUP_CODE_COUNT }, () => {
    const code = generateRandomString(10, 'a-z', '0-9', 'A-Z')
    return `${code.slice(0, 5)}-${code.slice(5)}`
  })
}

// ---------------------------------------------------------------------------------------
// Reading

export type TwoFactorStatus = { enabled: boolean }

export async function getTwoFactorStatus(database: Db, viewerId: unknown): Promise<TwoFactorStatus> {
  const viewer = await requireUser(database, viewerId)
  return { enabled: viewer.twoFactorEnabled }
}

// ---------------------------------------------------------------------------------------
// Setting up, and moving to a new phone

export type NewSecret = {
  /** The QR code to scan, as an SVG data URL drawn here (no third-party request). */
  qrDataUrl: string
  /** The same secret in base32, for typing in by hand. */
  manualKey: string
  /** Base32 in groups of four, easier to read out. */
  manualKeyGrouped: string
}

async function newSecretFor(email: string): Promise<{ secret: string; shown: NewSecret }> {
  // The same kind of secret Better Auth's own enable endpoint makes.
  const secret = generateRandomString(32)
  const uri = createOTP(secret, { digits: TOTP_DIGITS, period: TOTP_PERIOD_SECONDS }).url(ISSUER, email)
  const manualKey = new URL(uri).searchParams.get('secret') ?? ''
  const svg = await QRCode.toString(uri, { type: 'svg', errorCorrectionLevel: 'M', margin: 1 })
  return {
    secret,
    shown: {
      qrDataUrl: `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`,
      manualKey,
      manualKeyGrouped: manualKey.match(/.{1,4}/g)?.join(' ') ?? manualKey,
    },
  }
}

async function limitStart(database: Db, deps: TwoFactorDeps, userId: string) {
  if (!(await hit(database, rateKey(deps.rateSecret, 'two-factor-start-user', userId), LIMITS.twoFactorStartUser))) {
    throw new UserError(TOO_MANY_CODES, 429)
  }
}

async function limitCode(database: Db, deps: TwoFactorDeps, userId: string) {
  const okUser = await hit(database, rateKey(deps.rateSecret, 'two-factor-code-user', userId), LIMITS.twoFactorCodeUser)
  const okIp = await hit(database, rateKey(deps.rateSecret, 'two-factor-code-ip', deps.ip), LIMITS.twoFactorCodeIp)
  if (!okUser || !okIp) throw new UserError(TOO_MANY_CODES, 429)
}

/** The person's row, locked, so a reset, a setup or a deactivation for them take turns. */
async function lockPerson(tx: Tx, userId: string) {
  const [person] = await tx
    .select({ id: users.id, email: users.email, active: users.active, twoFactorEnabled: users.twoFactorEnabled })
    .from(users)
    .where(eq(users.id, userId))
    .for('update')
  if (!person?.active) throw new UnauthenticatedError()
  return person
}

/** Store `secret` as the one waiting for its first code. Creates the person's row on first use. */
async function storePending(tx: Tx, key: TwoFactorKey, userId: string, secret: string) {
  const pendingSecret = await encrypt(key, secret)
  const pendingExpiresAt = sql`clock_timestamp() + ${`${PENDING_MINUTES} minutes`}::interval`
  await tx
    .insert(authTwoFactors)
    .values({ userId, pendingSecret, pendingExpiresAt })
    .onConflictDoUpdate({ target: authTwoFactors.userId, set: { pendingSecret, pendingExpiresAt } })
}

/** The person's password is right. Their own, from auth_accounts; scrypt, as Better Auth hashes it. */
async function passwordIsRight(database: Db, userId: string, password: string) {
  const [account] = await database
    .select({ hash: authAccounts.password })
    .from(authAccounts)
    .where(and(eq(authAccounts.userId, userId), eq(authAccounts.providerId, 'credential')))
  return Boolean(account?.hash) && (await verifyPassword({ hash: account!.hash!, password }))
}

const setupInput = z.object({ password: z.string().min(1).max(128) })
const WRONG_PASSWORD = 'Your password is not right.'

/**
 * Turning two-step sign-in on (My profile). Needs the password, so a session left open on a
 * shared computer can't put someone else's phone on the account and lock its owner out.
 * Starting again replaces the secret waiting to be checked.
 */
export async function startSetup(database: Db, viewer: CurrentUser, input: unknown, deps: TwoFactorDeps): Promise<NewSecret> {
  const me = await requireUser(database, viewer)
  const { password } = parseInput(setupInput, input)
  await limitStart(database, deps, me.id)
  if (!(await passwordIsRight(database, me.id, password))) {
    await audited(database, me.id, async (_tx, record) => {
      record({ entityType: 'user', entityId: me.id, action: 'two_factor_setup_failed', after: { reason: 'password' } })
    })
    throw new UserError(WRONG_PASSWORD)
  }
  return audited(database, me.id, async (tx, record) => {
    const person = await lockPerson(tx, me.id)
    if (person.twoFactorEnabled) throw new UserError('Two-step sign-in is already on. To use a new phone, go to My profile.', 409)
    const { secret, shown } = await newSecretFor(person.email)
    await storePending(tx, deps.key, me.id, secret)
    record({ entityType: 'user', entityId: me.id, action: 'two_factor_setup_started', after: { method: 'totp' } })
    return shown
  })
}

const changeInput = z.object({ password: z.string().min(1).max(128), code: z.string() })

/**
 * Moving to a new phone (My profile). Needs the password and a code from the current app, so
 * a session left open on a shared computer isn't enough. The current app keeps working until
 * the new one's first code is checked.
 */
export async function startChange(database: Db, viewer: CurrentUser, input: unknown, deps: TwoFactorDeps): Promise<NewSecret> {
  const me = await requireUser(database, viewer)
  const { password, code: rawCode } = parseInput(changeInput, input)
  await limitCode(database, deps, me.id)
  const code = normaliseCode(rawCode)
  const passwordOk = await passwordIsRight(database, me.id, password)
  // Checked on its own, before the transaction: the code is used up even when the password was
  // wrong, so it can't be tried again either way.
  const check = code ? await consumeCode(database, deps.key, me.id, code) : null
  if (!passwordOk || !check?.ok) {
    await audited(database, me.id, async (_tx, record) => {
      record({ entityType: 'user', entityId: me.id, action: 'two_factor_change_failed', after: { reason: 'password_or_code' } })
    })
    throw new UserError(PROOF_FAILED)
  }
  return audited(database, me.id, async (tx, record) => {
    const person = await lockPerson(tx, me.id)
    if (!person.twoFactorEnabled) throw new UserError('Two-step sign-in is not set up yet.', 409)
    const { secret, shown } = await newSecretFor(person.email)
    await storePending(tx, deps.key, me.id, secret)
    record({ entityType: 'user', entityId: me.id, action: 'two_factor_change_started', after: { method: 'totp' } })
    return shown
  })
}

const finishInput = z.object({ code: z.string() })

export type FinishResult = {
  /** Shown once. Each works once instead of a code, for when the phone is lost. */
  backupCodes: string[]
  /** True for a first setup (two-step was off), false for a move to a new phone. */
  firstSetup: boolean
}

/**
 * Check the first code from the new secret, then make it the one in use: two-step sign-in is
 * on, new backup codes replace any old ones, and the person's other sessions end (a session
 * opened elsewhere with only the password, or on the old phone's watch, doesn't carry over).
 */
export async function finishSetup(
  database: Db,
  viewer: CurrentUser,
  sessionId: string,
  input: unknown,
  deps: TwoFactorDeps,
): Promise<FinishResult> {
  const me = await requireUser(database, viewer)
  const { code: rawCode } = parseInput(finishInput, input)
  await limitCode(database, deps, me.id)
  const code = normaliseCode(rawCode)
  if (!code) throw new UserError(WRONG_CODE)
  return audited(database, me.id, async (tx, record) => {
    const person = await lockPerson(tx, me.id)
    const [row] = await tx
      .select({
        id: authTwoFactors.id,
        pendingSecret: authTwoFactors.pendingSecret,
        pendingLive: sql<boolean>`${authTwoFactors.pendingExpiresAt} > clock_timestamp()`,
      })
      .from(authTwoFactors)
      .where(eq(authTwoFactors.userId, me.id))
      .for('update')
    if (!row?.pendingSecret || !row.pendingLive) throw new UserError(SETUP_EXPIRED, 409)
    const secret = await decrypt(deps.key, row.pendingSecret)
    const step = await matchStep(secret, code)
    if (step === null) throw new UserError(WRONG_CODE)
    const backupCodes = newBackupCodes()
    await tx
      .update(authTwoFactors)
      .set({
        secret: row.pendingSecret,
        backupCodes: await encrypt(deps.key, JSON.stringify(backupCodes)),
        verified: true,
        // A new secret: its own steps, starting from the one just used.
        lastUsedStep: step,
        failedVerificationCount: 0,
        lockedUntil: null,
        pendingSecret: null,
        pendingExpiresAt: null,
      })
      .where(eq(authTwoFactors.id, row.id))
    if (!person.twoFactorEnabled) await tx.update(users).set({ twoFactorEnabled: true }).where(eq(users.id, me.id))
    const ended = await tx
      .delete(authSessions)
      .where(and(eq(authSessions.userId, me.id), ne(authSessions.id, sessionId)))
      .returning({ id: authSessions.id })
    const firstSetup = !person.twoFactorEnabled
    record({
      entityType: 'user',
      entityId: me.id,
      action: firstSetup ? 'two_factor_enabled' : 'two_factor_changed',
      before: { two_factor: firstSetup ? 'off' : 'on' },
      after: { two_factor: 'on', method: 'totp', backup_codes: backupCodes.length, other_sessions_ended: ended.length },
    })
    return { backupCodes, firstSetup }
  })
}

/** Two-step off, authenticator and backup codes cleared. Off first: the database refuses the other order. */
async function clearTwoFactor(tx: Tx, userId: string, wasOn: boolean) {
  if (wasOn) await tx.update(users).set({ twoFactorEnabled: false }).where(eq(users.id, userId))
  await tx
    .update(authTwoFactors)
    .set({
      secret: null,
      backupCodes: null,
      verified: false,
      lastUsedStep: null,
      failedVerificationCount: 0,
      lockedUntil: null,
      pendingSecret: null,
      pendingExpiresAt: null,
    })
    .where(eq(authTwoFactors.userId, userId))
}

const turnOffInput = z.object({ password: z.string().min(1).max(128), code: z.string() })

/**
 * Turning two-step sign-in off (My profile; decision 1 changed). Needs the password and a
 * current code, like moving to a new phone. Ends the person's other sessions: one opened with
 * both factors elsewhere shouldn't outlive the protection it was opened under.
 */
export async function turnOffTwoFactor(
  database: Db,
  viewer: CurrentUser,
  sessionId: string,
  input: unknown,
  deps: TwoFactorDeps,
) {
  const me = await requireUser(database, viewer)
  const { password, code: rawCode } = parseInput(turnOffInput, input)
  await limitCode(database, deps, me.id)
  const code = normaliseCode(rawCode)
  const passwordOk = await passwordIsRight(database, me.id, password)
  // As in startChange: the code is used up whether or not the password was right.
  const check = code ? await consumeCode(database, deps.key, me.id, code) : null
  if (!passwordOk || !check?.ok) {
    await audited(database, me.id, async (_tx, record) => {
      record({ entityType: 'user', entityId: me.id, action: 'two_factor_off_failed', after: { reason: 'password_or_code' } })
    })
    throw new UserError(PROOF_FAILED)
  }
  return audited(database, me.id, async (tx, record) => {
    const person = await lockPerson(tx, me.id)
    if (!person.twoFactorEnabled) throw new UserError('Two-step sign-in is already off.', 409)
    await clearTwoFactor(tx, me.id, true)
    const ended = await tx
      .delete(authSessions)
      .where(and(eq(authSessions.userId, me.id), ne(authSessions.id, sessionId)))
      .returning({ id: authSessions.id })
    record({
      entityType: 'user',
      entityId: me.id,
      action: 'two_factor_disabled',
      before: { two_factor: 'on' },
      after: { two_factor: 'off', by: 'self', other_sessions_ended: ended.length },
    })
    return { ok: true as const }
  })
}

// ---------------------------------------------------------------------------------------
// Admin reset

const resetInput = z.object({ userId: z.guid() })

/**
 * For a lost phone (decision 2). Turns two-step off and clears the secret and backup codes; the
 * person signs in with their password and can turn it on again in My profile. Ends their sessions,
 * so nobody stays signed in on the lost phone. Admin only, and never on yourself: an admin who
 * lost their phone uses a backup code, or asks another admin.
 */
export async function resetTwoFactor(database: Db, actorId: unknown, input: unknown) {
  const actor = await requireUser(database, actorId)
  requireRole(actor, 'admin')
  const { userId } = parseInput(resetInput, input)
  const target = parseId(userId)
  if (target === actor.id) {
    throw new UserError("You can't reset your own two-step sign-in. Use a backup code, or ask another admin.", 409)
  }
  return audited(database, actor.id, async (tx, record) => {
    await lockUserAdmin(tx, actor.id)
    const [person] = await tx
      .select({ id: users.id, twoFactorEnabled: users.twoFactorEnabled })
      .from(users)
      .where(eq(users.id, target))
      .for('update')
    if (!person) throw new NotFoundError()
    const [row] = await tx
      .select({ id: authTwoFactors.id, pending: sql<boolean>`${authTwoFactors.pendingSecret} IS NOT NULL` })
      .from(authTwoFactors)
      .where(eq(authTwoFactors.userId, target))
      .for('update')
    if (!person.twoFactorEnabled && !row?.pending) throw new UserError('Two-step sign-in is already off for this person.', 409)
    if (row) await clearTwoFactor(tx, target, person.twoFactorEnabled)
    const ended = await tx.delete(authSessions).where(eq(authSessions.userId, target)).returning({ id: authSessions.id })
    record({
      entityType: 'user',
      entityId: target,
      action: 'two_factor_reset',
      before: { two_factor: person.twoFactorEnabled ? 'on' : 'off' },
      after: { two_factor: 'off', by: 'admin', sessions_ended: ended.length },
    })
    return { ok: true as const }
  })
}
