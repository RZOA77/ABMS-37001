// Ticket 05, decision 5: "Try as…" sign-in on the preview site only. Better Auth runs for real
// against a test database, connected as a member of `abms_app`. It must fail closed: off in
// production, off on an unmarked database, off for anyone who isn't a sample person.
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { runMigrations } from '../scripts/db-migrate'
import { seed } from '../scripts/db-seed'
import { createAuth, handleAuthRequest, TOO_MANY_ATTEMPTS, type Auth } from '../src/server/auth'
import type { Db } from '../src/server/db/client'
import * as schema from '../src/server/db/schema'
import { memoryMailer } from '../src/server/mail'
import { type DeployEnv, listPreviewPeople, previewDeployment } from '../src/server/preview-sign-in'
import { signedInFromHeaders } from '../src/server/session'
import { adminUrl, createAppLogin, createTestDatabase } from './helpers/test-db'

const BASE = 'http://localhost:3000'
const SECRET = 'test-secret-that-is-at-least-32-characters-long'
const d = (local: string) => `${local}@company.com.my`
const PREVIEW: DeployEnv = { VERCEL_ENV: 'preview', NODE_ENV: 'production' }
const PRODUCTION: DeployEnv = { VERCEL_ENV: 'production', NODE_ENV: 'production' }

let testDb: Awaited<ReturnType<typeof createTestDatabase>>
let appLogin: Awaited<ReturnType<typeof createAppLogin>>
let owner: ReturnType<typeof postgres>
let server: ReturnType<typeof postgres>
let appClient: ReturnType<typeof postgres>
let database: Db
let dbName: string
let env: DeployEnv
let auth: Auth

beforeAll(async () => {
  testDb = await createTestDatabase()
  await runMigrations(testDb.url)
  await seed(testDb.url, { password: 'sample password for tests' })
  appLogin = await createAppLogin(testDb.url)
  owner = postgres(testDb.url, { max: 1, onnotice: () => {} })
  server = postgres(adminUrl(), { max: 1, onnotice: () => {} })
  appClient = postgres(appLogin.url, { max: 3, onnotice: () => {} })
  database = drizzle(appClient, { schema, casing: 'snake_case' })
  dbName = new URL(testDb.url).pathname.slice(1)
  auth = createAuth({ database, secret: SECRET, baseURL: BASE, mailer: memoryMailer().mailer, deployEnv: () => env })
})

afterAll(async () => {
  await appClient?.end()
  await owner?.end()
  await server?.end()
  await testDb?.drop()
  await appLogin?.drop()
})

beforeEach(async () => {
  env = PREVIEW
  await owner`delete from rate_limits`
  await markDatabase('development')
})

async function markDatabase(environment: string | null) {
  const comment = environment === null ? null : `abms.environment=${environment}`
  await server.unsafe(`COMMENT ON DATABASE "${dbName}" IS ${comment === null ? 'NULL' : `'${comment}'`}`)
}

let ip = 0
function pick(email: string) {
  return handleAuthRequest(
    auth,
    new Request(`${BASE}/api/auth/sign-in/preview-pick`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: BASE, 'x-real-ip': `10.5.0.${++ip % 250}` },
      body: JSON.stringify({ email }),
    }),
  )
}
const cookieOf = (res: Response) => res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ')
const sessionCookie = (res: Response) => res.headers.getSetCookie().find((c) => c.startsWith('abms.session_token=') && !/max-age=0\b/i.test(c))
const idOf = (email: string) => owner`select id from users where email = ${email}`.then((r) => r[0].id as string)

describe('where it is on', () => {
  it('only on a Vercel preview or local dev; never production, a production build off Vercel, tests or nothing', () => {
    expect(previewDeployment({ VERCEL_ENV: 'preview' })).toBe(true)
    expect(previewDeployment({ NODE_ENV: 'development' })).toBe(true)
    expect(previewDeployment({ VERCEL_ENV: 'production', NODE_ENV: 'development' })).toBe(false)
    expect(previewDeployment({ VERCEL_ENV: 'development' })).toBe(false)
    expect(previewDeployment({ NODE_ENV: 'production' })).toBe(false)
    expect(previewDeployment({ NODE_ENV: 'test' })).toBe(false)
    expect(previewDeployment({})).toBe(false)
  })

  it('on a preview with a database marked development or preview: lists the active sample people', async () => {
    for (const mark of ['development', 'preview']) {
      await markDatabase(mark)
      const people = await listPreviewPeople(database, PREVIEW)
      const emails = people!.map((p) => p.email)
      expect(emails).toContain(d('siti.aminah'))
      expect(emails).not.toContain(d('farid.hassan')) // deactivated
      expect(people!.find((p) => p.email === d('siti.aminah'))!.roles.sort()).toEqual(['admin', 'staff'])
    }
  })

  it('off in production: no list, and the endpoint is 404 with no session', async () => {
    env = PRODUCTION
    expect(await listPreviewPeople(database, PRODUCTION)).toBeNull()
    const res = await pick(d('siti.aminah'))
    expect(res.status).toBe(404)
    expect(sessionCookie(res)).toBeUndefined()
    // Nothing written: no rate-limit rows, so nobody's sign-in budget is spent (round 5 nit 3).
    expect(await owner`select key from rate_limits`).toHaveLength(0)
  })

  it('off on a preview whose database is unmarked or marked production', async () => {
    for (const mark of [null, 'production', 'staging']) {
      await markDatabase(mark)
      expect(await listPreviewPeople(database, PREVIEW), String(mark)).toBeNull()
      const res = await pick(d('siti.aminah'))
      expect(res.status, String(mark)).toBe(404)
      expect(sessionCookie(res)).toBeUndefined()
    }
  })
})

describe('picking a person', () => {
  it('signs in as them: an 8-hour session, no token in the body, audited as preview_pick', async () => {
    const res = await pick(d('siti.aminah'))
    expect(res.status).toBe(200)
    expect(JSON.stringify(await res.json())).not.toMatch(/"token"/)
    expect(sessionCookie(res)).not.toMatch(/Max-Age/i)
    const me = await signedInFromHeaders(database, auth, new Headers({ cookie: cookieOf(res) }))
    expect(me?.user.email).toBe(d('siti.aminah'))
    const [session] = await owner`select expires_at, expires_cap from auth_sessions where id = ${me!.sessionId}`
    expect((new Date(session.expires_at).getTime() - Date.now()) / 3_600_000).toBeLessThanOrEqual(8)
    expect(session.expires_cap).not.toBeNull()
    const [event] = await owner`select actor_id, after from audit_events
      where entity_id = ${me!.user.id} and action = 'sign_in' order by at desc limit 1`
    expect(event.actor_id).toBe(me!.user.id)
    expect(event.after).toEqual({ method: 'preview_pick', remember_me: false })
  })

  it('refuses anyone who is not a sample person, an unknown email, and a deactivated sample person (404)', async () => {
    await owner`insert into users (email, name, department_id)
      select 'real.person@company.com.my', 'Real Person', id from departments limit 1`
    for (const email of ['real.person@company.com.my', 'nobody@company.com.my', d('farid.hassan'), '']) {
      const res = await pick(email)
      expect(res.status, email).toBe(404)
      expect(sessionCookie(res)).toBeUndefined()
    }
    expect(await owner`select id from auth_sessions where user_id = (select id from users where email = 'real.person@company.com.my')`).toHaveLength(0)
  })

  it('refuses a person with two-step sign-in on, and leaves them out of the list', async () => {
    const id = await idOf(d('hafiz.ismail'))
    await owner`insert into auth_two_factors (user_id, secret, backup_codes, verified) values (${id}, 'x', 'y', true)`
    await owner`update users set two_factor_enabled = true where id = ${id}`
    const res = await pick(d('hafiz.ismail'))
    expect(res.status).toBe(400)
    expect(sessionCookie(res)).toBeUndefined()
    expect((await listPreviewPeople(database, PREVIEW))!.map((p) => p.email)).not.toContain(d('hafiz.ismail'))
  })

  it('is rate-limited like the password sign-in (11th for one person in 15 minutes refused)', async () => {
    const statuses: number[] = []
    for (let i = 0; i < 10; i++) statuses.push((await pick(d('nurul.huda'))).status)
    expect(statuses.every((s) => s === 200)).toBe(true)
    const last = await pick(d('nurul.huda'))
    expect(last.status).toBe(429)
    expect((await last.json()).message).toBe(TOO_MANY_ATTEMPTS)
  })

  it('refuses a request from another site (Origin check)', async () => {
    const res = await handleAuthRequest(
      auth,
      new Request(`${BASE}/api/auth/sign-in/preview-pick`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
        body: JSON.stringify({ email: d('siti.aminah') }),
      }),
    )
    expect(res.status).toBe(403)
  })
})
