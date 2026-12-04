// Ticket 03: sign-in, sessions, sign-out, password reset, rate limits and audit events.
// Better Auth runs for real, against a test database, connected as a member of `abms_app`,
// so every test also proves the app's database grants are enough (and no more is needed).
import { sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { runMigrations } from '../scripts/db-migrate'
import { seed } from '../scripts/db-seed'
import {
  createAuth,
  handleAuthRequest,
  RESET_REQUEST_MIN_MS,
  SIGN_IN_FAILED,
  TOO_MANY_ATTEMPTS,
  type Auth,
} from '../src/server/auth'
import type { Db } from '../src/server/db/client'
import * as schema from '../src/server/db/schema'
import { memoryMailer } from '../src/server/mail'
import { originAllowed } from '../src/server/origin'
import { viewerFromHeaders } from '../src/server/session'
import { createAppLogin, createTestDatabase } from './helpers/test-db'

const BASE = 'http://localhost:3000'
const PASSWORD = 'sample password for tests'
const SECRET = 'test-secret-that-is-at-least-32-characters-long'

const DANIEL = 'daniel.tan@company.com.my'
const JASON = 'jason.wong@company.com.my'
const AISYAH = 'aisyah.rahman@company.com.my'
const KUMAR = 'kumar.selvam@company.com.my'
const NURUL = 'nurul.huda@company.com.my'
const PRIYA = 'priya.nair@company.com.my'
const FARID = 'farid.hassan@company.com.my' // deactivated in the seed

let testDb: Awaited<ReturnType<typeof createTestDatabase>>
let appLogin: Awaited<ReturnType<typeof createAppLogin>>
let owner: ReturnType<typeof postgres>
let appClient: ReturnType<typeof postgres>
let database: Db
let auth: Auth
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
})

afterAll(async () => {
  await appClient?.end()
  await owner?.end()
  await testDb?.drop()
  await appLogin?.drop()
})

beforeEach(async () => {
  // Each test starts with fresh counters; the owner may clear them, the app may not.
  await owner`delete from rate_limits`
  mail.sent.length = 0
})

let ipCounter = 0
function post(path: string, body: unknown, opts: { cookie?: string; origin?: string | null; ip?: string } = {}) {
  const headers = new Headers({ 'content-type': 'application/json', 'x-real-ip': opts.ip ?? `10.0.0.${++ipCounter % 250}` })
  if (opts.origin !== null) headers.set('origin', opts.origin ?? BASE)
  if (opts.cookie) headers.set('cookie', opts.cookie)
  return handleAuthRequest(auth, new Request(`${BASE}/api/auth${path}`, { method: 'POST', headers, body: JSON.stringify(body) }))
}

function signIn(email: string, password = PASSWORD, rememberMe?: boolean, ip?: string) {
  return post('/sign-in/email', rememberMe === undefined ? { email, password } : { email, password, rememberMe }, { ip })
}

function sessionCookie(res: Response) {
  return res.headers.getSetCookie().find((c) => c.startsWith('abms.session_token='))
}

/** The cookie header a browser would send back: every cookie the response set. */
function cookieHeader(res: Response) {
  return res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ')
}

const userId = (email: string) => owner`select id from users where email = ${email}`.then((r) => r[0].id as string)
const events = (id: string, action: string) =>
  owner`select actor_id, before, after from audit_events where entity_type = 'user' and entity_id = ${id} and action = ${action} order by at`
const sessionsOf = async (email: string) =>
  owner`select id, expires_at, ip_address, user_agent from auth_sessions where user_id = ${await userId(email)}`

async function viewer(cookie: string | undefined) {
  return viewerFromHeaders(database, auth, new Headers(cookie ? { cookie } : {}))
}

describe('sign in', () => {
  it('signs in with the right password: HttpOnly, SameSite=Lax cookie, 14-day session, audited', async () => {
    const res = await signIn(DANIEL, PASSWORD, true)
    expect(res.status).toBe(200)
    const cookie = sessionCookie(res)!
    expect(cookie).toMatch(/HttpOnly/i)
    expect(cookie).toMatch(/SameSite=Lax/i)
    expect(cookie).toMatch(/Max-Age=1209600/)
    const me = await viewer(cookieHeader(res))
    expect(me?.email).toBe(DANIEL)
    expect([...me!.roles].sort()).toEqual(['line_manager', 'staff'])
    const [session] = await sessionsOf(DANIEL)
    const days = (new Date(session.expires_at).getTime() - Date.now()) / 86_400_000
    expect(days).toBeGreaterThan(13.9)
    expect(days).toBeLessThanOrEqual(14)
    const [event] = await events(me!.id, 'sign_in')
    expect(event.actor_id).toBe(me!.id)
    // Ticket 05: Daniel has no authenticator yet, so this session may only set one up.
    expect(event.after).toEqual({ method: 'password', remember_me: true, two_factor: 'setup_required' })
  })

  it('keeps the session token out of response bodies: it lives only in the HttpOnly cookie', async () => {
    const res = await signIn(JASON)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.user.email).toBe(JASON)
    expect(JSON.stringify(body)).not.toMatch(/"token"/)
    const cookie = cookieHeader(res)
    const session = await handleAuthRequest(
      auth,
      new Request(`${BASE}/api/auth/get-session`, { headers: { cookie, origin: BASE } }),
    )
    const sessionBody = await session.json()
    expect(sessionBody.user.email).toBe(JASON)
    expect(JSON.stringify(sessionBody)).not.toMatch(/"token"/)
  })

  it('stores no IP address or user agent on the session', async () => {
    await post('/sign-in/email', { email: PRIYA, password: PASSWORD }, { ip: '203.0.113.7' })
    for (const s of await sessionsOf(PRIYA)) {
      expect(s.ip_address || null).toBeNull()
      expect(s.user_agent || null).toBeNull()
    }
  })

  it('without "keep me signed in": a browser-session cookie and at most 8 hours', async () => {
    const res = await signIn(AISYAH, PASSWORD, false)
    expect(res.status).toBe(200)
    expect(sessionCookie(res)).not.toMatch(/Max-Age/i)
    expect(sessionCookie(res)).not.toMatch(/Expires/i)
    const [session] = await sessionsOf(AISYAH)
    const hours = (new Date(session.expires_at).getTime() - Date.now()) / 3_600_000
    expect(hours).toBeGreaterThan(7.9)
    expect(hours).toBeLessThanOrEqual(8)
  })

  it('without "keep me signed in": a refresh can never take the session past 8 hours (review finding 1)', async () => {
    const res = await signIn(AISYAH, PASSWORD, false)
    // Only the session cookie, as a copied cookie or a client that drops the "don't remember" one would send.
    const onlyToken = res.headers.getSetCookie().find((c) => c.startsWith('abms.session_token='))!.split(';')[0]
    const refreshed = await handleAuthRequest(auth, new Request(`${BASE}/api/auth/get-session`, { headers: { cookie: onlyToken, origin: BASE } }))
    expect(refreshed.status).toBe(200)
    for (const s of await sessionsOf(AISYAH)) {
      expect((new Date(s.expires_at).getTime() - Date.now()) / 3_600_000).toBeLessThanOrEqual(8)
    }
    // Not even the app's database role can lift the cap or push the expiry past it.
    const id = await userId(AISYAH)
    await database.execute(sql`update auth_sessions set expires_at = now() + interval '30 days' where user_id = ${id}`)
    for (const s of await sessionsOf(AISYAH)) {
      expect((new Date(s.expires_at).getTime() - Date.now()) / 3_600_000).toBeLessThanOrEqual(8)
    }
    await expect(database.execute(sql`update auth_sessions set expires_cap = null where user_id = ${id}`)).rejects.toThrow()
  })

  it('treats the email case-insensitively', async () => {
    const res = await signIn('  Kumar.Selvam@Company.com.my ')
    expect(res.status).toBe(200)
  })

  it('gives the same answer for a wrong password, an unknown email and a deactivated account', async () => {
    const answers = []
    for (const res of [
      await signIn(JASON, 'not the password at all'),
      await signIn('nobody.here@company.com.my'),
      await signIn(FARID), // right password, deactivated
    ]) {
      answers.push({ status: res.status, body: await res.json(), cookie: sessionCookie(res) })
    }
    for (const a of answers) {
      expect(a.status).toBe(401)
      expect(a.body.message).toBe(SIGN_IN_FAILED)
      expect(a.cookie).toBeUndefined()
    }
    expect(answers[1].body).toEqual(answers[0].body)
    expect(answers[2].body).toEqual(answers[0].body)
    expect(await sessionsOf(FARID)).toHaveLength(0)
  })

  it('records failed sign-ins for known accounts, with no password in the event', async () => {
    await signIn(JASON, 'wrong-password-123')
    const [event] = await events(await userId(JASON), 'sign_in_failed')
    expect(event.actor_id).toBeNull()
    expect(JSON.stringify(event)).not.toContain('wrong-password-123')
  })

  it('refuses sign-up: accounts come from setup and admin invites only', async () => {
    const res = await post('/sign-up/email', { email: 'new.person@company.com.my', password: PASSWORD, name: 'New Person' })
    expect(res.status).toBeGreaterThanOrEqual(400)
    expect(await owner`select 1 from users where email = 'new.person@company.com.my'`).toHaveLength(0)
  })
})

describe('session', () => {
  it('is refused on the next request once the person is deactivated', async () => {
    const res = await signIn(NURUL)
    const cookie = cookieHeader(res)
    expect(await viewer(cookie)).not.toBeNull()
    const id = await userId(NURUL)
    await owner`update users set active = false, deactivated_at = now() where id = ${id}`
    try {
      expect(await viewer(cookie)).toBeNull()
    } finally {
      await owner`update users set active = true, deactivated_at = null where id = ${id}`
    }
  })

  it('reflects a revoked role on the next request', async () => {
    const res = await signIn(PRIYA)
    const cookie = cookieHeader(res)
    expect((await viewer(cookie))?.roles.has('compliance_officer')).toBe(true)
    const id = await userId(PRIYA)
    await owner`update user_roles set revoked_at = now() where user_id = ${id} and role = 'compliance_officer'`
    expect((await viewer(cookie))?.roles.has('compliance_officer')).toBe(false)
  })

  it('is null with no cookie, a made-up token, or an expired session', async () => {
    expect(await viewer(undefined)).toBeNull()
    expect(await viewer('abms.session_token=made-up.token')).toBeNull()
    const res = await signIn(KUMAR)
    const cookie = cookieHeader(res)
    await owner`update auth_sessions set expires_at = now() - interval '1 second' where user_id = ${await userId(KUMAR)}`
    expect(await viewer(cookie)).toBeNull()
  })
})

describe('sign out', () => {
  it('removes the session, so the old cookie no longer works, and records it', async () => {
    const res = await signIn(DANIEL)
    const cookie = cookieHeader(res)
    const before = (await sessionsOf(DANIEL)).length
    const out = await post('/sign-out', {}, { cookie })
    expect(out.status).toBe(200)
    expect((await sessionsOf(DANIEL)).length).toBe(before - 1)
    expect(await viewer(cookie)).toBeNull()
    const signOuts = await events(await userId(DANIEL), 'sign_out')
    expect(signOuts.length).toBeGreaterThan(0)
  })
})

describe('password reset', () => {
  const tokenFrom = (text: string) => new URL(/https?:\/\/\S+/.exec(text)![0]).searchParams.get('token')!

  it('answers the same for a known, an unknown and a deactivated email; only the active account gets a link', async () => {
    const bodies = []
    for (const email of [JASON, 'nobody.here@company.com.my', FARID]) {
      const res = await post('/request-password-reset', { email })
      bodies.push({ status: res.status, body: await res.json() })
    }
    expect(bodies[1]).toEqual(bodies[0])
    expect(bodies[2]).toEqual(bodies[0])
    expect(bodies[0].status).toBe(200)
    expect(mail.sent.map((m) => m.to)).toEqual([JASON])
    expect(mail.sent[0].text).toContain(`${BASE}/reset-password?token=`)
    expect(await events(await userId(FARID), 'password_reset_requested')).toHaveLength(0)
  })

  it('takes at least the same minimum time whether or not the account exists', async () => {
    for (const email of [JASON, 'nobody.here@company.com.my']) {
      const started = Date.now()
      await post('/request-password-reset', { email })
      expect(Date.now() - started).toBeGreaterThanOrEqual(RESET_REQUEST_MIN_MS - 5)
    }
  })

  it('stores the token hashed, never as sent', async () => {
    await post('/request-password-reset', { email: AISYAH })
    const token = tokenFrom(mail.sent[0].text)
    const rows = await owner`select identifier, value from auth_verifications`
    expect(rows.length).toBeGreaterThan(0)
    for (const r of rows) expect(`${r.identifier} ${r.value}`).not.toContain(token)
  })

  it('sets a new password once, signs out every session, and is audited', async () => {
    const other = cookieHeader(await signIn(KUMAR))
    expect(await viewer(other)).not.toBeNull()
    await post('/request-password-reset', { email: KUMAR })
    const token = tokenFrom(mail.sent[0].text)

    const tooShort = await post('/reset-password', { token, newPassword: 'short pass' })
    expect(tooShort.status).toBe(400)

    const newPassword = 'a brand new passphrase'
    expect((await post('/reset-password', { token, newPassword })).status).toBe(200)
    expect(await viewer(other)).toBeNull()
    expect((await signIn(KUMAR, PASSWORD)).status).toBe(401)
    expect((await signIn(KUMAR, newPassword)).status).toBe(200)

    const again = await post('/reset-password', { token, newPassword: 'yet another passphrase' })
    expect(again.status).toBe(400)

    const id = await userId(KUMAR)
    expect(await events(id, 'password_reset_requested')).toHaveLength(1)
    const [done] = await events(id, 'password_reset')
    expect(done.actor_id).toBe(id)
    const trail = JSON.stringify(await owner`select before, after from audit_events`)
    expect(trail).not.toContain(token)
    expect(trail).not.toContain(newPassword)

    await post('/request-password-reset', { email: KUMAR })
    const next = tokenFrom(mail.sent.at(-1)!.text)
    expect((await post('/reset-password', { token: next, newPassword: PASSWORD })).status).toBe(200)
  })

  it('refuses an expired link', async () => {
    await post('/request-password-reset', { email: NURUL })
    const token = tokenFrom(mail.sent[0].text)
    await owner`update auth_verifications set expires_at = now() - interval '1 second'`
    expect((await post('/reset-password', { token, newPassword: 'a brand new passphrase' })).status).toBe(400)
  })

  it('makes the link last 30 minutes', async () => {
    await post('/request-password-reset', { email: PRIYA })
    const [row] = await owner`select expires_at from auth_verifications order by created_at desc limit 1`
    const minutes = (new Date(row.expires_at).getTime() - Date.now()) / 60_000
    expect(minutes).toBeGreaterThan(29)
    expect(minutes).toBeLessThanOrEqual(30)
  })

  it('refuses a link sent before the account was deactivated', async () => {
    await post('/request-password-reset', { email: NURUL })
    const token = tokenFrom(mail.sent[0].text)
    const id = await userId(NURUL)
    await owner`update users set active = false, deactivated_at = now() where id = ${id}`
    try {
      expect((await post('/reset-password', { token, newPassword: 'a brand new passphrase' })).status).toBe(400)
      expect((await signIn(NURUL, 'a brand new passphrase')).status).toBe(401)
    } finally {
      await owner`update users set active = true, deactivated_at = null where id = ${id}`
    }
  })
})

describe('rate limits', () => {
  it('refuse the 11th sign-in for one email in 15 minutes, the same for an unknown email', async () => {
    for (const email of [JASON, 'nobody.here@company.com.my']) {
      for (let i = 0; i < 10; i++) expect((await signIn(email, 'wrong-password-123')).status).toBe(401)
      const res = await signIn(email, PASSWORD)
      expect(res.status).toBe(429)
      expect((await res.json()).message).toBe(TOO_MANY_ATTEMPTS)
    }
  })

  it('refuse many sign-ins from one IP across different emails', async () => {
    const ip = '198.51.100.9'
    const statuses = []
    for (let i = 0; i < 51; i++) statuses.push((await signIn(`person${i}@company.com.my`, 'x'.repeat(12), undefined, ip)).status)
    expect(statuses.slice(0, 50).every((s) => s === 401)).toBe(true)
    expect(statuses[50]).toBe(429)
  })

  it('refuse the 4th reset request for one email in an hour', async () => {
    for (let i = 0; i < 3; i++) expect((await post('/request-password-reset', { email: PRIYA })).status).toBe(200)
    expect((await post('/request-password-reset', { email: PRIYA })).status).toBe(429)
  })

  it('keep counters in rate_limits under hashed keys, never the email or IP', async () => {
    await post('/sign-in/email', { email: JASON, password: 'x'.repeat(12) }, { ip: '192.0.2.44' })
    const rows = await owner`select key from rate_limits`
    expect(rows.length).toBeGreaterThan(0)
    for (const { key } of rows) {
      expect(key).not.toContain('jason')
      expect(key).not.toContain('192.0.2.44')
    }
  })
})

describe('endpoints ABMS does not use (review N2)', () => {
  it('answer 404 even when signed in, and change nothing', async () => {
    const res = await signIn(NURUL, PASSWORD, true)
    const cookie = cookieHeader(res)
    const before = await owner`select name from users where email = ${NURUL}`
    for (const [path, body] of [
      ['/update-user', { name: 'Hacked Name' }],
      ['/change-password', { currentPassword: PASSWORD, newPassword: 'another long passphrase', revokeOtherSessions: true }],
      ['/revoke-sessions', {}],
      ['/revoke-other-sessions', {}],
      ['/revoke-session', { token: 'x' }],
      ['/update-session', {}],
      ['/change-email', { newEmail: 'other@company.com.my' }],
      ['/delete-user', {}],
      ['/sign-up/email', { email: 'new.person@company.com.my', password: PASSWORD, name: 'New' }],
      ['/sign-in/social', { provider: 'microsoft' }],
      ['/verify-password', { password: PASSWORD }],
    ] as const) {
      expect((await post(path, body, { cookie })).status, path).toBe(404)
    }
    for (const path of ['/list-sessions', '/list-accounts', '/account-info', `/reset-password/abc?callbackURL=/`, '/ok']) {
      const get = await handleAuthRequest(auth, new Request(`${BASE}/api/auth${path}`, { headers: { cookie, origin: BASE } }))
      expect(get.status, path).toBe(404)
    }
    expect(await owner`select name from users where email = ${NURUL}`).toEqual(before)
    expect((await signIn(NURUL, PASSWORD)).status).toBe(200)
  })

  it('Better Auth itself refuses them too, if the handler is ever bypassed', async () => {
    const res = await auth.handler(new Request(`${BASE}/api/auth/update-user`, {
      method: 'POST', headers: { 'content-type': 'application/json', origin: BASE }, body: JSON.stringify({ name: 'x' }),
    }))
    expect(res.status).toBe(404)
  })

  it('a sign-in that does not ask to be remembered gets the 8-hour cap (review N3)', async () => {
    await signIn(PRIYA) // rememberMe left out
    for (const s of await sessionsOf(PRIYA)) {
      expect((new Date(s.expires_at).getTime() - Date.now()) / 3_600_000).toBeLessThanOrEqual(8)
    }
  })
})

describe('origin check', () => {
  it('Better Auth refuses a sign-in from another site', async () => {
    const res = await post('/sign-in/email', { email: DANIEL, password: PASSWORD }, { origin: 'https://evil.example' })
    expect(res.status).toBe(403)
    expect(sessionCookie(res)).toBeUndefined()
  })

  it('the app-wide check refuses a missing or foreign Origin on anything but GET', () => {
    const req = (method: string, origin?: string) =>
      new Request(`${BASE}/_serverFn/x`, { method, headers: origin ? { origin } : {} })
    expect(originAllowed(req('POST', BASE), [BASE])).toBe(true)
    expect(originAllowed(req('POST'), [BASE])).toBe(false)
    expect(originAllowed(req('POST', 'null'), [BASE])).toBe(false)
    expect(originAllowed(req('POST', 'https://evil.example'), [BASE])).toBe(false)
    expect(originAllowed(req('POST', 'http://localhost:3000.evil.example'), [BASE])).toBe(false)
    expect(originAllowed(req('DELETE', 'https://evil.example'), [BASE])).toBe(false)
    expect(originAllowed(req('GET'), [BASE])).toBe(true)
    // A preview deployment answering on its own address.
    const preview = new Request('https://abms-git-x.vercel.app/_serverFn/x', { method: 'POST', headers: { origin: 'https://abms-git-x.vercel.app' } })
    expect(originAllowed(preview, [BASE])).toBe(true)
  })
})
