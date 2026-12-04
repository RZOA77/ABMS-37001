// Ticket 04: user admin and invites. Runs as a member of `abms_app`, like the deployed app,
// so every test also proves the app's database grants are enough. Tests in this file share
// one database and run in order; each describe notes the state it leaves behind.
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { runMigrations } from '../scripts/db-migrate'
import { seed } from '../scripts/db-seed'
import { createAuth, type Auth } from '../src/server/auth'
import type { Db } from '../src/server/db/client'
import * as schema from '../src/server/db/schema'
import { NotFoundError, UnauthenticatedError, UserError, ValidationError } from '../src/server/errors'
import { memoryMailer } from '../src/server/mail'
import { viewerFromHeaders } from '../src/server/session'
import {
  acceptInvite,
  deactivateUser,
  getInvite,
  getUserDetail,
  getUserFormOptions,
  getUserProfile,
  hashInviteToken,
  INVITE_LINK_FAILED,
  inviteUser,
  listUsers,
  reactivateUser,
  resendInvite,
  revokeRole,
  sendResetLink,
  updateUser,
} from '../src/server/users'
import { createAppLogin, createTestDatabase } from './helpers/test-db'

const BASE = 'http://localhost:3000'
const SECRET = 'test-secret-that-is-at-least-32-characters-long'
const PASSWORD = 'sample password for tests'

let testDb: Awaited<ReturnType<typeof createTestDatabase>>
let appLogin: Awaited<ReturnType<typeof createAppLogin>>
let owner: ReturnType<typeof postgres>
let client: ReturnType<typeof postgres>
let db: Db
let auth: Auth
let mail: ReturnType<typeof memoryMailer>
const id: Record<string, string> = {}
const dept: Record<string, string> = {}

let ipCounter = 0
/** A fresh IP per call, so tests don't share a rate-limit window unless they mean to. */
const req = () => ({ secret: SECRET, ip: `10.0.0.${++ipCounter}` })
const deps = () => ({ mailer: mail.mailer, baseURL: BASE })

beforeAll(async () => {
  testDb = await createTestDatabase()
  await runMigrations(testDb.url)
  await seed(testDb.url, { password: PASSWORD })
  appLogin = await createAppLogin(testDb.url)
  owner = postgres(testDb.url, { max: 1, onnotice: () => {} })
  client = postgres(appLogin.url, { max: 4, onnotice: () => {} })
  db = drizzle(client, { schema, casing: 'snake_case' })
  mail = memoryMailer()
  auth = createAuth({ database: db, secret: SECRET, baseURL: BASE, mailer: mail.mailer })
  for (const r of await owner`select id, email from users`) id[r.email.split('@')[0]] = r.id
  for (const r of await owner`select id, name from departments`) dept[r.name] = r.id
})

afterAll(async () => {
  await client?.end()
  await owner?.end()
  await testDb?.drop()
  await appLogin?.drop()
})

const events = (entityId: string) =>
  owner`select actor_id, entity_type, action, before, after from audit_events where entity_id = ${entityId} order by at`
const eventCount = async () => (await owner`select count(*)::int as n from audit_events`)[0].n as number
const currentRoles = async (userId: string) =>
  (await owner`select role from user_roles where user_id = ${userId} and revoked_at is null order by role`).map((r) => r.role as string)

async function refusal(promise: Promise<unknown>) {
  try {
    await promise
  } catch (err) {
    return err
  }
  throw new Error('expected a refusal')
}

/** Form values for someone, as the edit page would send them unchanged. */
async function formOf(userId: string) {
  const [u] = await owner`select name, department_id, manager_id from users where id = ${userId}`
  return { userId, name: u.name as string, departmentId: u.department_id as string, managerId: u.manager_id as string | null, roles: await currentRoles(userId) }
}

async function signIn(email: string, password = PASSWORD) {
  const res = await auth.handler(
    new Request(`${BASE}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: BASE },
      body: JSON.stringify({ email, password }),
    }),
  )
  const cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ')
  return { status: res.status, headers: new Headers({ cookie }) }
}

describe('who may use user admin (done when 1)', () => {
  const someone = () => id['jason.wong']
  const calls: Array<[string, (actor: string) => Promise<unknown>]> = [
    ['listUsers', (a) => listUsers(db, a)],
    ['getUserDetail', (a) => getUserDetail(db, a, someone())],
    ['getUserFormOptions', (a) => getUserFormOptions(db, a)],
    ['updateUser', (a) => updateUser(db, a, { userId: someone(), name: 'X', departmentId: dept.Finance, managerId: null, roles: [] })],
    ['deactivateUser', (a) => deactivateUser(db, a, { userId: someone() })],
    ['reactivateUser', (a) => reactivateUser(db, a, { userId: someone() })],
    ['inviteUser', (a) => inviteUser(db, a, { name: 'X', email: 'x@company.com.my', departmentId: dept.Finance, managerId: null, roles: [] }, deps())],
    ['resendInvite', (a) => resendInvite(db, a, { userId: someone() }, deps())],
    ['sendResetLink', (a) => sendResetLink(db, a, { userId: someone() }, async () => {})],
  ]

  for (const who of ['nurul.huda', 'daniel.tan', 'hafiz.ismail', 'weiming.lim']) {
    it(`${who} gets 404 from every user admin function, and nothing is written`, async () => {
      const before = await eventCount()
      for (const [name, call] of calls) {
        expect(await refusal(call(id[who])), name).toBeInstanceOf(NotFoundError)
      }
      expect(await eventCount()).toBe(before)
      expect(mail.sent).toHaveLength(0)
    })
  }

  it('compliance reads the list and any person, read-only; every change is 404', async () => {
    const rows = await listUsers(db, id['priya.nair'])
    expect(rows.map((r) => r.email)).toContain('jason.wong@company.com.my')
    const detail = await getUserDetail(db, id['priya.nair'], id['jason.wong'])
    expect(detail.canManage).toBe(false)
    // No edit-form choices (the list of everyone active) for a reader.
    expect(detail.options).toBeNull()
    expect((await getUserDetail(db, id['siti.aminah'], id['jason.wong'])).options?.managers.length).toBeGreaterThan(0)
    expect(detail.email).toBe('jason.wong@company.com.my')
    for (const [name, call] of calls.slice(2)) {
      expect(await refusal(call(id['priya.nair'])), name).toBeInstanceOf(NotFoundError)
    }
  })

  it('admin reads the list with each status, and a missing or malformed id is 404', async () => {
    const rows = await listUsers(db, id['siti.aminah'])
    const by = Object.fromEntries(rows.map((r) => [r.email.split('@')[0], r]))
    expect(by['jason.wong']).toMatchObject({ status: 'active', department: 'Finance', managerName: 'Daniel Tan', roles: ['staff'] })
    expect(by['farid.hassan'].status).toBe('deactivated')
    expect(by['siti.aminah'].roles).toEqual(['staff', 'admin'])
    // Only the fields the screen needs.
    expect(Object.keys(by['jason.wong']).sort()).toEqual(['department', 'email', 'id', 'managerName', 'name', 'roles', 'status'])
    expect(await refusal(getUserDetail(db, id['siti.aminah'], '00000000-0000-4000-8000-000000000000'))).toBeInstanceOf(NotFoundError)
    expect(await refusal(getUserDetail(db, id['siti.aminah'], 'not-an-id'))).toBeInstanceOf(NotFoundError)
  })

  it('a deactivated admin is signed out, not shown anything', async () => {
    await owner`insert into user_roles (user_id, role) values (${id['farid.hassan']}, 'admin')`
    expect(await refusal(listUsers(db, id['farid.hassan']))).toBeInstanceOf(UnauthenticatedError)
  })

  it('My profile: everyone reads their own', async () => {
    const me = await getUserProfile(db, id['nurul.huda'], id['nurul.huda'])
    expect(me).toMatchObject({ email: 'nurul.huda@company.com.my', department: 'Business development', managerName: 'Lim Wei Ming' })
  })
})

describe('edit a person (done when 2, 3, 4)', () => {
  it('changes name, department, manager and roles in one save, one event per change', async () => {
    const jason = id['jason.wong']
    const before = await eventCount()
    const result = await updateUser(db, id['siti.aminah'], {
      ...(await formOf(jason)),
      name: '  Jason Wong Wei Jie ',
      departmentId: dept.Procurement,
      managerId: id['ravi.chandran'],
      roles: ['staff', 'line_manager'],
    })
    expect(result).toEqual({ changed: true })
    const [u] = await owner`select name, department_id, manager_id from users where id = ${jason}`
    expect(u).toEqual({ name: 'Jason Wong Wei Jie', department_id: dept.Procurement, manager_id: id['ravi.chandran'] })
    expect(await currentRoles(jason)).toEqual(['staff', 'line_manager'])
    // Three fields and one role: four events, one per change (review finding 2).
    expect(await eventCount()).toBe(before + 4)
    const updates = (await events(jason)).filter((e) => e.action === 'update')
    expect(updates.every((e) => e.actor_id === id['siti.aminah'])).toBe(true)
    expect(updates.map((e) => [e.before, e.after])).toEqual([
      [{ name: 'Jason Wong' }, { name: 'Jason Wong Wei Jie' }],
      [{ departmentId: dept.Finance }, { departmentId: dept.Procurement }],
      [{ managerId: id['daniel.tan'] }, { managerId: id['ravi.chandran'] }],
    ])
  })

  it('saving with nothing changed writes nothing', async () => {
    const before = await eventCount()
    expect(await updateUser(db, id['siti.aminah'], await formOf(id['jason.wong']))).toEqual({ changed: false })
    expect(await eventCount()).toBe(before)
  })

  it('removes a role; staff is always kept, even if left out of the form', async () => {
    const jason = id['jason.wong']
    await updateUser(db, id['siti.aminah'], { ...(await formOf(jason)), roles: [] })
    expect(await currentRoles(jason)).toEqual(['staff'])
  })

  it('staff cannot be revoked directly either, by the app or by the database', async () => {
    const [row] = await owner`select id from user_roles where user_id = ${id['jason.wong']} and role = 'staff' and revoked_at is null`
    const err = await refusal(revokeRole(db, id['siti.aminah'], { userRoleId: row.id }))
    expect(err).toBeInstanceOf(UserError)
    const dbErr = (await refusal(owner`update user_roles set revoked_at = now() where id = ${row.id}`)) as { constraint_name?: string }
    expect(dbErr.constraint_name).toBe('user_roles_staff_kept')
  })

  it('a bad part refuses the whole save: nothing is written', async () => {
    const jason = id['jason.wong']
    const before = await eventCount()
    const err = await refusal(
      updateUser(db, id['siti.aminah'], { ...(await formOf(jason)), name: 'Changed', roles: ['staff', 'investigator'], departmentId: '00000000-0000-4000-8000-000000000000' }),
    )
    expect(err).toBeInstanceOf(UserError)
    expect((await formOf(jason)).name).toBe('Jason Wong Wei Jie')
    expect(await currentRoles(jason)).toEqual(['staff'])
    expect(await eventCount()).toBe(before)
  })

  it('validates input without echoing it', async () => {
    const err = (await refusal(
      updateUser(db, id['siti.aminah'], { userId: id['jason.wong'], name: '   ', departmentId: 'x', managerId: null, roles: ['owner'] }),
    )) as ValidationError
    expect(err).toBeInstanceOf(ValidationError)
    expect(err.issues.map((i) => i.path).sort()).toEqual(['departmentId', 'name', 'roles.0'])
    expect(JSON.stringify(err.issues)).not.toContain('owner')
  })

  it('an admin cannot give themselves a role', async () => {
    const siti = id['siti.aminah']
    const err = (await refusal(updateUser(db, siti, { ...(await formOf(siti)), roles: ['staff', 'admin', 'compliance_officer'] }))) as UserError
    expect(err.message).toMatch(/yourself/)
    expect(await currentRoles(siti)).toEqual(['staff', 'admin'])
  })

  it('refuses a line-manager loop, directly or through others (app)', async () => {
    // Lim Wei Ming manages Daniel, who manages Aisyah. Making Aisyah manage Lim is a loop.
    const lim = id['weiming.lim']
    for (const managerId of [id['daniel.tan'], id['aisyah.rahman']]) {
      const err = (await refusal(updateUser(db, id['siti.aminah'], { ...(await formOf(lim)), managerId }))) as UserError
      expect(err).toBeInstanceOf(UserError)
      expect(err.message).toMatch(/loop/)
    }
    expect((await formOf(lim)).managerId).toBeNull()
  })

  it('refuses a line-manager loop in the database too, and own manager stays the check constraint', async () => {
    const err = (await refusal(owner`update users set manager_id = ${id['aisyah.rahman']} where id = ${id['weiming.lim']}`)) as { constraint_name?: string }
    expect(err.constraint_name).toBe('users_manager_no_loop')
    const own = (await refusal(owner`update users set manager_id = id where id = ${id['weiming.lim']}`)) as { constraint_name?: string }
    expect(own.constraint_name).toBe('users_not_own_manager')
  })

  it('two loop halves at once: one wins, the other is refused', async () => {
    // Nurul and Kumar each try to become the other's manager in parallel.
    const nurul = await formOf(id['nurul.huda'])
    const kumar = await formOf(id['kumar.selvam'])
    const results = await Promise.allSettled([
      updateUser(db, id['siti.aminah'], { ...nurul, managerId: id['kumar.selvam'] }),
      updateUser(db, id['siti.aminah'], { ...kumar, managerId: id['nurul.huda'] }),
    ])
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    const [n] = await owner`select manager_id from users where id = ${id['nurul.huda']}`
    const [k] = await owner`select manager_id from users where id = ${id['kumar.selvam']}`
    expect(n.manager_id === id['kumar.selvam'] && k.manager_id === id['nurul.huda']).toBe(false)
    // Put them back.
    await owner`update users set manager_id = ${nurul.managerId} where id = ${id['nurul.huda']}`
    await owner`update users set manager_id = ${kumar.managerId} where id = ${id['kumar.selvam']}`
  })

  it('refuses a deactivated line manager, and editing a deactivated person', async () => {
    const err = (await refusal(updateUser(db, id['siti.aminah'], { ...(await formOf(id['jason.wong'])), managerId: id['farid.hassan'] }))) as UserError
    expect(err.message).toMatch(/deactivated/)
    const err2 = (await refusal(updateUser(db, id['siti.aminah'], { ...(await formOf(id['farid.hassan'])), name: 'F' }))) as UserError
    expect(err2.message).toMatch(/Reactivate/)
  })
})

describe('the last admin (done when 5)', () => {
  // Siti is the only active admin in the seed (Farid holds it too, but is deactivated).
  it('the only admin cannot revoke their own admin role', async () => {
    const siti = id['siti.aminah']
    const err = (await refusal(updateUser(db, siti, { ...(await formOf(siti)), roles: ['staff'] }))) as UserError
    expect(err.status).toBe(409)
    expect(await currentRoles(siti)).toEqual(['staff', 'admin'])
  })

  it('an admin revoked while their request waits cannot act on the old rights', async () => {
    const siti = id['siti.aminah']
    const ravi = id['ravi.chandran']
    await updateUser(db, siti, { ...(await formOf(ravi)), roles: ['staff', 'line_manager', 'admin'] })
    // Siti's revoke holds the user-admin lock; Ravi's request starts while he is still an
    // admin (nothing committed yet), then waits for the lock.
    const ravisForm = { ...(await formOf(id['kumar.selvam'])), name: 'Kumar S.' }
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    let locked!: () => void
    const isLocked = new Promise<void>((resolve) => (locked = resolve))
    const revoke = owner.begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(hashtextextended('abms.manager_tree', 0))`
      await tx`update user_roles set revoked_at = now(), revoked_by = ${siti} where user_id = ${ravi} and role = 'admin' and revoked_at is null`
      locked()
      await gate
    })
    await isLocked
    const pending = updateUser(db, ravi, ravisForm)
    await new Promise((r) => setTimeout(r, 300))
    release()
    await revoke
    expect(await refusal(pending)).toBeInstanceOf(NotFoundError)
    expect((await formOf(id['kumar.selvam'])).name).toBe('Kumar Selvam')
  })

  it('nobody can deactivate themselves', async () => {
    const err = (await refusal(deactivateUser(db, id['siti.aminah'], { userId: id['siti.aminah'] }))) as UserError
    expect(err.message).toMatch(/your own account/)
  })

  it('the database refuses the last admin going, even for the owner and outside a transaction', async () => {
    const err = (await refusal(owner`update user_roles set revoked_at = now() where user_id = ${id['siti.aminah']} and role = 'admin' and revoked_at is null`)) as { constraint_name?: string }
    expect(err.constraint_name).toBe('abms_last_admin')
    const err2 = (await refusal(owner`update users set active = false, deactivated_at = now() where id = ${id['siti.aminah']}`)) as { constraint_name?: string }
    expect(err2.constraint_name).toBe('abms_last_admin')
    expect(await currentRoles(id['siti.aminah'])).toEqual(['staff', 'admin'])
  })

  it('with two admins, one may go; two removing each other at once leaves exactly one', async () => {
    const siti = id['siti.aminah']
    const nurul = id['nurul.huda']
    await updateUser(db, siti, { ...(await formOf(nurul)), roles: ['staff', 'admin'] })
    const results = await Promise.allSettled([
      updateUser(db, siti, { ...(await formOf(nurul)), roles: ['staff'] }),
      updateUser(db, nurul, { ...(await formOf(siti)), roles: ['staff'] }),
    ])
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    // The loser is either refused as the last admin, or has already lost admin rights (404).
    const loser = results.find((r) => r.status === 'rejected') as PromiseRejectedResult
    expect(loser.reason instanceof UserError || loser.reason instanceof NotFoundError).toBe(true)
    const [{ n }] = await owner`select count(*)::int as n from user_roles r join users u on u.id = r.user_id
      where r.role = 'admin' and r.revoked_at is null and u.active`
    expect(n).toBe(1)
    // Leave Siti as the one admin for the tests below.
    if ((await currentRoles(siti)).includes('admin')) return
    await owner`insert into user_roles (user_id, role) values (${siti}, 'admin')`
    await owner`update user_roles set revoked_at = now() where user_id = ${nurul} and role = 'admin' and revoked_at is null`
  })

  it('deactivating one of two admins at once with the other revoking: one admin remains', async () => {
    const siti = id['siti.aminah']
    const priya = id['priya.nair']
    await updateUser(db, siti, { ...(await formOf(priya)), roles: ['staff', 'compliance_officer', 'admin'] })
    const results = await Promise.allSettled([
      deactivateUser(db, priya, { userId: siti }),
      updateUser(db, siti, { ...(await formOf(priya)), roles: ['staff', 'compliance_officer'] }),
    ])
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    const [{ n }] = await owner`select count(*)::int as n from user_roles r join users u on u.id = r.user_id
      where r.role = 'admin' and r.revoked_at is null and u.active`
    expect(n).toBe(1)
    // Back to Siti as the only active admin.
    const [s] = await owner`select active from users where id = ${siti}`
    if (!s.active) {
      await owner`update users set active = true, deactivated_at = null where id = ${siti}`
      await owner`update user_roles set revoked_at = now() where user_id = ${priya} and role = 'admin' and revoked_at is null`
    }
  })
})

describe('deactivate and reactivate (done when 6)', () => {
  it('ends every session at once, moves direct reports up, cancels invites, audits it all', async () => {
    const daniel = id['daniel.tan']
    const one = await signIn('daniel.tan@company.com.my')
    const two = await signIn('daniel.tan@company.com.my')
    expect(one.status).toBe(200)
    expect(await viewerFromHeaders(db, auth, one.headers)).not.toBeNull()
    const reports = (await owner`select id from users where manager_id = ${daniel} order by id`).map((r) => r.id)
    expect(reports.length).toBeGreaterThan(0)

    const result = await deactivateUser(db, id['siti.aminah'], { userId: daniel })
    expect(result).toEqual({ sessionsEnded: 2, reportsMoved: reports.length, invitesCancelled: 0, approvalsMoved: 0 })

    expect(await viewerFromHeaders(db, auth, one.headers)).toBeNull()
    expect(await viewerFromHeaders(db, auth, two.headers)).toBeNull()
    const [{ n }] = await owner`select count(*)::int as n from auth_sessions where user_id = ${daniel}`
    expect(n).toBe(0)
    for (const r of await owner`select manager_id from users where id = any(${reports})`) {
      expect(r.manager_id).toBe(id['weiming.lim'])
    }
    const deact = (await events(daniel)).find((e) => e.action === 'deactivate')
    expect(deact?.actor_id).toBe(id['siti.aminah'])
    expect(deact?.after).toMatchObject({ active: false, sessionsEnded: 2, reportsMoved: reports.length })
    const moved = await events(reports[0])
    expect(moved.at(-1)).toMatchObject({ action: 'update', before: { managerId: daniel }, after: { managerId: id['weiming.lim'], reason: 'manager_deactivated' } })
  })

  it('sign-in is refused while deactivated; reactivating does not revive the old cookie', async () => {
    const daniel = id['daniel.tan']
    const old = await signIn('daniel.tan@company.com.my')
    expect(old.status).toBe(401)
    expect(await refusal(deactivateUser(db, id['siti.aminah'], { userId: daniel }))).toBeInstanceOf(UserError)

    await reactivateUser(db, id['siti.aminah'], { userId: daniel })
    const [u] = await owner`select active, deactivated_at from users where id = ${daniel}`
    expect(u).toEqual({ active: true, deactivated_at: null })
    expect((await events(daniel)).at(-1)?.action).toBe('reactivate')
    expect(await refusal(reactivateUser(db, id['siti.aminah'], { userId: daniel }))).toBeInstanceOf(UserError)

    const fresh = await signIn('daniel.tan@company.com.my')
    expect(fresh.status).toBe(200)
  })

  it('reactivating ends any session left from a sign-in that raced the deactivation (review finding 1)', async () => {
    const kumar = id['kumar.selvam']
    await deactivateUser(db, id['siti.aminah'], { userId: kumar })
    // What a sign-in racing the deactivation could leave behind: a session row for someone inactive.
    const live = await signIn('jason.wong@company.com.my')
    await owner`update auth_sessions set user_id = ${kumar} where user_id = ${id['jason.wong']}`
    expect(await viewerFromHeaders(db, auth, live.headers)).toBeNull()
    await reactivateUser(db, id['siti.aminah'], { userId: kumar })
    expect(await viewerFromHeaders(db, auth, live.headers)).toBeNull()
    const [{ n }] = await owner`select count(*)::int as n from auth_sessions where user_id = ${kumar}`
    expect(n).toBe(0)
    expect((await events(kumar)).at(-1)).toMatchObject({ action: 'reactivate', after: { active: true, sessionsEnded: 1 } })
  })

  it('a person with no manager: their reports end up with no manager (declarations go to compliance)', async () => {
    // Lim Wei Ming has no manager; deactivating him leaves his reports with none.
    const lim = id['weiming.lim']
    const reports = (await owner`select id from users where manager_id = ${lim}`).map((r) => r.id)
    await deactivateUser(db, id['siti.aminah'], { userId: lim })
    for (const r of await owner`select manager_id from users where id = any(${reports})`) expect(r.manager_id).toBeNull()
    await reactivateUser(db, id['siti.aminah'], { userId: lim })
  })
})

describe('invites (done when 7, 8)', () => {
  const form = (email: string, roles: string[] = []) => ({ name: 'Nur Aina', email, departmentId: dept.Finance, managerId: id['ravi.chandran'], roles })
  const tokenFrom = (text: string) => /token=([A-Za-z0-9_-]+)/.exec(text)?.[1] as string

  it('creates the person with staff + chosen roles, no password, and emails a one-time link', async () => {
    mail.sent.length = 0
    const { userId, emailed } = await inviteUser(db, id['siti.aminah'], form('  Nur.Aina@Company.com.my ', ['investigator']), deps())
    expect(emailed).toBe(true)
    const [u] = await owner`select email, name, manager_id, active from users where id = ${userId}`
    expect(u).toEqual({ email: 'nur.aina@company.com.my', name: 'Nur Aina', manager_id: id['ravi.chandran'], active: true })
    expect(await currentRoles(userId)).toEqual(['staff', 'investigator'])
    const [{ n }] = await owner`select count(*)::int as n from auth_accounts where user_id = ${userId}`
    expect(n).toBe(0)

    expect(mail.sent).toHaveLength(1)
    expect(mail.sent[0].to).toBe('nur.aina@company.com.my')
    const token = tokenFrom(mail.sent[0].text)
    expect(token.length).toBeGreaterThanOrEqual(40)
    // Only the hash is stored.
    const [invite] = await owner`select token_hash, invited_by, expires_at - created_at as ttl from user_invites where user_id = ${userId}`
    expect(invite.token_hash).toBe(hashInviteToken(token))
    expect(invite.token_hash).not.toContain(token)
    expect(invite.invited_by).toBe(id['siti.aminah'])
    expect(invite.ttl).toBe('5 days')
    const dump = JSON.stringify(await owner`select * from audit_events where entity_id = ${userId}`)
    expect(dump).not.toContain(token)
    expect((await events(userId)).map((e) => e.action)).toEqual(['invite'])
    const grants = await owner`select e.actor_id from audit_events e join user_roles r on r.id = e.entity_id
      where r.user_id = ${userId} and e.action = 'grant'`
    expect(grants.map((g) => g.actor_id)).toEqual([id['siti.aminah'], id['siti.aminah']])
    expect((await listUsers(db, id['siti.aminah'])).find((r) => r.id === userId)?.status).toBe('invited')
  })

  it('a duplicate email is a clear 409 and adds nobody', async () => {
    const before = await owner`select count(*)::int as n from users`
    const err = (await refusal(inviteUser(db, id['siti.aminah'], form('NUR.AINA@company.com.my'), deps()))) as UserError
    expect(err.status).toBe(409)
    expect(await owner`select count(*)::int as n from users`).toEqual(before)
  })

  it('accepting sets a password once; the person can then sign in', async () => {
    const token = tokenFrom(mail.sent[0].text)
    expect(await getInvite(db, token, req())).toMatchObject({ email: 'nur.aina@company.com.my', inviter: 'Siti Aminah' })

    const short = await refusal(acceptInvite(db, { token, password: 'too short' }, req()))
    expect(short).toBeInstanceOf(ValidationError)

    await acceptInvite(db, { token, password: 'a long enough password' }, req())
    const userId = (await owner`select id from users where email = 'nur.aina@company.com.my'`)[0].id
    expect((await events(userId)).at(-1)).toMatchObject({ action: 'invite_accepted', actor_id: null })
    expect((await signIn('nur.aina@company.com.my', 'a long enough password')).status).toBe(200)

    const again = (await refusal(acceptInvite(db, { token, password: 'another long password' }, req()))) as UserError
    expect(again.message).toBe(INVITE_LINK_FAILED)
    expect(await getInvite(db, token, req())).toBeNull()
    expect((await signIn('nur.aina@company.com.my', 'another long password')).status).toBe(401)
  })

  it('resend: the older link stops working, the new one works', async () => {
    mail.sent.length = 0
    const { userId } = await inviteUser(db, id['siti.aminah'], form('lee.kah.wai@company.com.my'), deps())
    await resendInvite(db, id['siti.aminah'], { userId }, deps())
    const [first, second] = mail.sent.map((m) => tokenFrom(m.text))
    expect(await getInvite(db, first, req())).toBeNull()
    expect(((await refusal(acceptInvite(db, { token: first, password: 'a long enough password' }, req()))) as Error).message).toBe(INVITE_LINK_FAILED)
    await acceptInvite(db, { token: second, password: 'a long enough password' }, req())
    // Has a password now: no more invites, and a reset link is the way.
    expect(await refusal(resendInvite(db, id['siti.aminah'], { userId }, deps()))).toBeInstanceOf(UserError)
  })

  it('an expired invite is refused', async () => {
    const { userId } = await inviteUser(db, id['siti.aminah'], form('expired.person@company.com.my'), deps())
    const token = 'expired-token-for-tests-0123456789abcdef'
    await owner`update user_invites set cancelled_at = now() where user_id = ${userId} and cancelled_at is null`
    await owner`insert into user_invites (user_id, token_hash, invited_by, created_at, expires_at)
      values (${userId}, ${hashInviteToken(token)}, ${id['siti.aminah']}, now() - interval '6 days', now() - interval '1 day')`
    expect(await getInvite(db, token, req())).toBeNull()
    expect(((await refusal(acceptInvite(db, { token, password: 'a long enough password' }, req()))) as Error).message).toBe(INVITE_LINK_FAILED)
  })

  it('deactivating an invited person cancels the link', async () => {
    mail.sent.length = 0
    const { userId } = await inviteUser(db, id['siti.aminah'], form('leaving.soon@company.com.my'), deps())
    const token = tokenFrom(mail.sent[0].text)
    const result = await deactivateUser(db, id['siti.aminah'], { userId })
    expect(result.invitesCancelled).toBe(1)
    expect(((await refusal(acceptInvite(db, { token, password: 'a long enough password' }, req()))) as Error).message).toBe(INVITE_LINK_FAILED)
  })

  it('an invite for someone deactivated outside the app is refused too', async () => {
    mail.sent.length = 0
    const { userId } = await inviteUser(db, id['siti.aminah'], form('switched.off@company.com.my'), deps())
    const token = tokenFrom(mail.sent[0].text)
    // Not through deactivateUser, so the invite stays open: the account check must still refuse it.
    await owner`update users set active = false, deactivated_at = now() where id = ${userId}`
    expect(await getInvite(db, token, req())).toBeNull()
    expect(((await refusal(acceptInvite(db, { token, password: 'a long enough password' }, req()))) as Error).message).toBe(INVITE_LINK_FAILED)
    const [{ n }] = await owner`select count(*)::int as n from auth_accounts where user_id = ${userId}`
    expect(n).toBe(0)
  })

  it('"Forgot password" sends nothing to someone who has not accepted their invite (review finding 4)', async () => {
    mail.sent.length = 0
    await inviteUser(db, id['siti.aminah'], form('not.yet@company.com.my'), deps())
    mail.sent.length = 0
    const res = await auth.handler(new Request(`${BASE}/api/auth/request-password-reset`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: BASE },
      body: JSON.stringify({ email: 'not.yet@company.com.my' }),
    }))
    expect(res.status).toBe(200)
    expect(mail.sent).toHaveLength(0)
  })

  it('a malformed token gets the same answer as a wrong one', async () => {
    expect(((await refusal(acceptInvite(db, { token: '../../etc', password: 'a long enough password' }, req()))) as Error).message).toBe(INVITE_LINK_FAILED)
    expect(await getInvite(db, 'nope', req())).toBeNull()
  })

  it('links that work cost nothing; links that fail are rate-limited per IP (review finding 3)', async () => {
    const same = { secret: SECRET, ip: '192.0.2.77' }
    mail.sent.length = 0
    await inviteUser(db, id['siti.aminah'], form('busy.office@company.com.my'), deps())
    const good = tokenFrom(mail.sent[0].text)
    for (let i = 0; i < 40; i++) expect(await getInvite(db, good, same)).not.toBeNull()
    for (let i = 0; i < 20; i++) await getInvite(db, 'x'.repeat(43), same)
    const err = (await refusal(getInvite(db, good, same))) as UserError
    expect(err.message).toMatch(/Too many/)
    expect(err.status).toBe(429)
    expect(await refusal(acceptInvite(db, { token: 'x'.repeat(43), password: 'a long enough password' }, same))).toBeInstanceOf(UserError)
    // Counted in the database, under a hash: the IP itself is never stored.
    const [{ n }] = await owner`select count(*)::int as n from rate_limits where key like '%192.0.2.77%'`
    expect(n).toBe(0)
  })
})

describe('password reset link from an admin', () => {
  it('sends through the given sender and is audited', async () => {
    const sent: string[] = []
    await sendResetLink(db, id['siti.aminah'], { userId: id['jason.wong'] }, async (email) => void sent.push(email))
    expect(sent).toEqual(['jason.wong@company.com.my'])
    expect((await events(id['jason.wong'])).at(-1)).toMatchObject({ action: 'password_reset_link_sent', actor_id: id['siti.aminah'] })
  })

  it('a send that fails leaves no "sent" event', async () => {
    const before = await eventCount()
    const err = await refusal(sendResetLink(db, id['siti.aminah'], { userId: id['jason.wong'] }, async () => { throw new UserError('Too many') }))
    expect(err).toBeInstanceOf(UserError)
    expect(await eventCount()).toBe(before)
  })

  it('refuses someone with no password yet, or deactivated', async () => {
    const [invited] = await owner`select id from users where email = 'expired.person@company.com.my'`
    expect(await refusal(sendResetLink(db, id['siti.aminah'], { userId: invited.id }, async () => {}))).toBeInstanceOf(UserError)
    expect(await refusal(sendResetLink(db, id['siti.aminah'], { userId: id['farid.hassan'] }, async () => {}))).toBeInstanceOf(UserError)
  })
})

describe('database grants for ticket 04 (done when 9)', () => {
  const INSUFFICIENT_PRIVILEGE = '42501'
  async function attempt(run: (tx: postgres.TransactionSql) => Promise<unknown>) {
    try {
      await client.begin(async (tx) => {
        await run(tx)
        throw new Error('__rollback__')
      })
    } catch (err) {
      const e = err as { message: string; constraint_name?: string; code?: string }
      return e.message === '__rollback__' ? 'OK' : (e.constraint_name ?? e.code ?? e.message)
    }
  }

  it('the app may update the edited columns of users, but never email or id', async () => {
    const jason = id['jason.wong']
    expect(await attempt((tx) => tx`update users set name = 'J' where id = ${jason}`)).toBe('OK')
    expect(await attempt((tx) => tx`update users set email = 'someone.else@company.com.my' where id = ${jason}`)).toBe(INSUFFICIENT_PRIVILEGE)
    expect(await attempt((tx) => tx`update users set id = gen_random_uuid() where id = ${jason}`)).toBe(INSUFFICIENT_PRIVILEGE)
    expect(await attempt((tx) => tx`update users set created_at = now() where id = ${jason}`)).toBe(INSUFFICIENT_PRIVILEGE)
  })

  it('the app may only close an invite; a closed invite never changes; nothing is deleted', async () => {
    const [open] = await owner`select id from user_invites where accepted_at is null and cancelled_at is null limit 1`
    const [closed] = await owner`select id from user_invites where accepted_at is not null limit 1`
    expect(await attempt((tx) => tx`update user_invites set cancelled_at = now() where id = ${open.id}`)).toBe('OK')
    expect(await attempt((tx) => tx`update user_invites set token_hash = repeat('a', 64) where id = ${open.id}`)).toBe(INSUFFICIENT_PRIVILEGE)
    expect(await attempt((tx) => tx`update user_invites set expires_at = now() + interval '1 year' where id = ${open.id}`)).toBe(INSUFFICIENT_PRIVILEGE)
    expect(await attempt((tx) => tx`update user_invites set accepted_at = null where id = ${closed.id}`)).toBe('user_invites_closed_is_final')
    expect(await attempt((tx) => tx`delete from user_invites where id = ${open.id}`)).toBe(INSUFFICIENT_PRIVILEGE)
    // The owner can't reopen or re-date one either.
    const err = (await refusal(owner`update user_invites set expires_at = now() + interval '1 year' where id = ${open.id}`)) as { constraint_name?: string }
    expect(err.constraint_name).toBe('user_invites_only_close')
  })
})
