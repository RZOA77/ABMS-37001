// Ticket 05: policies, versions and acknowledgements. Runs as a member of `abms_app`, like the
// deployed app. Tests share one database and run in order; each describe notes what it leaves.
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { runMigrations } from '../scripts/db-migrate'
import { seed } from '../scripts/db-seed'
import type { Db } from '../src/server/db/client'
import * as schema from '../src/server/db/schema'
import { NotFoundError, UnauthenticatedError, UserError, ValidationError } from '../src/server/errors'
import { downloadHeaders, memoryStore, noStore, readPdfUpload, sha256Hex } from '../src/server/files'
import {
  acknowledgePolicy,
  compareVersions,
  declarationsPolicyInForce,
  getAckReport,
  getPolicy,
  getPublishOptions,
  listPolicies,
  listPolicyAdmin,
  openVersionFile,
  publishFromRequest,
  publishVersion,
} from '../src/server/policies'
import { LIMITS, rateKey } from '../src/server/rate-limit'
import { createAppLogin, createTestDatabase } from './helpers/test-db'

const SECRET = 'test-secret-that-is-at-least-32-characters-long'

let testDb: Awaited<ReturnType<typeof createTestDatabase>>
let appLogin: Awaited<ReturnType<typeof createAppLogin>>
let owner: ReturnType<typeof postgres>
let client: ReturnType<typeof postgres>
let db: Db
let store: ReturnType<typeof memoryStore>
const id: Record<string, string> = {}

const pdf = (text = 'policy') => new TextEncoder().encode(`%PDF-1.4\n% ${text}\n%%EOF\n`)
const deps = () => ({ store, secret: SECRET })
const version = (over: Record<string, unknown> = {}) => ({
  policyId: null,
  title: 'Anti-Bribery and Corruption Policy',
  versionNo: '3.0',
  effectiveFrom: '2026-12-01',
  summary: 'Adds the gifts register and the new limits.',
  requiresAck: true,
  ...over,
})

beforeAll(async () => {
  testDb = await createTestDatabase()
  await runMigrations(testDb.url)
  await seed(testDb.url)
  appLogin = await createAppLogin(testDb.url)
  owner = postgres(testDb.url, { max: 1, onnotice: () => {} })
  client = postgres(appLogin.url, { max: 4, onnotice: () => {} })
  db = drizzle(client, { schema, casing: 'snake_case' })
  store = memoryStore()
  for (const r of await owner`select id, email from users`) id[r.email.split('@')[0]] = r.id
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

const events = (entityId: string) =>
  owner`select actor_id, entity_type, action, before, after from audit_events where entity_id = ${entityId} order by at`

/** Run statements in a transaction that always rolls back; return the constraint or code, or 'OK'. */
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

let abc: { policyId: string; versionId: string }
let gifts: { policyId: string; versionId: string }

describe('publishing (done when 1). Leaves: ABC Policy v3.0 and Gifts procedure v2.1', () => {
  it('only compliance may publish or see the management page; anyone else gets 404', async () => {
    for (const who of ['jason.wong', 'daniel.tan', 'siti.aminah', 'weiming.lim', 'hafiz.ismail']) {
      expect(await refusal(publishVersion(db, id[who], version(), pdf(), deps())), who).toBeInstanceOf(NotFoundError)
      expect(await refusal(listPolicyAdmin(db, id[who])), who).toBeInstanceOf(NotFoundError)
      expect(await refusal(getPublishOptions(db, id[who])), who).toBeInstanceOf(NotFoundError)
    }
    expect(await refusal(publishVersion(db, id['farid.hassan'], version(), pdf(), deps()))).toBeInstanceOf(UnauthenticatedError)
    expect(store.files.size).toBe(0)
  })

  it('checks the form: version shape, date, summary, a title for a new policy', async () => {
    const err = (await refusal(
      publishVersion(db, id['priya.nair'], version({ title: '', versionNo: 'three', effectiveFrom: '1 Dec', summary: ' ' }), pdf(), deps()),
    )) as ValidationError
    expect(err).toBeInstanceOf(ValidationError)
    expect(err.issues.map((i) => i.path).sort()).toEqual(['effectiveFrom', 'summary', 'title', 'versionNo'])
  })

  it('refuses a first version that would not need acknowledging, and records nothing', async () => {
    const err = await refusal(publishVersion(db, id['priya.nair'], version({ requiresAck: false }), pdf(), deps()))
    expect(err).toBeInstanceOf(UserError)
    expect((await owner`select count(*)::int as n from policies`)[0].n).toBe(0)
  })

  it('creates a policy and its first version: PDF stored by key, hash and size saved, both audited', async () => {
    const file = pdf('abc v3.0')
    abc = await publishVersion(db, id['priya.nair'], version({ versionNo: 'v3.0' }), file, deps())
    const [v] = await owner`select * from policy_versions where id = ${abc.versionId}`
    expect(v.version_no).toBe('3.0') // a leading "v" is dropped
    expect(v.file_sha256).toBe(sha256Hex(file))
    expect(Number(v.file_bytes)).toBe(file.byteLength)
    expect(v.file_key).toMatch(/^policy-versions\/[0-9a-f-]{36}\.pdf$/)
    expect(store.files.get(v.file_key)?.bytes).toEqual(file)
    expect(v.published_by).toBe(id['priya.nair'])

    const [p] = await events(abc.policyId)
    expect(p).toMatchObject({ actor_id: id['priya.nair'], entity_type: 'policy', action: 'create' })
    const [e] = await events(abc.versionId)
    expect(e).toMatchObject({ actor_id: id['priya.nair'], entity_type: 'policy_version', action: 'publish' })
    expect(e.after.versionNo).toBe('3.0')
    expect(e.after.fileKey).toBeUndefined() // the storage key stays out of the trail
  })

  it('creates the gifts procedure, marked as the one saved with declarations; only one may be', async () => {
    gifts = await publishVersion(
      db,
      id['priya.nair'],
      version({ title: 'Gifts, Hospitality and Donations Procedure', versionNo: '2.1', effectiveFrom: '2026-07-01', coversDeclarations: true }),
      pdf('gifts'),
      deps(),
    )
    const err = (await refusal(
      publishVersion(db, id['priya.nair'], version({ title: 'Another procedure', coversDeclarations: true }), pdf(), deps()),
    )) as UserError
    expect(err.status).toBe(409)
    expect((await owner`select count(*)::int as n from policies`)[0].n).toBe(2)
  })

  it('refuses a duplicate title, case-insensitively', async () => {
    const err = (await refusal(publishVersion(db, id['priya.nair'], version({ title: 'anti-bribery and corruption POLICY' }), pdf(), deps()))) as UserError
    expect(err.status).toBe(409)
  })

  it('versions only go forward: number up, effective date not earlier', async () => {
    const same = await refusal(publishVersion(db, id['priya.nair'], version({ policyId: abc.policyId, versionNo: '3' }), pdf(), deps()))
    expect((same as Error).message).toMatch(/after the current one, v3\.0/)
    const lower = await refusal(publishVersion(db, id['priya.nair'], version({ policyId: abc.policyId, versionNo: '2.9' }), pdf(), deps()))
    expect(lower).toBeInstanceOf(UserError)
    const earlier = await refusal(
      publishVersion(db, id['priya.nair'], version({ policyId: abc.policyId, versionNo: '3.1', effectiveFrom: '2026-11-30' }), pdf(), deps()),
    )
    expect((earlier as Error).message).toMatch(/effective date/)
  })

  it('an unknown policy id is a form error, not a new policy', async () => {
    const err = await refusal(publishVersion(db, id['priya.nair'], version({ policyId: '00000000-0000-4000-8000-000000000000' }), pdf(), deps()))
    expect(err).toBeInstanceOf(UserError)
  })

  it('with no file storage set up, publishing is refused and nothing is recorded', async () => {
    const before = (await owner`select count(*)::int as n from policy_versions`)[0].n
    const err = (await refusal(
      publishVersion(db, id['priya.nair'], version({ policyId: abc.policyId, versionNo: '3.1' }), pdf(), { store: noStore, secret: SECRET }),
    )) as UserError
    expect(err).toBeInstanceOf(UserError)
    expect((await owner`select count(*)::int as n from policy_versions`)[0].n).toBe(before)
  })

  it('uploads are rate-limited per person', async () => {
    // Fill Priya's window (earlier publishes opened it), try once, then put it back.
    const priya = rateKey(SECRET, 'upload-user', id['priya.nair'])
    const [{ count: saved }] = await owner`select count from rate_limits where key = ${priya}`
    await owner`update rate_limits set count = ${LIMITS.uploadUser.max} where key = ${priya}`
    const err = (await refusal(publishVersion(db, id['priya.nair'], version({ policyId: abc.policyId, versionNo: '3.1' }), pdf(), deps()))) as UserError
    expect(err.status).toBe(429)
    await owner`update rate_limits set count = ${saved} where key = ${priya}`
  })
})

describe('the PDF check', () => {
  it('accepts a PDF by its first bytes, whatever it is called', async () => {
    expect(await readPdfUpload(new Blob([pdf()]))).toEqual(pdf())
  })

  it('refuses a missing, empty, non-PDF or oversized file', async () => {
    for (const bad of [null, 'text', new Blob([]), new Blob(['<html>not a pdf</html>']), new Blob([new Uint8Array(4 * 1024 * 1024 + 1)])]) {
      expect(await refusal(readPdfUpload(bad))).toBeInstanceOf(UserError)
    }
  })

  it('sends files so the browser never runs them as a page, and strips odd characters from the name', () => {
    const h = downloadHeaders('application/pdf', 'ABC "Policy"\r\nX: y.pdf', 10) as Record<string, string>
    expect(h['Content-Disposition']).toBe('inline; filename="ABC PolicyX y.pdf"')
    expect(h['X-Content-Type-Options']).toBe('nosniff')
    expect(h['Cache-Control']).toBe('private, no-store')
    // Chrome's PDF viewer won't open a sandboxed document; anything else is sandboxed.
    expect(h['Content-Security-Policy']).toBeUndefined()
    expect((downloadHeaders('image/png', 'x.png', 1) as Record<string, string>)['Content-Security-Policy']).toBe("sandbox; default-src 'none'")
  })
})

describe('reading and acknowledging (done when 2). Leaves: Aisyah has acknowledged ABC v3.0', () => {
  it('everyone sees each published policy with what they still need to acknowledge', async () => {
    for (const who of ['aisyah.rahman', 'siti.aminah', 'hafiz.ismail', 'weiming.lim']) {
      const rows = await listPolicies(db, id[who])
      expect(rows.map((r) => [r.title, r.versionNo, r.acknowledgedAt])).toEqual([
        ['Anti-Bribery and Corruption Policy', '3.0', null],
        ['Gifts, Hospitality and Donations Procedure', '2.1', null],
      ])
    }
  })

  it('an unknown or malformed policy id is 404; a deactivated person must sign in again', async () => {
    expect(await refusal(getPolicy(db, id['aisyah.rahman'], '00000000-0000-4000-8000-000000000000'))).toBeInstanceOf(NotFoundError)
    expect(await refusal(getPolicy(db, id['aisyah.rahman'], 'abc'))).toBeInstanceOf(NotFoundError)
    expect(await refusal(listPolicies(db, id['farid.hassan']))).toBeInstanceOf(UnauthenticatedError)
    expect(await refusal(acknowledgePolicy(db, id['farid.hassan'], { versionId: abc.versionId }))).toBeInstanceOf(UnauthenticatedError)
  })

  it('records name, version and time, audited; acknowledging again changes nothing', async () => {
    const first = await acknowledgePolicy(db, id['aisyah.rahman'], { versionId: abc.versionId })
    expect(first.alreadyAcknowledged).toBe(false)
    const again = await acknowledgePolicy(db, id['aisyah.rahman'], { versionId: abc.versionId })
    expect(again).toEqual({ acknowledgedAt: first.acknowledgedAt, alreadyAcknowledged: true })
    const rows = await owner`select * from acknowledgements where user_id = ${id['aisyah.rahman']}`
    expect(rows).toHaveLength(1)
    expect(rows[0].policy_version_id).toBe(abc.versionId)
    const [e] = await events(rows[0].id)
    expect(e).toMatchObject({ actor_id: id['aisyah.rahman'], entity_type: 'acknowledgement', action: 'acknowledge' })
    expect(e.after).toMatchObject({ userId: id['aisyah.rahman'], name: 'Aisyah Rahman', policyVersionId: abc.versionId, versionNo: '3.0' })

    const detail = await getPolicy(db, id['aisyah.rahman'], abc.policyId)
    expect(detail.acknowledgedAt).toEqual(first.acknowledgedAt)
    expect((await getPolicy(db, id['kumar.selvam'], abc.policyId)).acknowledgedAt).toBeNull()
  })

  it('refuses an unknown version id with 404 and bad input with a validation error', async () => {
    expect(await refusal(acknowledgePolicy(db, id['aisyah.rahman'], { versionId: '00000000-0000-4000-8000-000000000000' }))).toBeInstanceOf(NotFoundError)
    expect(await refusal(acknowledgePolicy(db, id['aisyah.rahman'], { versionId: 'x' }))).toBeInstanceOf(ValidationError)
  })

  it('anyone signed in can open the PDF; a missing version or file is 404', async () => {
    const file = await openVersionFile(db, id['siti.aminah'], abc.versionId, store)
    expect(file.bytes).toEqual(pdf('abc v3.0'))
    expect(file.contentType).toBe('application/pdf')
    expect(file.filename).toBe('Anti-Bribery and Corruption Policy v3.0.pdf')
    expect(await refusal(openVersionFile(db, id['siti.aminah'], '00000000-0000-4000-8000-000000000000', store))).toBeInstanceOf(NotFoundError)
    expect(await refusal(openVersionFile(db, id['siti.aminah'], abc.versionId, memoryStore()))).toBeInstanceOf(NotFoundError)
    expect(await refusal(openVersionFile(db, id['farid.hassan'], abc.versionId, store))).toBeInstanceOf(UnauthenticatedError)
  })
})

describe('new versions. Leaves: ABC v3.1 (minor), then v4.0 (needs acknowledging)', () => {
  it('a minor version keeps earlier acknowledgements; staff are asked about the new one only if it needs it', async () => {
    const minor = await publishVersion(
      db,
      id['priya.nair'],
      version({ policyId: abc.policyId, versionNo: '3.1', summary: 'Typo fixes.', requiresAck: false }),
      pdf('3.1'),
      deps(),
    )
    const aisyah = (await listPolicies(db, id['aisyah.rahman'])).find((p) => p.id === abc.policyId)!
    expect(aisyah).toMatchObject({ versionNo: '3.1', versionId: minor.versionId })
    expect(aisyah.acknowledgedAt).not.toBeNull()
    expect((await listPolicies(db, id['kumar.selvam'])).find((p) => p.id === abc.policyId)!.acknowledgedAt).toBeNull()
    // The old version can no longer be acknowledged.
    const err = (await refusal(acknowledgePolicy(db, id['kumar.selvam'], { versionId: abc.versionId }))) as UserError
    expect(err.status).toBe(409)
    // The new one can, and then counts.
    await acknowledgePolicy(db, id['kumar.selvam'], { versionId: minor.versionId })
    expect((await listPolicies(db, id['kumar.selvam'])).find((p) => p.id === abc.policyId)!.acknowledgedAt).not.toBeNull()
  })

  it('a version that needs acknowledging asks everyone again; the detail page lists earlier versions', async () => {
    const major = await publishVersion(db, id['priya.nair'], version({ policyId: abc.policyId, versionNo: '4.0', effectiveFrom: '2027-01-01' }), pdf('4.0'), deps())
    for (const who of ['aisyah.rahman', 'kumar.selvam']) {
      expect((await listPolicies(db, id[who])).find((p) => p.id === abc.policyId)!.acknowledgedAt, who).toBeNull()
    }
    const detail = await getPolicy(db, id['aisyah.rahman'], abc.policyId)
    expect(detail.versionId).toBe(major.versionId)
    expect(detail.history.map((h) => h.versionNo)).toEqual(['3.1', '3.0'])
    await acknowledgePolicy(db, id['aisyah.rahman'], { versionId: major.versionId })
  })
})

describe('who has acknowledged (done when 3)', () => {
  it('compliance sees counts by department and everyone who still needs to, by name', async () => {
    const r = await getAckReport(db, id['priya.nair'], abc.policyId)
    const active = (await owner`select count(*)::int as n from users where active`)[0].n
    expect(r.scope).toBe('all')
    expect(r.policy.versionNo).toBe('4.0')
    expect(r.total).toBe(active)
    expect(r.done).toBe(1)
    expect(r.outstanding).toHaveLength(active - 1)
    expect(r.outstanding!.some((p) => p.name === 'Aisyah Rahman')).toBe(false)
    // Deactivated people are not counted.
    expect(r.outstanding!.some((p) => p.name === 'Farid Hassan')).toBe(false)
    const procurement = r.byDepartment.find((d) => d.department === 'Procurement')!
    expect(procurement).toEqual({ department: 'Procurement', done: 1, total: 2 })
    expect(r.byDepartment.reduce((n, d) => n + d.total, 0)).toBe(active)
  })

  it('top management sees the counts only, with no names', async () => {
    const r = await getAckReport(db, id['weiming.lim'], abc.policyId)
    expect(r.outstanding).toBeNull()
    expect(r.done).toBe(1)
  })

  it('a line manager sees their direct reports only', async () => {
    const r = await getAckReport(db, id['daniel.tan'], abc.policyId)
    expect(r.scope).toBe('team')
    expect(r.total).toBe(3)
    expect(r.done).toBe(1)
    expect(r.outstanding!.map((p) => p.name).sort()).toEqual(['Jason Wong', 'Kumar Selvam'])
  })

  it('staff, investigators and admins get 404', async () => {
    for (const who of ['jason.wong', 'hafiz.ismail', 'siti.aminah']) {
      expect(await refusal(getAckReport(db, id[who], abc.policyId)), who).toBeInstanceOf(NotFoundError)
    }
  })

  it('the management list gives each policy its latest version and rate', async () => {
    const rows = await listPolicyAdmin(db, id['priya.nair'])
    const active = (await owner`select count(*)::int as n from users where active`)[0].n
    expect(rows.map((r) => [r.title, r.versionNo, r.done, r.total, r.coversDeclarations])).toEqual([
      ['Anti-Bribery and Corruption Policy', '4.0', 1, active, false],
      ['Gifts, Hospitality and Donations Procedure', '2.1', 0, active, true],
    ])
  })
})

describe('for declarations (ticket 06)', () => {
  it('finds the gifts procedure version in force on a date, or none before it took effect', async () => {
    expect(await declarationsPolicyInForce(db, '2026-12-04')).toMatchObject({ id: gifts.versionId, versionNo: '2.1' })
    expect(await declarationsPolicyInForce(db, '2026-06-30')).toBeNull()
  })

  it('compares version numbers as numbers', () => {
    expect(compareVersions('2.10', '2.9')).toBe(1)
    expect(compareVersions('3', '3.0')).toBe(0)
    expect(compareVersions('1.2.3', '1.3')).toBe(-1)
  })
})

describe('the upload route (review finding 1)', () => {
  const form = (over: Record<string, string> = {}) => {
    const f = new FormData()
    const fields = { policyId: abc.policyId, versionNo: '4.1', effectiveFrom: '2027-01-01', summary: 'Typo fixes.', ...over }
    for (const [k, v] of Object.entries(fields)) f.set(k, v)
    f.set('file', new Blob([pdf('4.1 via route')], { type: 'application/pdf' }), 'p.pdf')
    return f
  }
  const post = (body: BodyInit) => new Request('http://localhost:3000/api/policies/publish', { method: 'POST', body })

  it('refuses anyone but compliance with 404 before reading a byte of the body', async () => {
    for (const who of ['jason.wong', 'hafiz.ismail', 'siti.aminah']) {
      const request = post(new Blob(['not even a form']))
      expect(await refusal(publishFromRequest(db, id[who], request, deps())), who).toBeInstanceOf(NotFoundError)
      expect(request.bodyUsed, who).toBe(false)
    }
  })

  it('stops reading a body with no Content-Length once it passes the limit', async () => {
    let sent = 0
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += 1024 * 1024
        controller.enqueue(new Uint8Array(1024 * 1024))
      },
    })
    const request = new Request('http://localhost:3000/api/policies/publish', {
      method: 'POST',
      body: endless,
      headers: { 'content-type': 'multipart/form-data; boundary=x' },
      duplex: 'half',
    } as RequestInit)
    expect(request.headers.get('content-length')).toBeNull()
    const err = (await refusal(publishFromRequest(db, id['priya.nair'], request, deps()))) as UserError
    expect(err.message).toMatch(/too large/)
    expect(sent).toBeLessThan(8 * 1024 * 1024)
  })

  it('publishes from a real multipart request', async () => {
    const before = store.files.size
    const r = await publishFromRequest(db, id['priya.nair'], post(form({ requiresAck: 'on' })), deps())
    expect(store.files.size).toBe(before + 1)
    const [v] = await owner`select version_no, requires_ack from policy_versions where id = ${r.versionId}`
    expect(v).toEqual({ version_no: '4.1', requires_ack: true })
  })
})

describe('database guards, for the app and the owner', () => {
  it('versions and acknowledgements cannot be changed or removed, even by the owner', async () => {
    for (const conn of [client, owner]) {
      expect(await attempt(conn, (tx) => tx`update policy_versions set summary = 'x' where id = ${abc.versionId}`)).toBe('42501')
      expect(await attempt(conn, (tx) => tx`delete from acknowledgements where true`)).toBe('42501')
      expect(await attempt(conn, (tx) => tx`update policies set title = 'x' where id = ${abc.policyId}`)).toBe('42501')
    }
    expect(await attempt(owner, (tx) => tx`truncate acknowledgements`)).toBe('42501')
  })

  it('an older version cannot be acknowledged, even straight into the table', async () => {
    expect(
      await attempt(client, (tx) => tx`insert into acknowledgements (user_id, policy_version_id) values (${id['jason.wong']}, ${abc.versionId})`),
    ).toBe('acknowledgements_latest_only')
  })

  it('a version number must go up and its effective date must not go back, even straight into the table', async () => {
    const insert = (no: string, eff: string, ack = true) => (tx: postgres.TransactionSql) =>
      tx`insert into policy_versions (policy_id, version_no, effective_from, summary, requires_ack, file_key, file_sha256, file_bytes, published_by)
         values (${abc.policyId}, ${no}, ${eff}, 's', ${ack}, ${'policy-versions/' + crypto.randomUUID() + '.pdf'}, ${'a'.repeat(64)}, 1, ${id['priya.nair']})`
    // The latest is 4.1 (from the upload route test).
    expect(await attempt(client, insert('3.9', '2027-01-01'))).toBe('policy_versions_number_goes_up')
    // "4.1" and "4.1.0" are the same version (review nit 3).
    expect(await attempt(client, insert('4.1.0', '2027-01-01'))).toBe('policy_versions_number_goes_up')
    expect(await attempt(client, insert('4.2', '2026-12-31'))).toBe('policy_versions_effective_goes_forward')
    expect(await attempt(client, insert('4.2', '2027-01-01', false))).toBe('OK')
  })
})
