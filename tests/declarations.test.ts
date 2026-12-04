// Ticket 06: gift limits, routing, submitting a declaration with a receipt, and moving pending
// approvals when a line manager is deactivated. Runs as a member of `abms_app`, like the app.
// Tests share one database and run in order; each describe notes what it leaves behind.
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { runMigrations } from '../scripts/db-migrate'
import { seed } from '../scripts/db-seed'
import { routeFor } from '../src/lib/declaration-route'
import { formatRinggit, parseRinggit } from '../src/lib/money'
import {
  canReadDeclaration,
  getDeclarationForm,
  getLimitsPage,
  openAttachment,
  setLimits,
  submitDeclaration,
  submitFromRequest,
} from '../src/server/declarations'
import type { Db } from '../src/server/db/client'
import * as schema from '../src/server/db/schema'
import { NotFoundError, UnauthenticatedError, UserError, ValidationError } from '../src/server/errors'
import { memoryStore, readReceiptUpload } from '../src/server/files'
import { memoryMailer } from '../src/server/mail'
import { publishVersion } from '../src/server/policies'
import { LIMITS, rateKey } from '../src/server/rate-limit'
import { deactivateUser } from '../src/server/users'
import { createAppLogin, createTestDatabase } from './helpers/test-db'

const SECRET = 'test-secret-that-is-at-least-32-characters-long'
const BASE = 'http://localhost:3000'

let testDb: Awaited<ReturnType<typeof createTestDatabase>>
let appLogin: Awaited<ReturnType<typeof createAppLogin>>
let owner: ReturnType<typeof postgres>
let client: ReturnType<typeof postgres>
let db: Db
let store: ReturnType<typeof memoryStore>
let mail: ReturnType<typeof memoryMailer>
const id: Record<string, string> = {}
let today: string

const deps = () => ({ store, secret: SECRET, mailer: mail.mailer, baseURL: BASE })
const decl = (over: Record<string, unknown> = {}) => ({
  type: 'hospitality',
  direction: 'received',
  counterparty: 'Example Logistics Sdn Bhd',
  publicOfficial: false,
  occurredOn: today,
  value: '480.00',
  headcount: '1',
  attendees: 'Me, hosted by the Example Logistics account manager',
  description: 'Dinner after the quarterly logistics review, for 4 people.',
  businessReason: 'Relationship meeting after contract review.',
  ...over,
})
const pdf = new TextEncoder().encode('%PDF-1.4\n% receipt\n%%EOF\n')
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])

beforeAll(async () => {
  testDb = await createTestDatabase()
  await runMigrations(testDb.url)
  await seed(testDb.url)
  appLogin = await createAppLogin(testDb.url)
  owner = postgres(testDb.url, { max: 1, onnotice: () => {} })
  client = postgres(appLogin.url, { max: 4, onnotice: () => {} })
  db = drizzle(client, { schema, casing: 'snake_case' })
  store = memoryStore()
  mail = memoryMailer()
  for (const r of await owner`select id, email from users`) id[r.email.split('@')[0]] = r.id
  today = (await owner`select (now() at time zone 'Asia/Kuala_Lumpur')::date::text as d`)[0].d
})

afterAll(async () => {
  await client?.end()
  await owner?.end()
  await testDb?.drop()
  await appLogin?.drop()
})

async function refusal(promise: Promise<unknown>) {
  try {
    await promise
  } catch (err) {
    return err
  }
  throw new Error('expected a refusal')
}

async function attempt(sql: ReturnType<typeof postgres>, run: (tx: postgres.TransactionSql) => Promise<unknown>) {
  try {
    await sql.begin(async (tx) => {
      await run(tx)
      throw new Error('__rollback__')
    })
  } catch (err) {
    const e = err as { message: string; constraint_name?: string; code?: string }
    if (e.message === '__rollback__') return 'OK'
    return e.constraint_name ?? e.code ?? e.message
  }
  return 'OK'
}

const row = async (declarationId: string) => (await owner`select * from declarations where id = ${declarationId}`)[0]
const events = (entityId: string) => owner`select actor_id, action, before, after from audit_events where entity_id = ${entityId} order by at`
const limits = { hospitalitySen: 30000, giftSen: 10000, secondApprovalSen: 200000 }

describe('routing rules (done when 2)', () => {
  const r = (type: 'gift' | 'hospitality' | 'donation', valueSen: number, publicOfficial = false, hasManager = true) =>
    routeFor({ type, valueSen, publicOfficial, hasManager }, limits).steps
  it('within the limit is noted; equal to the limit is within it', () => {
    expect(routeFor({ type: 'hospitality', valueSen: 30000, publicOfficial: false, hasManager: true }, limits)).toEqual({ status: 'noted', steps: [], limitSen: 30000 })
    expect(r('gift', 10000)).toEqual([])
  })
  it('above the limit goes to the line manager, or compliance with no manager', () => {
    expect(r('hospitality', 30001)).toEqual(['line_manager'])
    expect(r('gift', 10001)).toEqual(['line_manager'])
    expect(r('gift', 10001, false, false)).toEqual(['compliance'])
  })
  it('a public official always means compliance, whatever the value', () => {
    expect(r('gift', 100, true)).toEqual(['compliance'])
    expect(r('hospitality', 50000, true)).toEqual(['line_manager', 'compliance'])
    expect(r('hospitality', 50000, true, false)).toEqual(['compliance'])
  })
  it('above the second-approval amount adds top management last', () => {
    expect(r('hospitality', 200000)).toEqual(['line_manager'])
    expect(r('hospitality', 200001)).toEqual(['line_manager', 'top_management'])
    expect(r('gift', 300000, true, false)).toEqual(['compliance', 'top_management'])
  })
  it('hospitality is checked per person; the second approval stays on the total', () => {
    const h = (valueSen: number, headcount: number) =>
      routeFor({ type: 'hospitality', valueSen, publicOfficial: false, hasManager: true, headcount }, limits).steps
    expect(h(100000, 5)).toEqual([]) // RM 1,000 for 5 is RM 200 each
    expect(h(150000, 5)).toEqual([]) // exactly RM 300 each
    expect(h(150001, 5)).toEqual(['line_manager'])
    expect(h(250000, 10)).toEqual(['top_management']) // RM 250 each, but above RM 2,000 in all
    expect(h(30001, 1)).toEqual(['line_manager'])
    // Only hospitality: a gift's limit is per item, whatever headcount is passed.
    expect(routeFor({ type: 'gift', valueSen: 10001, publicOfficial: false, hasManager: true, headcount: 5 }, limits).steps).toEqual(['line_manager'])
  })
  it('donations always go to compliance then top management, with no limit', () => {
    expect(routeFor({ type: 'donation', valueSen: 1, publicOfficial: false, hasManager: true }, limits)).toEqual({ status: 'pending', steps: ['compliance', 'top_management'], limitSen: null })
  })
})

describe('money', () => {
  it('parses ringgit to sen without floating point', () => {
    expect(parseRinggit('480')).toBe(48000)
    expect(parseRinggit('1,234.5')).toBe(123450)
    expect(parseRinggit('RM 0.07')).toBe(7)
    expect(parseRinggit('0.1')).toBe(10)
    for (const bad of ['', '1.234', '-5', '1e3', 'abc', '10000000.01']) expect(parseRinggit(bad), bad).toBeNull()
    expect(parseRinggit('1,234,567.89')).toBe(123456789)
    expect(parseRinggit(' 1,000 ')).toBe(100000)
  })

  it('accepts commas only as thousands separators (review finding 4)', () => {
    for (const bad of ['12,50', '1,2,3', '1 2 3', '1,00', ',100', '100,', '1,0000', '1,234,5', '0,500', '00,100', '012,345']) expect(parseRinggit(bad), bad).toBeNull()
    expect(formatRinggit(123450)).toBe('RM 1,234.50')
  })
})

describe('gift limits (done when 1). Leaves: limits changed once by Priya', () => {
  it('start at the agreed values, set up by the migration', async () => {
    const page = await getLimitsPage(db, id['priya.nair'])
    expect(page.current).toMatchObject(limits)
    expect(page.history).toHaveLength(1)
    expect(page.history[0].setBy).toBeNull()
  })

  it('only compliance sees or changes them; everyone else gets 404', async () => {
    for (const who of ['jason.wong', 'daniel.tan', 'weiming.lim', 'siti.aminah', 'hafiz.ismail']) {
      expect(await refusal(getLimitsPage(db, id[who])), who).toBeInstanceOf(NotFoundError)
      expect(await refusal(setLimits(db, id[who], { hospitality: '400', gift: '100', secondApproval: '2000', reason: 'x' })), who).toBeInstanceOf(NotFoundError)
    }
  })

  it('checks the amounts and the reason; second approval must not be below a limit', async () => {
    const err = (await refusal(setLimits(db, id['priya.nair'], { hospitality: 'abc', gift: '0', secondApproval: '2000', reason: ' ' }))) as ValidationError
    expect(err.issues.map((i) => i.path).sort()).toEqual(['gift', 'hospitality', 'reason'])
    const low = (await refusal(setLimits(db, id['priya.nair'], { hospitality: '300', gift: '100', secondApproval: '200', reason: 'x' }))) as ValidationError
    expect(low.issues[0].path).toBe('secondApproval')
    expect(await refusal(setLimits(db, id['priya.nair'], { hospitality: '300.00', gift: '100', secondApproval: '2,000', reason: 'same' }))).toBeInstanceOf(UserError)
  })

  it('the app must name who set them', async () => {
    expect(
      await attempt(client, (tx) => tx`insert into gift_limits (hospitality_sen, gift_sen, second_approval_sen, reason) values (1, 1, 1, 'x')`),
    ).toBe('gift_limits_set_by_required')
  })
})

let noted: string, toManager: string, beforeChange: string

describe('submitting (done when 2 and 3). Leaves: several declarations', () => {
  it('is refused until compliance publishes the gifts procedure', async () => {
    const err = (await refusal(submitDeclaration(db, id['aisyah.rahman'], decl(), null, deps()))) as UserError
    expect(err.status).toBe(409)
    expect((await owner`select count(*)::int as n from declarations`)[0].n).toBe(0)
    expect((await getDeclarationForm(db, id['aisyah.rahman'])).policy).toBeNull()
  })

  it('the form shows the limits, the manager and the procedure in force', async () => {
    await publishVersion(
      db,
      id['priya.nair'],
      { policyId: null, title: 'Gifts, Hospitality and Donations Procedure', coversDeclarations: true, versionNo: '2.1', effectiveFrom: '2026-07-01', summary: 'Limits.', requiresAck: true },
      pdf,
      { store, secret: SECRET },
    )
    const form = await getDeclarationForm(db, id['aisyah.rahman'])
    expect(form).toMatchObject({ limits, managerName: 'Daniel Tan', policy: { versionNo: '2.1' }, today })
  })

  it('within the limit: noted, with the limit and procedure version saved, audited, nobody emailed', async () => {
    const r = await submitDeclaration(db, id['aisyah.rahman'], decl({ value: '300' }), null, deps())
    noted = r.id
    expect(r).toMatchObject({ status: 'noted', steps: [], emailed: false })
    expect(r.reference).toMatch(/^D-\d{4}$/)
    const d = await row(r.id)
    expect(d).toMatchObject({ status: 'noted', value_sen: '30000', limit_sen_at_time: '30000', second_approval_sen_at_time: '200000', line_manager_id: null })
    const [{ version_no }] = await owner`select version_no from policy_versions where id = ${d.policy_version_id}`
    expect(version_no).toBe('2.1')
    const [e] = await events(r.id)
    expect(e).toMatchObject({ actor_id: id['aisyah.rahman'], action: 'submit' })
    expect(e.after).toMatchObject({ status: 'noted', valueSen: 30000, limitSenAtTime: 30000 })
    // Declaration notes stay out of the trail (ARCHITECTURE §9).
    expect(JSON.stringify(e.after)).not.toMatch(/Dinner|Relationship/)
    expect(mail.sent).toHaveLength(0)
  })

  it('above the limit: pending with the line manager, who gets an email with a link and no detail', async () => {
    const r = await submitDeclaration(db, id['aisyah.rahman'], decl(), null, deps())
    toManager = r.id
    expect(r).toMatchObject({ status: 'pending', steps: ['line_manager'], lineManagerName: 'Daniel Tan', emailed: true })
    expect((await row(r.id)).line_manager_id).toBe(id['daniel.tan'])
    expect(mail.sent.map((m) => m.to)).toEqual(['daniel.tan@company.com.my'])
    expect(mail.sent[0].text).toContain(`${BASE}/declarations/${r.id}`)
    expect(mail.sent[0].text).not.toMatch(/Example Logistics|480|Dinner|Aisyah/)
  })

  it('no line manager: compliance, and every compliance officer is emailed', async () => {
    mail.sent.length = 0
    const r = await submitDeclaration(db, id['weiming.lim'], decl({ type: 'gift', value: '150' }), null, deps())
    expect(r).toMatchObject({ status: 'pending', steps: ['compliance'], lineManagerName: null })
    expect(mail.sent.map((m) => m.to)).toEqual(['priya.nair@company.com.my'])
  })

  it('a public official: compliance whatever the value; a compliance officer declaring is not emailed about it', async () => {
    mail.sent.length = 0
    const r = await submitDeclaration(db, id['priya.nair'], decl({ type: 'gift', value: '20', publicOfficial: true }), null, deps())
    expect(r.steps).toEqual(['compliance'])
    expect(r.emailed).toBe(false) // Priya is the only compliance officer, and it's her own
    expect(mail.sent).toHaveLength(0)
  })

  it('a donation: compliance then top management', async () => {
    const r = await submitDeclaration(db, id['nurul.huda'], decl({ type: 'donation', direction: 'given', value: '50' }), null, deps())
    expect(r.steps).toEqual(['compliance', 'top_management'])
    expect((await row(r.id)).limit_sen_at_time).toBeNull()
  })

  it('above the second-approval amount: line manager then top management', async () => {
    const r = await submitDeclaration(db, id['kumar.selvam'], decl({ value: '2,500' }), null, deps())
    expect(r.steps).toEqual(['line_manager', 'top_management'])
  })

  it('checks every field and the date window; nothing is recorded', async () => {
    const before = (await owner`select count(*)::int as n from declarations`)[0].n
    const err = (await refusal(
      submitDeclaration(db, id['aisyah.rahman'], decl({ type: 'bribe', direction: '', counterparty: ' ', value: '0', occurredOn: 'soon', description: '', businessReason: '' }), null, deps()),
    )) as ValidationError
    expect(err.issues.map((i) => i.path).sort()).toEqual(['businessReason', 'counterparty', 'description', 'direction', 'occurredOn', 'type', 'value'])
    expect(await refusal(submitDeclaration(db, id['aisyah.rahman'], decl({ occurredOn: '2020-01-01' }), null, deps()))).toBeInstanceOf(UserError)
    expect((await owner`select count(*)::int as n from declarations`)[0].n).toBe(before)
  })

  it('hospitality: per person, with the headcount and who attended saved; the trail keeps the headcount only', async () => {
    const r = await submitDeclaration(
      db,
      id['jason.wong'],
      decl({ value: '1,000', headcount: '5', attendees: 'Jason, Tan and Lee from Example Logistics, two of our engineers' }),
      null,
      deps(),
    )
    expect(r).toMatchObject({ status: 'noted', steps: [] })
    expect(await row(r.id)).toMatchObject({ headcount: 5, attendees: 'Jason, Tan and Lee from Example Logistics, two of our engineers' })
    const [e] = await events(r.id)
    expect(e.after).toMatchObject({ headcount: 5 })
    expect(JSON.stringify(e.after)).not.toMatch(/engineers/)
  })

  it('hospitality needs a whole headcount and who attended; gifts and donations ignore them', async () => {
    for (const bad of ['', '0', '2.5', '-1', '1001', 'five']) {
      const err = (await refusal(submitDeclaration(db, id['jason.wong'], decl({ headcount: bad }), null, deps()))) as ValidationError
      expect(err.issues.map((i) => i.path), bad).toEqual(['headcount'])
    }
    const err = (await refusal(submitDeclaration(db, id['jason.wong'], decl({ attendees: '  ' }), null, deps()))) as ValidationError
    expect(err.issues.map((i) => i.path)).toEqual(['attendees'])
    const g = await submitDeclaration(db, id['jason.wong'], decl({ type: 'gift', value: '50', headcount: '9', attendees: 'x' }), null, deps())
    expect(await row(g.id)).toMatchObject({ headcount: null, attendees: null })
  })

  it('a deactivated person must sign in again', async () => {
    expect(await refusal(submitDeclaration(db, id['farid.hassan'], decl(), null, deps()))).toBeInstanceOf(UnauthenticatedError)
  })

  it('is capped per person per hour, receipt or not (review finding 5)', async () => {
    const key = rateKey(SECRET, 'declaration-user', id['meiling.ong'])
    await owner`insert into rate_limits (key, window_start, count) values (${key}, now(), ${LIMITS.declarationUser.max})`
    const err = await refusal(submitDeclaration(db, id['meiling.ong'], decl(), null, deps()))
    expect(err).toBeInstanceOf(UserError)
    expect((err as UserError).status).toBe(429)
    expect(await owner`select 1 from declarations where declarant_id = ${id['meiling.ong']}`).toHaveLength(0)
    await owner`delete from rate_limits where key = ${key}`
  })
})

describe('a limit change applies to new declarations only (done when 1)', () => {
  it('earlier declarations keep the limits row and amount they were checked against', async () => {
    beforeChange = toManager
    const old = await row(beforeChange)
    await setLimits(db, id['priya.nair'], { hospitality: '500', gift: '100', secondApproval: '2000', reason: 'Aligned with Procedure v2.2' })
    const after = await row(beforeChange)
    expect(after.gift_limit_id).toBe(old.gift_limit_id)
    expect(after.limit_sen_at_time).toBe('30000')
    const fresh = await submitDeclaration(db, id['aisyah.rahman'], decl(), null, deps())
    expect(fresh.status).toBe('noted') // RM 480 is now within the RM 500 limit
    expect((await row(fresh.id)).limit_sen_at_time).toBe('50000')
    const [e] = await owner`select before, after from audit_events where entity_type = 'gift_limit' order by at desc limit 1`
    expect(e.before).toEqual(limits)
    expect(e.after).toMatchObject({ hospitalitySen: 50000, reason: 'Aligned with Procedure v2.2' })
    expect((await getLimitsPage(db, id['priya.nair'])).history.map((h) => h.setBy)).toEqual(['Priya Nair', null])
  })
})

let receiptId: string

describe('receipts (done when 3)', () => {
  it('recognises a PDF, JPEG or PNG by its bytes; anything else is refused; no file is fine', async () => {
    expect((await readReceiptUpload(new Blob([pdf])))?.contentType).toBe('application/pdf')
    expect((await readReceiptUpload(new Blob([png])))?.contentType).toBe('image/png')
    expect((await readReceiptUpload(new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1])])))?.contentType).toBe('image/jpeg')
    expect(await readReceiptUpload(null)).toBeNull()
    expect(await readReceiptUpload(new Blob([]))).toBeNull()
    expect(await refusal(readReceiptUpload(new Blob(['<svg onload=alert(1)>'])))).toBeInstanceOf(UserError)
  })

  it('a multipart submission stores the receipt by key, audited with the declaration', async () => {
    const f = new FormData()
    for (const [k, v] of Object.entries(decl({ value: '900' }))) if (typeof v === 'string') f.set(k, v)
    f.set('receipt', new Blob([png]), 'evil name.png')
    const r = await submitFromRequest(db, id['jason.wong'], new Request(`${BASE}/api/declarations/submit`, { method: 'POST', body: f }), deps())
    const [a] = await owner`select * from attachments where entity_id = ${r.id}`
    receiptId = a.id
    expect(a).toMatchObject({ entity_type: 'declaration', content_type: 'image/png', uploaded_by: id['jason.wong'] })
    expect(a.file_key).toMatch(/^receipts\/[0-9a-f-]{36}\.png$/)
    expect(store.files.get(a.file_key)?.bytes).toEqual(png)
    expect((await events(a.id))[0].action).toBe('upload')
  })

  it('a bad form is refused before the receipt is read or stored', async () => {
    const before = store.files.size
    const f = new FormData()
    f.set('type', 'gift')
    f.set('receipt', new Blob([png]))
    expect(await refusal(submitFromRequest(db, id['jason.wong'], new Request(`${BASE}/x`, { method: 'POST', body: f }), deps()))).toBeInstanceOf(ValidationError)
    expect(store.files.size).toBe(before)
  })

  it('the declarant, their manager and compliance can open it; anyone else gets 404', async () => {
    for (const who of ['jason.wong', 'daniel.tan', 'priya.nair']) {
      const file = await openAttachment(db, id[who], receiptId, store)
      expect(file.filename, who).toMatch(/^D-\d{4} receipt\.png$/)
    }
    // Another line manager, other staff, the admin, investigators, and top management (not a step here).
    for (const who of ['ravi.chandran', 'aisyah.rahman', 'siti.aminah', 'hafiz.ismail', 'weiming.lim']) {
      expect(await refusal(openAttachment(db, id[who], receiptId, store)), who).toBeInstanceOf(NotFoundError)
    }
    expect(await refusal(openAttachment(db, id['jason.wong'], 'nope', store))).toBeInstanceOf(NotFoundError)
  })

  it('top management can read declarations routed to them for approval', () => {
    const viewer = { id: 'tm', name: '', email: '', departmentId: '', managerId: null, roles: new Set(['staff', 'top_management'] as const) }
    const d = { declarantId: 'x', declarantManagerId: 'y', lineManagerId: 'y', approvalSteps: ['line_manager' as const] }
    expect(canReadDeclaration(viewer, d)).toBe(false)
    expect(canReadDeclaration(viewer, { ...d, approvalSteps: ['line_manager', 'top_management'] })).toBe(true)
  })
})

describe('a manager without the line_manager role (review finding 1)', () => {
  it('can open what is routed to them, and only that', async () => {
    // Nurul reports to Weiming, who holds top_management but not line_manager.
    const r = await submitDeclaration(db, id['nurul.huda'], decl({ value: '600' }), { bytes: pdf, contentType: 'application/pdf' }, deps())
    expect(r).toMatchObject({ status: 'pending', steps: ['line_manager'], lineManagerName: 'Lim Wei Ming' })
    const [a] = await owner`select id from attachments where entity_id = ${r.id}`
    expect((await openAttachment(db, id['weiming.lim'], a.id, store)).contentType).toBe('application/pdf')
    // Without the role, being someone's manager alone doesn't open their noted declarations.
    const viewer = { id: 'm', name: '', email: '', departmentId: '', managerId: null, roles: new Set(['staff'] as const) }
    const d = { declarantId: 'x', declarantManagerId: 'm', lineManagerId: null, approvalSteps: [] }
    expect(canReadDeclaration(viewer, d)).toBe(false)
    expect(canReadDeclaration(viewer, { ...d, lineManagerId: 'm', approvalSteps: ['line_manager'] })).toBe(true)
  })
})

describe('a deactivated line manager (ticket 04 carry-forward)', () => {
  it("moves their pending approvals to their own manager; noted ones don't move", async () => {
    const result = await deactivateUser(db, id['siti.aminah'], { userId: id['daniel.tan'] })
    expect(result.approvalsMoved).toBeGreaterThanOrEqual(2)
    expect((await row(toManager)).line_manager_id).toBe(id['weiming.lim'])
    expect((await row(noted)).line_manager_id).toBeNull()
    const [e] = (await events(toManager)).filter((x) => x.action === 'reroute')
    expect(e).toMatchObject({ actor_id: id['siti.aminah'], before: { lineManagerId: id['daniel.tan'] } })
    expect(e.after).toMatchObject({ lineManagerId: id['weiming.lim'], reason: 'manager_deactivated' })
  })

  it('with nobody above, the line-manager step becomes compliance, keeping the order', async () => {
    await deactivateUser(db, id['siti.aminah'], { userId: id['weiming.lim'] })
    const d = await row(toManager)
    expect(d.line_manager_id).toBeNull()
    expect(d.approval_steps).toEqual(['compliance'])
    // Kumar's (line manager then top management) became compliance then top management.
    const [k] = await owner`select approval_steps from declarations where declarant_id = ${id['kumar.selvam']}`
    expect(k.approval_steps).toEqual(['compliance', 'top_management'])
  })
})

describe('a deactivated manager whose own manager made the declaration (review finding 2)', () => {
  it('that declaration goes to compliance instead, and the deactivation succeeds', async () => {
    // Aisyah reports to Ravi and declares; then reporting lines change so Ravi reports to Aisyah.
    await owner`update users set manager_id = ${id['ravi.chandran']} where id = ${id['aisyah.rahman']}`
    const r = await submitDeclaration(db, id['aisyah.rahman'], decl({ value: '600' }), null, deps())
    expect((await row(r.id)).line_manager_id).toBe(id['ravi.chandran'])
    await owner`update users set manager_id = ${id['hafiz.ismail']} where id = ${id['aisyah.rahman']}`
    await owner`update users set manager_id = ${id['aisyah.rahman']} where id = ${id['ravi.chandran']}`

    const result = await deactivateUser(db, id['siti.aminah'], { userId: id['ravi.chandran'] })
    expect(result.approvalsMoved).toBe(1)
    const d = await row(r.id)
    expect(d.line_manager_id).toBeNull()
    expect(d.approval_steps).toEqual(['compliance'])
    expect((await owner`select active from users where id = ${id['ravi.chandran']}`)[0].active).toBe(false)
  })
})

describe('database guards, for the app and the owner', () => {
  it('a declaration can never be rewritten or removed', async () => {
    for (const conn of [client, owner]) {
      expect(await attempt(conn, (tx) => tx`delete from declarations where id = ${noted}`)).toBe('42501')
    }
    expect(await attempt(client, (tx) => tx`update declarations set value_sen = 1 where id = ${noted}`)).toBe('42501')
    expect(await attempt(owner, (tx) => tx`update declarations set value_sen = 1 where id = ${noted}`)).toBe('declarations_record_is_final')
    expect(await attempt(owner, (tx) => tx`update declarations set counterparty = 'Someone else' where id = ${noted}`)).toBe('declarations_record_is_final')
    expect(await attempt(owner, (tx) => tx`update declarations set limit_sen_at_time = 99999 where id = ${noted}`)).toBe('declarations_record_is_final')
    // Status is ticket 07's to set; until then a noted one can't become anything else.
    expect(await attempt(owner, (tx) => tx`update declarations set status = 'approved' where id = ${noted}`)).toBe('declarations_steps_match_status')
    expect(await attempt(owner, (tx) => tx`truncate declarations`)).toBe('42501')
  })

  it('only a pending declaration can be rerouted', async () => {
    expect(await attempt(client, (tx) => tx`update declarations set approval_steps = '{compliance}', line_manager_id = null where id = ${noted}`)).toBe(
      'declarations_route_only_while_pending',
    )
  })

  it('a route moves only as a deactivation moves it (review finding 6)', async () => {
    // Nurul's is pending with Weiming (deactivated above, so it moved to compliance); make a fresh one.
    await owner`update users set manager_id = ${id['priya.nair']} where id = ${id['nurul.huda']}`
    const r = await submitDeclaration(db, id['nurul.huda'], decl({ value: '2500' }), null, deps())
    expect((await row(r.id)).approval_steps).toEqual(['line_manager', 'top_management'])
    for (const conn of [client, owner]) {
      // Priya is still active: nothing may move it.
      expect(await attempt(conn, (tx) => tx`update declarations set approval_steps = '{line_manager}' where id = ${r.id}`)).toBe(
        'declarations_reroute_on_deactivation_only',
      )
      expect(await attempt(conn, (tx) => tx`update declarations set line_manager_id = ${id['jason.wong']} where id = ${r.id}`)).toBe(
        'declarations_reroute_on_deactivation_only',
      )
      expect(
        await attempt(conn, (tx) => tx`update declarations set line_manager_id = null, approval_steps = '{compliance,top_management}' where id = ${r.id}`),
      ).toBe('declarations_reroute_on_deactivation_only')
    }
    // Once Priya is deactivated: to an active manager with the same steps, or to compliance; nothing else.
    await owner`update users set active = false, deactivated_at = now() where id = ${id['priya.nair']}`
    expect(await attempt(owner, (tx) => tx`update declarations set line_manager_id = ${id['jason.wong']} where id = ${r.id}`)).toBe('OK')
    expect(await attempt(owner, (tx) => tx`update declarations set line_manager_id = ${id['daniel.tan']} where id = ${r.id}`)).toBe(
      'declarations_reroute_on_deactivation_only',
    )
    expect(
      await attempt(owner, (tx) => tx`update declarations set line_manager_id = ${id['jason.wong']}, approval_steps = '{line_manager}' where id = ${r.id}`),
    ).toBe('declarations_reroute_on_deactivation_only')
    expect(
      await attempt(owner, (tx) => tx`update declarations set line_manager_id = null, approval_steps = '{compliance,top_management}' where id = ${r.id}`),
    ).toBe('OK')
    expect(await attempt(owner, (tx) => tx`update declarations set line_manager_id = null, approval_steps = '{compliance}' where id = ${r.id}`)).toBe(
      'declarations_reroute_on_deactivation_only',
    )
    await owner`update users set active = true, deactivated_at = null where id = ${id['priya.nair']}`
  })

  it('the route must match the status, and nobody is their own approver', async () => {
    expect(await attempt(owner, (tx) => tx`update declarations set status = 'noted' where id = ${toManager}`)).toBe('declarations_steps_match_status')
    const insert = (lm: string) => (tx: postgres.TransactionSql) =>
      tx`insert into declarations (declarant_id, type, direction, counterparty, public_official, occurred_on, value_sen, description, business_reason, status, approval_steps, line_manager_id, gift_limit_id, limit_sen_at_time, second_approval_sen_at_time, policy_version_id)
         select ${id['jason.wong']}, 'gift', 'received', 'x', false, current_date, 99999, 'x', 'x', 'pending', '{line_manager}', ${lm}, gift_limit_id, 1, 1, policy_version_id from declarations where id = ${noted}`
    expect(await attempt(client, insert(id['jason.wong']))).toBe('declarations_not_own_manager')
  })

  it('the headcount and who attended are final, and belong to hospitality only', async () => {
    for (const conn of [client, owner]) {
      expect(await attempt(conn, (tx) => tx`update declarations set headcount = 50 where id = ${noted}`)).toMatch(/^(42501|declarations_record_is_final)$/)
    }
    expect(await attempt(owner, (tx) => tx`update declarations set attendees = 'someone else' where id = ${noted}`)).toBe('declarations_record_is_final')
    const insert = (type: string, headcount: number | null) => (tx: postgres.TransactionSql) =>
      tx`insert into declarations (declarant_id, type, direction, counterparty, public_official, occurred_on, value_sen, headcount, attendees, description, business_reason, status, approval_steps, gift_limit_id, limit_sen_at_time, second_approval_sen_at_time, policy_version_id)
         select ${id['jason.wong']}, ${type}::declaration_type, 'received', 'x', false, current_date, 100, ${headcount}, ${headcount === null ? null : 'x'}, 'x', 'x', 'noted', '{}', gift_limit_id, 1, 1, policy_version_id from declarations where id = ${noted}`
    expect(await attempt(client, insert('gift', 2))).toBe('declarations_headcount_by_type')
    expect(await attempt(client, insert('hospitality', null))).toBe('declarations_headcount_by_type')
    expect(await attempt(client, insert('hospitality', 0))).toBe('declarations_headcount_by_type')
    expect(await attempt(client, insert('hospitality', 3))).toBe('OK')
  })

  it('limits and attachments are append-only', async () => {
    for (const conn of [client, owner]) {
      expect(await attempt(conn, (tx) => tx`update gift_limits set gift_sen = 1`)).toBe('42501')
      expect(await attempt(conn, (tx) => tx`delete from attachments`)).toBe('42501')
    }
    expect(await attempt(owner, (tx) => tx`update attachments set content_type = 'text/html'`)).toBe('42501')
  })

  it('the app may update only the two routing columns', async () => {
    const cols = await owner`select attname from pg_attribute
      where attrelid = 'public.declarations'::regclass and attnum > 0 and not attisdropped
        and has_column_privilege('abms_app', 'public.declarations', attname, 'UPDATE') order by 1`
    expect(cols.map((c) => c.attname)).toEqual(['approval_steps', 'line_manager_id'])
  })
})
