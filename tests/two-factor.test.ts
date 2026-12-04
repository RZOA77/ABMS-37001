// Ticket 05: two-step sign-in with an authenticator app. Better Auth runs for real against a
// test database, connected as a member of `abms_app`, so every test also proves the grants.
// Codes are made the way a phone app makes them, from the key shown at setup.
import { base32 } from '@better-auth/utils/base32'
import { createOTP } from '@better-auth/utils/otp'
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { runMigrations } from '../scripts/db-migrate'
import { seed } from '../scripts/db-seed'
import { loadCurrentUser, type CurrentUser } from '../src/server/access'
import {
  ALLOWED_AUTH_ENDPOINTS,
  createAuth,
  handleAuthRequest,
  SIGN_IN_EXPIRED,
  TOO_MANY_ATTEMPTS,
  TOO_MANY_WRONG_CODES,
  WRONG_BACKUP_CODE,
  type Auth,
} from '../src/server/auth'
import type { Db } from '../src/server/db/client'
import * as schema from '../src/server/db/schema'
import { NotFoundError, UnauthenticatedError, UserError } from '../src/server/errors'
import { memoryMailer } from '../src/server/mail'
import { signedInFromHeaders } from '../src/server/session'
import { WRONG_CODE, type TwoFactorKey } from '../src/server/totp'
import {
  finishSetup,
  resetTwoFactor,
  turnOffTwoFactor,
  SETUP_EXPIRED,
  startChange,
  startSetup,
  type TwoFactorDeps,
} from '../src/server/two-factor'
import { acceptInviteAndSignIn } from '../src/server/invite-sign-in'
import { getUserDetail, inviteUser } from '../src/server/users'
import { createAppLogin, createTestDatabase } from './helpers/test-db'

const BASE = 'http://localhost:3000'
const PASSWORD = 'sample password for tests'
const SECRET = 'test-secret-that-is-at-least-32-characters-long'
const d = (local: string) => `${local}@company.com.my`

let testDb: Awaited<ReturnType<typeof createTestDatabase>>
let appLogin: Awaited<ReturnType<typeof createAppLogin>>
let owner: ReturnType<typeof postgres>
let appClient: ReturnType<typeof postgres>
let database: Db
let auth: Auth
let key: TwoFactorKey
let mail: ReturnType<typeof memoryMailer>

beforeAll(async () => {
  testDb = await createTestDatabase()
  await runMigrations(testDb.url)
  await seed(testDb.url, { password: PASSWORD })
  appLogin = await createAppLogin(testDb.url)
  owner = postgres(testDb.url, { max: 1, onnotice: () => {} })
  appClient = postgres(appLogin.url, { max: 3, onnotice: () => {} })
  database = drizzle(appClient, { schema, casing: 'snake_case' })
  mail = memoryMailer()
  auth = createAuth({ database, secret: SECRET, baseURL: BASE, mailer: mail.mailer })
  key = (await auth.$context).secretConfig
})

afterAll(async () => {
  await appClient?.end()
  await owner?.end()
  await testDb?.drop()
  await appLogin?.drop()
})

// Codes depend on the clock, and a code's 30-second step can be used only once. The test clock
// only ever moves forward, across tests too, so no test meets a step an earlier one used up.
let clock = Date.now()
function startClock() {
  clock = Math.max(clock, Date.now())
  vi.useFakeTimers({ toFake: ['Date'], now: clock })
}
function stopClock() {
  clock = Date.now()
  vi.useRealTimers()
}

beforeEach(async () => {
  await owner`delete from rate_limits`
  startClock()
})

afterEach(() => {
  stopClock()
})

/** Move the clock on by whole 30-second steps, so a new code comes up. */
const nextStep = (steps = 1) => vi.setSystemTime(Date.now() + steps * 30_000)

let ipCounter = 0
function post(path: string, body: unknown, opts: { cookie?: string; ip?: string } = {}) {
  const headers = new Headers({ 'content-type': 'application/json', origin: BASE, 'x-real-ip': opts.ip ?? `10.1.0.${++ipCounter % 250}` })
  if (opts.cookie) headers.set('cookie', opts.cookie)
  return handleAuthRequest(auth, new Request(`${BASE}/api/auth${path}`, { method: 'POST', headers, body: JSON.stringify(body) }))
}

/** The cookie header a browser would send back: every cookie still set after `res`. */
function cookiesAfter(res: Response, before = '') {
  const jar = new Map(before.split('; ').filter(Boolean).map((c) => c.split('=', 2) as [string, string]))
  for (const c of res.headers.getSetCookie()) {
    const [pair, ...attrs] = c.split(';')
    const [name, value] = [pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1)]
    if (attrs.some((a) => /max-age=0\b/i.test(a.trim())) || value === '') jar.delete(name)
    else jar.set(name, value)
  }
  return [...jar].map(([n, v]) => `${n}=${v}`).join('; ')
}

const sessionCookieOf = (res: Response) => res.headers.getSetCookie().find((c) => c.startsWith('abms.session_token=') && !/max-age=0\b/i.test(c))

const idOf = (email: string) => owner`select id from users where email = ${email}`.then((r) => r[0].id as string)
const eventsOf = (id: string, action: string) =>
  owner`select actor_id, before, after from audit_events where entity_type = 'user' and entity_id = ${id} and action = ${action} order by at`
const sessionsOf = async (email: string) => owner`select id, expires_at from auth_sessions where user_id = ${await idOf(email)}`
const deps = (ip = '10.9.9.9'): TwoFactorDeps => ({ key, rateSecret: SECRET, ip })

const secretFrom = (manualKey: string) => new TextDecoder().decode(base32.decode(manualKey))
const codeFor = (secret: string, offsetSteps = 0) =>
  createOTP(secret, { digits: 6, period: 30 }).hotp(Math.floor(Date.now() / 30_000) + offsetSteps)

async function signedIn(cookie: string) {
  return signedInFromHeaders(database, auth, new Headers({ cookie }))
}

/** Password step only: the response and the cookies a browser would hold afterwards. */
async function passwordStep(email: string, rememberMe = false) {
  const res = await post('/sign-in/email', { email, password: PASSWORD, rememberMe })
  return { res, cookie: cookiesAfter(res) }
}

/** Sign in with the password only, for someone without two-step yet. */
async function signInWithoutCode(email: string) {
  const { res, cookie } = await passwordStep(email)
  expect(res.status).toBe(200)
  const found = await signedIn(cookie)
  expect(found).not.toBeNull()
  return { cookie, user: found!.user, sessionId: found!.sessionId }
}

/** Set up two-step sign-in for `email` from scratch, as the setup page does. Returns the secret. */
async function enrol(email: string) {
  const { user, sessionId, cookie } = await signInWithoutCode(email)
  const shown = await startSetup(database, user, { password: PASSWORD }, deps())
  const secret = secretFrom(shown.manualKey)
  const result = await finishSetup(database, user, sessionId, { code: await codeFor(secret) }, deps())
  return { secret, backupCodes: result.backupCodes, cookie }
}

async function refusal(p: Promise<unknown>) {
  try {
    await p
  } catch (err) {
    return err
  }
  throw new Error('expected a refusal')
}

describe('turning two-step sign-in on (decision 1, changed: optional for everyone)', () => {
  it('without it, a password alone signs in, with no code step', async () => {
    const { user } = await signInWithoutCode(d('nurul.huda'))
    expect(user.twoFactorEnabled).toBe(false)
  })

  it('needs the password: a wrong one is refused and audited, and nothing is stored', async () => {
    const { user } = await signInWithoutCode(d('nurul.huda'))
    const err = (await refusal(startSetup(database, user, { password: 'not my password' }, deps()))) as UserError
    expect(err).toBeInstanceOf(UserError)
    expect(err.message).toBe('Your password is not right.')
    expect(await owner`select id from auth_two_factors where user_id = ${user.id}`).toHaveLength(0)
    const [failed] = await eventsOf(user.id, 'two_factor_setup_failed')
    expect(failed.after).toEqual({ reason: 'password' })
  })

  it('starting is limited to 10 an hour per person (each start writes a secret and an audit event)', async () => {
    const { user } = await signInWithoutCode(d('hafiz.ismail'))
    for (let i = 0; i < 10; i++) await startSetup(database, user, { password: PASSWORD }, deps())
    const err = (await refusal(startSetup(database, user, { password: PASSWORD }, deps()))) as UserError
    expect(err).toBeInstanceOf(UserError)
    expect(err.status).toBe(429)
  })

  it('setup: shows a QR code and key; two-step stays off until a right first code; nothing secret in the audit', async () => {
    const { user, sessionId } = await signInWithoutCode(d('ravi.chandran'))
    const shown = await startSetup(database, user, { password: PASSWORD }, deps())
    expect(shown.qrDataUrl).toMatch(/^data:image\/svg\+xml;base64,/)
    expect(shown.manualKey).toMatch(/^[A-Z2-7]+$/)
    const secret = secretFrom(shown.manualKey)
    const [row] = await owner`select secret, verified, pending_secret from auth_two_factors where user_id = ${user.id}`
    expect(row.verified).toBe(false)
    expect(row.secret).toBeNull()
    expect(row.pending_secret).not.toContain(secret) // stored encrypted
    expect((await loadCurrentUser(database, user.id))!.twoFactorEnabled).toBe(false)

    expect(((await refusal(finishSetup(database, user, sessionId, { code: '000000' }, deps()))) as Error).message).toBe(WRONG_CODE)
    expect((await loadCurrentUser(database, user.id))!.twoFactorEnabled).toBe(false)

    const { backupCodes, firstSetup } = await finishSetup(database, user, sessionId, { code: await codeFor(secret) }, deps())
    expect(firstSetup).toBe(true)
    expect(backupCodes).toHaveLength(10)
    for (const c of backupCodes) expect(c).toMatch(/^[A-Za-z0-9]{5}-[A-Za-z0-9]{5}$/)
    expect((await loadCurrentUser(database, user.id))!.twoFactorEnabled).toBe(true)

    const [enabled] = await eventsOf(user.id, 'two_factor_enabled')
    expect(enabled.actor_id).toBe(user.id)
    expect(enabled.after).toMatchObject({ two_factor: 'on', method: 'totp', backup_codes: 10 })
    const trail = JSON.stringify(await owner`select before, after from audit_events where entity_id = ${user.id}`)
    expect(trail).not.toContain(secret)
    expect(trail).not.toContain(shown.manualKey)
    for (const c of backupCodes) expect(trail).not.toContain(c)
  })

  it('setup ends the person\'s other sessions, which were opened with only a password', async () => {
    const other = await signInWithoutCode(d('hafiz.ismail'))
    const { user, sessionId } = await signInWithoutCode(d('hafiz.ismail'))
    const secret = secretFrom((await startSetup(database, user, { password: PASSWORD }, deps())).manualKey)
    await finishSetup(database, user, sessionId, { code: await codeFor(secret) }, deps())
    expect(await signedIn(other.cookie)).toBeNull()
    const left = await sessionsOf(d('hafiz.ismail'))
    expect(left.map((s) => s.id)).toEqual([sessionId])
  })

  it('a setup left too long must start again', async () => {
    const { user, sessionId } = await signInWithoutCode(d('meiling.ong'))
    const secret = secretFrom((await startSetup(database, user, { password: PASSWORD }, deps())).manualKey)
    await owner`update auth_two_factors set pending_expires_at = now() - interval '1 second' where user_id = ${user.id}`
    const err = (await refusal(finishSetup(database, user, sessionId, { code: await codeFor(secret) }, deps()))) as Error
    expect(err.message).toBe(SETUP_EXPIRED)
  })

  it('setting up again when it is already on is refused (move to a new phone from My profile instead)', async () => {
    await enrol(d('weiming.lim'))
    const user = (await loadCurrentUser(database, await idOf(d('weiming.lim'))))!
    expect(await refusal(startSetup(database, user, { password: PASSWORD }, deps()))).toBeInstanceOf(UserError)
  })
})

describe('sign-in with two-step on (done when 1, 2, 3, 7)', () => {
  let secret: string
  let backupCodes: string[]
  beforeAll(async () => {
    startClock()
    ;({ secret, backupCodes } = await enrol(d('jason.wong')))
    stopClock()
  })

  it('a right password alone gives no session: the code is asked for, and nothing usable is left behind', async () => {
    nextStep()
    const { res, cookie } = await passwordStep(d('jason.wong'))
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ twoFactorRedirect: true, twoFactorMethods: ['totp'] })
    expect(sessionCookieOf(res)).toBeUndefined()
    expect(await signedIn(cookie)).toBeNull()
    // Only the session the setup was done in; the password step's own was deleted again.
    expect(await sessionsOf(d('jason.wong'))).toHaveLength(1)
    const asked = await eventsOf(await idOf(d('jason.wong')), 'sign_in_code_asked')
    expect(asked.length).toBeGreaterThan(0)
  })

  it('a right code then signs in, audited as password + code; without "keep me signed in", 8 hours at most', async () => {
    nextStep()
    const { cookie } = await passwordStep(d('jason.wong'))
    const res = await post('/two-factor/verify-totp', { code: await codeFor(secret) }, { cookie })
    expect(res.status).toBe(200)
    expect(JSON.stringify(await res.json())).not.toMatch(/"token"/)
    expect(sessionCookieOf(res)).not.toMatch(/Max-Age/i)
    const me = await signedIn(cookiesAfter(res, cookie))
    expect(me?.user.email).toBe(d('jason.wong'))
    for (const s of await sessionsOf(d('jason.wong'))) {
      expect((new Date(s.expires_at).getTime() - Date.now()) / 3_600_000).toBeLessThanOrEqual(8)
    }
    const signIns = await eventsOf(me!.user.id, 'sign_in')
    expect(signIns.at(-1)!.after).toEqual({ method: 'password+totp', remember_me: false })
  })

  it('"keep me signed in" carries through the code step: 14 days', async () => {
    nextStep()
    const { cookie } = await passwordStep(d('jason.wong'), true)
    const res = await post('/two-factor/verify-totp', { code: await codeFor(secret) }, { cookie })
    expect(res.status).toBe(200)
    expect(sessionCookieOf(res)).toMatch(/Max-Age=1209600/)
    const signIns = await eventsOf(await idOf(d('jason.wong')), 'sign_in')
    expect(signIns.at(-1)!.after).toEqual({ method: 'password+totp', remember_me: true })
  })

  it('a wrong code is refused with one message, audited, and leaves no session', async () => {
    nextStep()
    const { cookie } = await passwordStep(d('jason.wong'))
    const before = (await sessionsOf(d('jason.wong'))).length
    const res = await post('/two-factor/verify-totp', { code: '123456' }, { cookie })
    expect(res.status).toBe(401)
    expect((await res.json()).message).toBe(WRONG_CODE)
    expect(sessionCookieOf(res)).toBeUndefined()
    expect(await sessionsOf(d('jason.wong'))).toHaveLength(before)
    const failed = await eventsOf(await idOf(d('jason.wong')), 'sign_in_code_failed')
    expect(failed.at(-1)!.after).toEqual({ method: 'totp' })
    expect(JSON.stringify(failed)).not.toContain('123456')
  })

  it('a code is accepted once: the same code again, even in a new sign-in, is refused (replay)', async () => {
    nextStep()
    const code = await codeFor(secret)
    const first = await passwordStep(d('jason.wong'))
    expect((await post('/two-factor/verify-totp', { code }, { cookie: first.cookie })).status).toBe(200)
    const second = await passwordStep(d('jason.wong'))
    const res = await post('/two-factor/verify-totp', { code }, { cookie: second.cookie })
    expect(res.status).toBe(401)
    expect((await res.json()).message).toBe(WRONG_CODE)
    const failed = await eventsOf(await idOf(d('jason.wong')), 'sign_in_code_failed')
    expect(failed.at(-1)!.after).toEqual({ method: 'totp', reason: 'code_reused' })
    // An older code (the previous step) is refused too, though it is still in the time window.
    expect((await post('/two-factor/verify-totp', { code: await codeFor(secret, -1) }, { cookie: second.cookie })).status).toBe(401)
  })

  it('two requests with the same code at once: only one signs in', async () => {
    nextStep()
    const code = await codeFor(secret)
    const a = await passwordStep(d('jason.wong'))
    const b = await passwordStep(d('jason.wong'))
    const results = await Promise.all([
      post('/two-factor/verify-totp', { code }, { cookie: a.cookie }),
      post('/two-factor/verify-totp', { code }, { cookie: b.cookie }),
    ])
    expect(results.map((r) => r.status).sort()).toEqual([200, 401])
  })

  it('after 5 wrong codes the challenge ends; even the right code then needs the password again', async () => {
    nextStep()
    const { cookie } = await passwordStep(d('jason.wong'))
    for (let i = 0; i < 5; i++) expect((await post('/two-factor/verify-totp', { code: '000000' }, { cookie })).status).toBe(401)
    // The 6th try ends the challenge, right code or not; after that it is gone.
    const sixth = await post('/two-factor/verify-totp', { code: await codeFor(secret) }, { cookie })
    expect(sixth.status).toBe(400)
    expect((await sixth.json()).message).toBe(TOO_MANY_WRONG_CODES)
    expect(sessionCookieOf(sixth)).toBeUndefined()
    nextStep()
    const seventh = await post('/two-factor/verify-totp', { code: await codeFor(secret) }, { cookie })
    expect(seventh.status).toBe(401)
    expect((await seventh.json()).message).toBe(SIGN_IN_EXPIRED)
    await owner`update auth_two_factors set failed_verification_count = 0, locked_until = null where user_id = ${await idOf(d('jason.wong'))}`
  })

  it('the code step expires after 10 minutes', async () => {
    nextStep()
    const { cookie } = await passwordStep(d('jason.wong'))
    vi.setSystemTime(Date.now() + 10 * 60_000 + 1000)
    const res = await post('/two-factor/verify-totp', { code: await codeFor(secret) }, { cookie })
    expect(res.status).toBe(401)
    expect((await res.json()).message).toBe(SIGN_IN_EXPIRED)
  })

  it('no challenge, or a made-up one, is refused: a code alone signs nobody in', async () => {
    nextStep()
    const code = await codeFor(secret)
    expect((await post('/two-factor/verify-totp', { code })).status).toBe(401)
    expect((await post('/two-factor/verify-totp', { code }, { cookie: 'abms.two_factor=2fa-made-up.signature' })).status).toBe(401)
  })

  it('a challenge is for one person: another person\'s code doesn\'t finish it', async () => {
    nextStep()
    const other = await enrol(d('kumar.selvam'))
    nextStep()
    const { cookie } = await passwordStep(d('jason.wong'))
    const res = await post('/two-factor/verify-totp', { code: await codeFor(other.secret) }, { cookie })
    expect(res.status).toBe(401)
  })

  it('someone deactivated after the password step can\'t finish, even with a right code (done when 7)', async () => {
    nextStep()
    const { cookie } = await passwordStep(d('jason.wong'))
    const id = await idOf(d('jason.wong'))
    await owner`update users set active = false, deactivated_at = now() where id = ${id}`
    try {
      const res = await post('/two-factor/verify-totp', { code: await codeFor(secret) }, { cookie })
      expect(res.status).toBe(401)
      expect((await res.json()).message).toBe(SIGN_IN_EXPIRED)
      expect(sessionCookieOf(res)).toBeUndefined()
    } finally {
      await owner`update users set active = true, deactivated_at = null where id = ${id}`
    }
  })

  it('no trusted device (decision 3): asking for one is ignored', async () => {
    nextStep()
    const { cookie } = await passwordStep(d('jason.wong'))
    const res = await post('/two-factor/verify-totp', { code: await codeFor(secret), trustDevice: true }, { cookie })
    expect(res.status).toBe(200)
    expect(res.headers.getSetCookie().some((c) => c.includes('trust_device') && !/max-age=0\b/i.test(c))).toBe(false)
  })

  it('the code step can\'t be used while signed in (it would bypass ABMS\'s own setup)', async () => {
    nextStep()
    const { cookie } = await passwordStep(d('jason.wong'))
    const res = await post('/two-factor/verify-totp', { code: await codeFor(secret) }, { cookie })
    const full = cookiesAfter(res, cookie)
    nextStep()
    const again = await post('/two-factor/verify-totp', { code: await codeFor(secret) }, { cookie: full })
    expect(again.status).toBe(400)
  })

  it('a backup code works once instead of a code, and is audited as such', async () => {
    const code = backupCodes[0]
    const first = await passwordStep(d('jason.wong'))
    const ok = await post('/two-factor/verify-backup-code', { code, trustDevice: true, disableSession: true }, { cookie: first.cookie })
    expect(ok.status).toBe(200)
    expect(sessionCookieOf(ok)).toBeDefined() // disableSession ignored: a session, as for a code
    const signIns = await eventsOf(await idOf(d('jason.wong')), 'sign_in')
    expect(signIns.at(-1)!.after).toEqual({ method: 'password+backup_code', remember_me: false })
    const second = await passwordStep(d('jason.wong'))
    const reused = await post('/two-factor/verify-backup-code', { code }, { cookie: second.cookie })
    expect(reused.status).toBe(401)
    expect((await reused.json()).message).toBe(WRONG_BACKUP_CODE)
  })

  it('wrong codes are limited per person across sign-ins (11th in 15 minutes refused)', async () => {
    const statuses: number[] = []
    for (let challenge = 0; challenge < 3 && statuses.length < 11; challenge++) {
      const { cookie } = await passwordStep(d('jason.wong'))
      for (let i = 0; i < 5 && statuses.length < 11; i++) {
        statuses.push((await post('/two-factor/verify-totp', { code: '999999' }, { cookie })).status)
      }
    }
    expect(statuses.at(-1)).toBe(429)
    const { cookie } = await passwordStep(d('jason.wong'))
    nextStep()
    const res = await post('/two-factor/verify-totp', { code: await codeFor(secret) }, { cookie })
    expect(res.status).toBe(429)
    expect((await res.json()).message).toBe(TOO_MANY_ATTEMPTS)
    await owner`update auth_two_factors set failed_verification_count = 0, locked_until = null where user_id = ${await idOf(d('jason.wong'))}`
  })
})

describe('accepting an invite signs the person straight in (done when 4; review finding 1)', () => {
  const dept = () => owner`select id from departments where name = 'Finance'`.then((r) => r[0].id as string)
  async function invite(email: string) {
    mail.sent.length = 0
    const siti = await idOf(d('siti.aminah'))
    await inviteUser(database, siti, { name: 'New Person', email, departmentId: await dept(), managerId: null, roles: [] }, { mailer: mail.mailer, baseURL: BASE })
    return /token=([A-Za-z0-9_-]+)/.exec(mail.sent[0].text)![1]
  }
  const headers = (ip: string) => new Headers({ origin: BASE, 'x-real-ip': ip })

  it('signs the person in: the session cookie comes back, with no code step (two-step is optional)', async () => {
    const token = await invite(d('new.invitee'))
    const result = await acceptInviteAndSignIn(database, auth, { token, password: PASSWORD }, { secret: SECRET, ip: '10.7.0.1' }, headers('10.7.0.1'))
    expect(result).toMatchObject({ email: d('new.invitee'), signedIn: true })
    const cookie = result.cookies.map((c) => c.split(';')[0]).join('; ')
    expect(cookie).toMatch(/abms\.session_token=/)
    const found = await signedIn(cookie)
    expect(found?.user.email).toBe(d('new.invitee'))
    expect(found!.user.twoFactorEnabled).toBe(false)
    const signIns = await eventsOf(found!.user.id, 'sign_in')
    expect(signIns.at(-1)!.after).toEqual({ method: 'password', remember_me: false })
    // They can turn two-step on from there.
    const secret = secretFrom((await startSetup(database, found!.user, { password: PASSWORD }, deps())).manualKey)
    await finishSetup(database, found!.user, found!.sessionId, { code: await codeFor(secret) }, deps())
    expect((await loadCurrentUser(database, found!.user.id))!.twoFactorEnabled).toBe(true)
  })

  it('a refused sign-in (rate limit) still makes the account, with signedIn false and no cookie', async () => {
    const token = await invite(d('limited.invitee'))
    // Use up the per-email sign-in limit first.
    for (let i = 0; i < 10; i++) await post('/sign-in/email', { email: d('limited.invitee'), password: 'wrong password here' })
    const result = await acceptInviteAndSignIn(database, auth, { token, password: PASSWORD }, { secret: SECRET, ip: '10.7.0.2' }, headers('10.7.0.2'))
    expect(result).toEqual({ email: d('limited.invitee'), signedIn: false, cookies: [] })
    const [{ n }] = await owner`select count(*)::int as n from auth_accounts a join users u on u.id = a.user_id where u.email = ${d('limited.invitee')}`
    expect(n).toBe(1)
    expect(await sessionsOf(d('limited.invitee'))).toHaveLength(0)
  })

  it('a link that doesn\'t work signs nobody in', async () => {
    const err = await refusal(acceptInviteAndSignIn(database, auth, { token: 'x'.repeat(43), password: PASSWORD }, { secret: SECRET, ip: '10.7.0.3' }, headers('10.7.0.3')))
    expect(err).toBeInstanceOf(UserError)
  })
})

describe('the plugin\'s other endpoints (done when 8)', () => {
  it('answer 404 even when signed in; only the two code-step endpoints are served', async () => {
    const { cookie } = await signInWithoutCode(d('aisyah.rahman'))
    for (const path of [
      '/two-factor/enable', '/two-factor/disable', '/two-factor/get-totp-uri', '/two-factor/generate-backup-codes',
      '/two-factor/send-otp', '/two-factor/verify-otp', '/two-factor/view-backup-codes', '/totp/generate',
    ]) {
      const res = await post(path, { password: PASSWORD, method: 'totp', code: '000000' }, { cookie })
      expect(res.status, path).toBe(404)
    }
    expect((await owner`select count(*)::int as n from auth_two_factors where user_id = ${await idOf(d('aisyah.rahman'))}`)[0].n).toBe(0)
    expect(ALLOWED_AUTH_ENDPOINTS.filter(([, p]) => p.startsWith('/two-factor/')).map(([, p]) => p).sort()).toEqual([
      '/two-factor/verify-backup-code',
      '/two-factor/verify-totp',
    ])
  })

  it('Better Auth itself refuses enable and disable too, if the handler is ever bypassed', async () => {
    const { cookie } = await signInWithoutCode(d('aisyah.rahman'))
    const res = await auth.handler(
      new Request(`${BASE}/api/auth/two-factor/enable`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: BASE, cookie },
        body: JSON.stringify({ password: PASSWORD }),
      }),
    )
    expect(res.status).toBe(404)
  })
})

describe('moving to a new phone (decision 4)', () => {
  it('needs the password and a current code; the old app works until the new one is checked', async () => {
    const { secret: oldSecret, cookie: setupCookie } = await enrol(d('priya.nair'))
    const id = await idOf(d('priya.nair'))
    const me = (await loadCurrentUser(database, id))!
    nextStep()
    // Wrong password: refused, audited, and the code it came with can't be used again.
    const wasted = await codeFor(oldSecret)
    expect(await refusal(startChange(database, me, { password: 'not my password', code: wasted }, deps()))).toBeInstanceOf(UserError)
    expect((await eventsOf(id, 'two_factor_change_failed')).length).toBe(1)
    expect(await refusal(startChange(database, me, { password: PASSWORD, code: wasted }, deps()))).toBeInstanceOf(UserError)

    nextStep()
    const shown = await startChange(database, me, { password: PASSWORD, code: await codeFor(oldSecret) }, deps())
    const newSecret = secretFrom(shown.manualKey)
    // Still the old app at sign-in, meanwhile.
    nextStep()
    const meanwhile = await passwordStep(d('priya.nair'))
    expect((await post('/two-factor/verify-totp', { code: await codeFor(oldSecret) }, { cookie: meanwhile.cookie })).status).toBe(200)

    // The session the setup was done in, still signed in.
    const session = (await signedIn(setupCookie))!.sessionId
    nextStep()
    const { firstSetup, backupCodes } = await finishSetup(database, me, session, { code: await codeFor(newSecret) }, deps())
    expect(firstSetup).toBe(false)
    expect(backupCodes).toHaveLength(10)
    const [changed] = await eventsOf(id, 'two_factor_changed')
    expect(changed.after).toMatchObject({ two_factor: 'on', method: 'totp' })

    nextStep()
    const after = await passwordStep(d('priya.nair'))
    expect((await post('/two-factor/verify-totp', { code: await codeFor(oldSecret) }, { cookie: after.cookie })).status).toBe(401)
    expect((await post('/two-factor/verify-totp', { code: await codeFor(newSecret) }, { cookie: after.cookie })).status).toBe(200)
  })
})

describe('turning two-step sign-in off (decision 1, changed)', () => {
  it('needs the password and a current code; a wrong one is refused, audited, and changes nothing', async () => {
    const { secret } = await enrol(d('aisyah.rahman'))
    const id = await idOf(d('aisyah.rahman'))
    nextStep()
    const { cookie } = await passwordStep(d('aisyah.rahman'))
    const signIn = await post('/two-factor/verify-totp', { code: await codeFor(secret) }, { cookie })
    const here = (await signedIn(cookiesAfter(signIn, cookie)))!
    nextStep()
    const wasted = await codeFor(secret)
    const err = (await refusal(turnOffTwoFactor(database, here.user, here.sessionId, { password: 'not my password', code: wasted }, deps()))) as UserError
    expect(err).toBeInstanceOf(UserError)
    expect((await eventsOf(id, 'two_factor_off_failed')).length).toBe(1)
    // That code is used up, so the right password with it is refused too.
    expect(await refusal(turnOffTwoFactor(database, here.user, here.sessionId, { password: PASSWORD, code: wasted }, deps()))).toBeInstanceOf(UserError)
    expect(await refusal(turnOffTwoFactor(database, here.user, here.sessionId, { password: PASSWORD, code: '000000' }, deps()))).toBeInstanceOf(UserError)
    expect((await loadCurrentUser(database, id))!.twoFactorEnabled).toBe(true)
  })

  it('turns it off: authenticator and backup codes cleared, other sessions ended, this one kept, audited', async () => {
    const { secret } = await enrol(d('meiling.ong'))
    const id = await idOf(d('meiling.ong'))
    nextStep()
    const other = await passwordStep(d('meiling.ong'))
    const otherIn = await post('/two-factor/verify-totp', { code: await codeFor(secret) }, { cookie: other.cookie })
    const otherCookie = cookiesAfter(otherIn, other.cookie)
    nextStep()
    const mine = await passwordStep(d('meiling.ong'))
    const mineIn = await post('/two-factor/verify-totp', { code: await codeFor(secret) }, { cookie: mine.cookie })
    const here = (await signedIn(cookiesAfter(mineIn, mine.cookie)))!
    nextStep()
    await turnOffTwoFactor(database, here.user, here.sessionId, { password: PASSWORD, code: ` ${await codeFor(secret)} ` }, deps())
    expect((await loadCurrentUser(database, id))!.twoFactorEnabled).toBe(false)
    const [row] = await owner`select secret, backup_codes, verified, pending_secret from auth_two_factors where user_id = ${id}`
    expect(row).toEqual({ secret: null, backup_codes: null, verified: false, pending_secret: null })
    expect(await signedIn(otherCookie)).toBeNull()
    expect((await sessionsOf(d('meiling.ong'))).map((s) => s.id)).toEqual([here.sessionId])
    const [event] = await eventsOf(id, 'two_factor_disabled')
    expect(event.actor_id).toBe(id)
    // The setup session from enrol() and the other sign-in.
    expect(event.after).toEqual({ two_factor: 'off', by: 'self', other_sessions_ended: 2 })
    // Next sign-in: the password alone, no code step.
    const again = await passwordStep(d('meiling.ong'))
    expect(await again.res.json()).not.toHaveProperty('twoFactorRedirect')
    expect(await signedIn(again.cookie)).not.toBeNull()
    // And it can be turned on again.
    const secret2 = secretFrom((await startSetup(database, here.user, { password: PASSWORD }, deps())).manualKey)
    nextStep()
    await finishSetup(database, (await loadCurrentUser(database, id))!, here.sessionId, { code: await codeFor(secret2) }, deps())
    expect((await loadCurrentUser(database, id))!.twoFactorEnabled).toBe(true)
  })
})

describe('admin reset (decision 2; done when 6)', () => {
  let siti: CurrentUser
  beforeAll(async () => {
    startClock()
    await enrol(d('siti.aminah'))
    stopClock()
    siti = (await loadCurrentUser(database, await idOf(d('siti.aminah'))))!
  })

  it('user detail shows two-step on/off to admin and compliance', async () => {
    await enrol(d('daniel.tan'))
    const daniel = await idOf(d('daniel.tan'))
    expect((await getUserDetail(database, siti, daniel)).twoFactorEnabled).toBe(true)
    expect((await getUserDetail(database, await idOf(d('priya.nair')), await idOf(d('nurul.huda')))).twoFactorEnabled).toBe(false)
  })

  it('turns it off, clears the secret and backup codes, ends their sessions, and is audited', async () => {
    const daniel = await idOf(d('daniel.tan'))
    expect((await sessionsOf(d('daniel.tan'))).length).toBeGreaterThan(0)
    await resetTwoFactor(database, siti, { userId: daniel })
    const [row] = await owner`select secret, backup_codes, verified from auth_two_factors where user_id = ${daniel}`
    expect(row).toEqual({ secret: null, backup_codes: null, verified: false })
    expect((await loadCurrentUser(database, daniel))!.twoFactorEnabled).toBe(false)
    expect(await sessionsOf(d('daniel.tan'))).toHaveLength(0)
    const [event] = await eventsOf(daniel, 'two_factor_reset')
    expect(event.actor_id).toBe(siti.id)
    expect(event.after).toMatchObject({ two_factor: 'off', by: 'admin' })
    // The next sign-in is password only, with no code step; they can turn it on again.
    const { user } = await signInWithoutCode(d('daniel.tan'))
    expect(user.twoFactorEnabled).toBe(false)
    // Already off: nothing to reset.
    expect(await refusal(resetTwoFactor(database, siti, { userId: daniel }))).toBeInstanceOf(UserError)
  })

  it('an admin can\'t reset their own; nobody but an admin can reset anyone\'s (404)', async () => {
    expect(await refusal(resetTwoFactor(database, siti, { userId: siti.id }))).toBeInstanceOf(UserError)
    const priya = await idOf(d('priya.nair')) // compliance officer
    expect(await refusal(resetTwoFactor(database, priya, { userId: siti.id }))).toBeInstanceOf(NotFoundError)
    expect(await refusal(resetTwoFactor(database, await idOf(d('aisyah.rahman')), { userId: siti.id }))).toBeInstanceOf(NotFoundError)
    expect(await refusal(resetTwoFactor(database, siti, { userId: '00000000-0000-4000-8000-000000000000' }))).toBeInstanceOf(NotFoundError)
    expect(await refusal(resetTwoFactor(database, null, { userId: siti.id }))).toBeInstanceOf(UnauthenticatedError)
    expect((await loadCurrentUser(database, siti.id))!.twoFactorEnabled).toBe(true)
  })
})

describe('database guards (done when 9)', () => {
  const INSUFFICIENT_PRIVILEGE = '42501'
  async function attempt(run: (tx: postgres.TransactionSql) => Promise<unknown>) {
    try {
      await appClient.begin(async (tx) => {
        await run(tx)
        throw new Error('__rollback__')
      })
    } catch (err) {
      const e = err as { message: string; constraint_name?: string; code?: string }
      return e.message === '__rollback__' ? 'OK' : (e.constraint_name ?? e.code ?? e.message)
    }
  }

  it('two-step can\'t be switched on without a checked authenticator, even by raw SQL', async () => {
    const nurul = await idOf(d('nurul.huda'))
    expect(await attempt((tx) => tx`update users set two_factor_enabled = true where id = ${nurul}`)).toBe('users_two_factor_needs_authenticator')
  })

  it('an authenticator in use can\'t be cleared while two-step is on; codes only move forward', async () => {
    const siti = await idOf(d('siti.aminah'))
    expect(await attempt((tx) => tx`update auth_two_factors set verified = false, secret = null, backup_codes = null where user_id = ${siti}`)).toBe('auth_two_factors_in_use')
    expect(await attempt((tx) => tx`update auth_two_factors set last_used_step = last_used_step - 1 where user_id = ${siti}`)).toBe('auth_two_factors_step_forward')
    expect(await attempt((tx) => tx`update auth_two_factors set last_used_step = null where user_id = ${siti}`)).toBe('auth_two_factors_step_forward')
  })

  it('a secret can\'t be moved to another person, and nothing is deleted', async () => {
    const siti = await idOf(d('siti.aminah'))
    const nurul = await idOf(d('nurul.huda'))
    expect(await attempt((tx) => tx`update auth_two_factors set user_id = ${nurul} where user_id = ${siti}`)).toBe(INSUFFICIENT_PRIVILEGE)
    expect(await attempt((tx) => tx`delete from auth_two_factors where user_id = ${siti}`)).toBe(INSUFFICIENT_PRIVILEGE)
  })
})
