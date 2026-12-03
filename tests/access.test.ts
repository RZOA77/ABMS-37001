// Ticket 02, app side: access helpers, the audit write helper, errors, and the reference
// user functions. Everything runs as a member of `abms_app`, like the deployed app.
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { runMigrations } from '../scripts/db-migrate'
import { seed } from '../scripts/db-seed'
import { loadCurrentUser, requireRole, requireUser } from '../src/server/access'
import { AuditMissingError, audited } from '../src/server/audit'
import type { Db } from '../src/server/db/client'
import * as schema from '../src/server/db/schema'
import { NotFoundError, toErrorResponse, UnauthenticatedError, UserError, ValidationError } from '../src/server/errors'
import { getUserProfile, grantRole, revokeRole } from '../src/server/users'
import { createAppLogin, createTestDatabase } from './helpers/test-db'

let testDb: Awaited<ReturnType<typeof createTestDatabase>>
let appLogin: Awaited<ReturnType<typeof createAppLogin>>
let client: ReturnType<typeof postgres>
let owner: ReturnType<typeof postgres>
let db: Db
const id: Record<string, string> = {}

beforeAll(async () => {
  testDb = await createTestDatabase()
  await runMigrations(testDb.url)
  await seed(testDb.url)
  appLogin = await createAppLogin(testDb.url)
  owner = postgres(testDb.url, { max: 1, onnotice: () => {} })
  client = postgres(appLogin.url, { max: 4, onnotice: () => {} })
  db = drizzle(client, { schema, casing: 'snake_case' })
  for (const r of await owner`select id, email from users`) id[r.email.split('@')[0]] = r.id
})

afterAll(async () => {
  await client?.end()
  await owner?.end()
  await testDb?.drop()
  await appLogin?.drop()
})

const eventsFor = (entityId: string) =>
  owner`select actor_id, entity_type, action, before, after from audit_events where entity_id = ${entityId} order by at`

describe('loadCurrentUser / requireUser', () => {
  it('returns an active person with the roles they hold now', async () => {
    const priya = await loadCurrentUser(db, id['priya.nair'])
    expect(priya?.name).toBe('Priya Nair')
    expect([...priya!.roles].sort()).toEqual(['compliance_officer', 'staff'])
  })

  it('refuses a deactivated person', async () => {
    expect(await loadCurrentUser(db, id['farid.hassan'])).toBeNull()
    await expect(requireUser(db, id['farid.hassan'])).rejects.toBeInstanceOf(UnauthenticatedError)
  })

  it('refuses a missing, malformed or absent id', async () => {
    for (const bad of [crypto.randomUUID(), 'not-a-uuid', undefined, null, 42]) {
      expect(await loadCurrentUser(db, bad)).toBeNull()
    }
  })

  it('drops a revoked role at once', async () => {
    const [row] = await owner`insert into user_roles (user_id, role, granted_by, revoked_at, revoked_by)
      values (${id['nurul.huda']}, 'line_manager', ${id['siti.aminah']}, now(), ${id['siti.aminah']}) returning id`
    expect(row.id).toBeDefined()
    const nurul = await requireUser(db, id['nurul.huda'])
    expect([...nurul.roles]).toEqual(['staff'])
    expect(() => requireRole(nurul, 'line_manager')).toThrow(NotFoundError)
  })
})

describe('audited()', () => {
  it('commits the change and its event together, with the actor', async () => {
    const dept = await audited(db, id['siti.aminah'], async (tx, record) => {
      const [row] = await tx.insert(schema.departments).values({ name: 'Legal' }).returning()
      record({ entityType: 'department', entityId: row.id, action: 'create', after: row })
      return row
    })
    const events = await eventsFor(dept.id)
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ actor_id: id['siti.aminah'], entity_type: 'department', action: 'create' })
    expect(events[0].after).toMatchObject({ name: 'Legal', createdAt: expect.any(String) })
  })

  it('rolls the change back when no event is recorded', async () => {
    await expect(
      audited(db, id['siti.aminah'], async (tx) => {
        await tx.insert(schema.departments).values({ name: 'Unaudited' })
      }),
    ).rejects.toBeInstanceOf(AuditMissingError)
    expect(await owner`select 1 from departments where name = 'Unaudited'`).toHaveLength(0)
  })

  it('rolls the change back when the event is invalid', async () => {
    await expect(
      audited(db, id['siti.aminah'], async (tx, record) => {
        const [row] = await tx.insert(schema.departments).values({ name: 'Bad event' }).returning()
        record({ entityType: 'department', entityId: row.id, action: 'Not Valid', after: row })
      }),
    ).rejects.toThrow()
    expect(await owner`select 1 from departments where name = 'Bad event'`).toHaveLength(0)
  })

  it('rolls the change back when the event insert fails in the database', async () => {
    // A valid-looking event whose actor doesn't exist: the FK fails at insert time.
    await expect(
      audited(db, crypto.randomUUID(), async (tx, record) => {
        const [row] = await tx.insert(schema.departments).values({ name: 'Ghost actor' }).returning()
        record({ entityType: 'department', entityId: row.id, action: 'create', after: row })
      }),
    ).rejects.toThrow()
    expect(await owner`select 1 from departments where name = 'Ghost actor'`).toHaveLength(0)
  })

  it('writes nothing when the work itself fails', async () => {
    await expect(
      audited(db, id['siti.aminah'], async (tx, record) => {
        const [row] = await tx.insert(schema.departments).values({ name: 'Half done' }).returning()
        record({ entityType: 'department', entityId: row.id, action: 'create', after: row })
        throw new Error('boom')
      }),
    ).rejects.toThrow('boom')
    expect(await owner`select 1 from departments where name = 'Half done'`).toHaveLength(0)
  })
})

describe('getUserProfile: who may see whose profile', () => {
  it('everyone sees their own', async () => {
    const p = await getUserProfile(db, id['aisyah.rahman'], id['aisyah.rahman'])
    expect(p).toMatchObject({ name: 'Aisyah Rahman', department: 'Procurement', managerName: 'Daniel Tan' })
    expect(p.roles.map((r) => r.role)).toEqual(['staff'])
  })

  it("staff get 404 for someone else's profile, exactly as for one that doesn't exist", async () => {
    const other = await getUserProfile(db, id['aisyah.rahman'], id['jason.wong']).catch((e) => e)
    const missing = await getUserProfile(db, id['aisyah.rahman'], crypto.randomUUID()).catch((e) => e)
    const garbage = await getUserProfile(db, id['aisyah.rahman'], "' or 1=1 --").catch((e) => e)
    for (const err of [other, missing, garbage]) {
      expect(err).toBeInstanceOf(NotFoundError)
      expect(toErrorResponse(err, 'test')).toEqual({ status: 404, body: { error: 'Not found.' } })
    }
  })

  it('a line manager gets 404 for their own report (the grid gives them their own profile only)', async () => {
    await expect(getUserProfile(db, id['daniel.tan'], id['aisyah.rahman'])).rejects.toBeInstanceOf(NotFoundError)
  })

  it('investigators and top management get 404 too', async () => {
    await expect(getUserProfile(db, id['hafiz.ismail'], id['aisyah.rahman'])).rejects.toBeInstanceOf(NotFoundError)
    await expect(getUserProfile(db, id['weiming.lim'], id['aisyah.rahman'])).rejects.toBeInstanceOf(NotFoundError)
  })

  it('compliance and admin can read anyone, including a deactivated person', async () => {
    expect((await getUserProfile(db, id['priya.nair'], id['jason.wong'])).name).toBe('Jason Wong')
    const farid = await getUserProfile(db, id['siti.aminah'], id['farid.hassan'])
    expect(farid).toMatchObject({ name: 'Farid Hassan', active: false })
  })

  it('a deactivated person can no longer read even their own', async () => {
    await expect(getUserProfile(db, id['farid.hassan'], id['farid.hassan'])).rejects.toBeInstanceOf(UnauthenticatedError)
  })
})

describe('grantRole / revokeRole', () => {
  it('an admin grants a role; the audit event names them', async () => {
    const row = await grantRole(db, id['siti.aminah'], { userId: id['kumar.selvam'], role: 'line_manager' })
    expect(row).toMatchObject({ userId: id['kumar.selvam'], role: 'line_manager', grantedBy: id['siti.aminah'] })
    const events = await eventsFor(row.id)
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ actor_id: id['siti.aminah'], entity_type: 'user_role', action: 'grant', before: null })
  })

  it('an admin cannot grant themselves a role, and nothing is written', async () => {
    const before = await owner`select count(*)::int as n from user_roles`
    const err = await grantRole(db, id['siti.aminah'], { userId: id['siti.aminah'], role: 'compliance_officer' }).catch(
      (e) => e,
    )
    expect(err).toBeInstanceOf(UserError)
    expect(err.message).toMatch(/yourself/)
    expect(await owner`select count(*)::int as n from user_roles`).toEqual(before)
  })

  it('anyone else gets 404, so the action looks like it does not exist', async () => {
    for (const who of ['priya.nair', 'daniel.tan', 'aisyah.rahman']) {
      await expect(grantRole(db, id[who], { userId: id['jason.wong'], role: 'admin' })).rejects.toBeInstanceOf(NotFoundError)
    }
  })

  it('a role already held is a clear 409, not a crash', async () => {
    const err = await grantRole(db, id['siti.aminah'], { userId: id['jason.wong'], role: 'staff' }).catch((e) => e)
    expect(err).toBeInstanceOf(UserError)
    expect(toErrorResponse(err, 'test').status).toBe(409)
  })

  it('refuses a deactivated person, a missing person and malformed input', async () => {
    await expect(grantRole(db, id['siti.aminah'], { userId: id['farid.hassan'], role: 'staff' })).rejects.toBeInstanceOf(
      UserError,
    )
    await expect(grantRole(db, id['siti.aminah'], { userId: crypto.randomUUID(), role: 'staff' })).rejects.toBeInstanceOf(
      NotFoundError,
    )
    const bad = await grantRole(db, id['siti.aminah'], { userId: id['jason.wong'], role: 'superuser' }).catch((e) => e)
    expect(bad).toBeInstanceOf(ValidationError)
    expect(bad.issues).toEqual([{ path: 'role', message: expect.any(String) }])
    expect(JSON.stringify(toErrorResponse(bad, 'test'))).not.toContain('superuser')
  })

  it('an admin revokes a role; the event keeps before and after; a second revoke is a 409', async () => {
    const granted = await grantRole(db, id['siti.aminah'], { userId: id['jason.wong'], role: 'investigator' })
    const revoked = await revokeRole(db, id['siti.aminah'], { userRoleId: granted.id })
    expect(revoked).toMatchObject({ revokedBy: id['siti.aminah'], revokedAt: expect.any(Date) })

    const events = await eventsFor(granted.id)
    expect(events.map((e) => e.action)).toEqual(['grant', 'revoke'])
    expect(events[1].before).toMatchObject({ revokedAt: null })
    expect(events[1].after).toMatchObject({ revokedBy: id['siti.aminah'] })

    const again = await revokeRole(db, id['siti.aminah'], { userRoleId: granted.id }).catch((e) => e)
    expect(again).toBeInstanceOf(UserError)
    expect(toErrorResponse(again, 'test').status).toBe(409)
    expect(await eventsFor(granted.id)).toHaveLength(2)
  })

  it('two admins revoking at once: one revoke, one 409, one event', async () => {
    const granted = await grantRole(db, id['siti.aminah'], { userId: id['nurul.huda'], role: 'investigator' })
    // A second admin, granted by the first (nobody grants themselves).
    await grantRole(db, id['siti.aminah'], { userId: id['ravi.chandran'], role: 'admin' })
    const results = await Promise.allSettled([
      revokeRole(db, id['siti.aminah'], { userRoleId: granted.id }),
      revokeRole(db, id['ravi.chandran'], { userRoleId: granted.id }),
    ])
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    const rejected = results.find((r) => r.status === 'rejected') as PromiseRejectedResult
    expect(rejected.reason).toBeInstanceOf(UserError)
    expect((await eventsFor(granted.id)).map((e) => e.action)).toEqual(['grant', 'revoke'])
  })

  it('only an admin can revoke, and an unknown id is 404', async () => {
    const [staffRole] = await db
      .select({ id: schema.userRoles.id })
      .from(schema.userRoles)
      .where(eq(schema.userRoles.userId, id['jason.wong']))
    await expect(revokeRole(db, id['priya.nair'], { userRoleId: staffRole.id })).rejects.toBeInstanceOf(NotFoundError)
    await expect(revokeRole(db, id['siti.aminah'], { userRoleId: crypto.randomUUID() })).rejects.toBeInstanceOf(
      NotFoundError,
    )
  })

  it('a revoked admin loses admin powers on the next request', async () => {
    const [ravisAdmin] = await owner`select id from user_roles where user_id = ${id['ravi.chandran']} and role = 'admin' and revoked_at is null`
    await revokeRole(db, id['siti.aminah'], { userRoleId: ravisAdmin.id })
    await expect(grantRole(db, id['ravi.chandran'], { userId: id['jason.wong'], role: 'admin' })).rejects.toBeInstanceOf(
      NotFoundError,
    )
  })
})

describe('toErrorResponse', () => {
  it('hides unknown errors behind a reference, and logs no message text', () => {
    const logged: string[] = []
    const spy = vi.spyOn(console, 'error').mockImplementation((...a) => void logged.push(a.join(' ')))
    const err = Object.assign(new Error('duplicate key value (email)=(secret.person@company.com.my)'), {
      code: '23505',
      constraint_name: 'users_email_key',
    })
    const res = toErrorResponse(err, 'users')
    spy.mockRestore()
    expect(res.status).toBe(500)
    expect(res.body).toMatchObject({ reference: expect.stringMatching(/^[0-9A-F]{8}$/) })
    expect(JSON.stringify(res)).not.toContain('secret.person')
    expect(logged).toHaveLength(1)
    expect(logged[0]).toContain((res.body as { reference: string }).reference)
    expect(logged[0]).toContain('code=23505')
    expect(logged[0]).not.toContain('secret.person')
  })

  it('says "please sign in" with 401 for a missing or deactivated user', () => {
    expect(toErrorResponse(new UnauthenticatedError(), 'x')).toEqual({ status: 401, body: { error: 'Please sign in.' } })
  })
})
