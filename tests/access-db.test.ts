// Ticket 02, database side: the app role's grants and the triggers that hold even for
// the table owner. The app connects as a member of `abms_app`, so these are the limits
// the running app actually has.
import postgres from 'postgres'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { runMigrations } from '../scripts/db-migrate'
import { seed } from '../scripts/db-seed'
import { createAppLogin, createTestDatabase } from './helpers/test-db'

let testDb: Awaited<ReturnType<typeof createTestDatabase>>
let appLogin: Awaited<ReturnType<typeof createAppLogin>>
let owner: ReturnType<typeof postgres>
let app: ReturnType<typeof postgres>

beforeAll(async () => {
  testDb = await createTestDatabase()
  await runMigrations(testDb.url)
  await seed(testDb.url)
  appLogin = await createAppLogin(testDb.url)
  owner = postgres(testDb.url, { max: 1, onnotice: () => {} })
  app = postgres(appLogin.url, { max: 1, onnotice: () => {} })
})

afterAll(async () => {
  await app?.end()
  await owner?.end()
  await testDb?.drop()
  await appLogin?.drop()
})

/** Run statements in a transaction that always rolls back; return the error code or constraint, or 'OK'. */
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

const INSUFFICIENT_PRIVILEGE = '42501'
const userId = (email: string) => owner`select id from users where email = ${email}`.then((r) => r[0].id as string)

describe('app role grants', () => {
  // The decision for every table. A new table must be added here, with a grant in its
  // migration, or this test fails: nothing is reachable by accident.
  const expected: Record<string, string[]> = {
    audit_events: ['INSERT', 'SELECT'],
    // Ticket 03. UPDATE here is column-level only (tested below), so it doesn't show at table level.
    auth_accounts: ['INSERT', 'SELECT'],
    // The two exceptions to "no DELETE": live secrets, not records (docs/tickets/03-sign-in.md).
    auth_sessions: ['DELETE', 'INSERT', 'SELECT'],
    auth_verifications: ['DELETE', 'INSERT', 'SELECT'],
    rate_limits: ['INSERT', 'SELECT', 'UPDATE'],
    departments: ['INSERT', 'SELECT', 'UPDATE'],
    // Ticket 04: UPDATE on these two is column-level only (tested below).
    user_invites: ['INSERT', 'SELECT'],
    user_roles: ['INSERT', 'SELECT'],
    users: ['INSERT', 'SELECT'],
    // Ticket 05: read and add only; versions and acknowledgements are never changed.
    policies: ['INSERT', 'SELECT'],
    policy_versions: ['INSERT', 'SELECT'],
    acknowledgements: ['INSERT', 'SELECT'],
    // Ticket 06. UPDATE on declarations is column-level only (tested in declarations.test.ts).
    gift_limits: ['INSERT', 'SELECT'],
    declarations: ['INSERT', 'SELECT'],
    attachments: ['INSERT', 'SELECT'],
  }
  const PRIVILEGES = ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']

  it('match the decision for every table; nothing has TRUNCATE, and only the two auth tables DELETE', async () => {
    const tables = await owner`select tablename from pg_tables where schemaname = 'public' order by 1`
    const actual: Record<string, string[]> = {}
    for (const { tablename } of tables) {
      actual[tablename] = []
      for (const p of PRIVILEGES) {
        const [{ ok }] = await owner`select has_table_privilege('abms_app', ${'public.' + tablename}, ${p}) as ok`
        if (ok) actual[tablename].push(p)
      }
      actual[tablename].sort()
    }
    expect(actual).toEqual(expected)
  })

  it('allow updating only the two revoke columns of user_roles', async () => {
    const cols = await owner`
      select attname from pg_attribute
      where attrelid = 'public.user_roles'::regclass and attnum > 0 and not attisdropped
        and has_column_privilege('abms_app', 'public.user_roles', attname, 'UPDATE')
      order by 1`
    expect(cols.map((c) => c.attname)).toEqual(['revoked_at', 'revoked_by'])
  })

  it('allow updating only the password of an auth account, and only the expiry of a session', async () => {
    const updatable = (table: string) => owner`
      select attname from pg_attribute
      where attrelid = ${'public.' + table}::regclass and attnum > 0 and not attisdropped
        and has_column_privilege('abms_app', ${'public.' + table}, attname, 'UPDATE')
      order by 1`.then((r) => r.map((c) => c.attname))
    expect(await updatable('auth_accounts')).toEqual(['password', 'updated_at'])
    expect(await updatable('auth_sessions')).toEqual(['expires_at', 'updated_at'])
    expect(await updatable('auth_verifications')).toEqual([])
  })

  it('refuse moving a password to another person', async () => {
    const jason = await userId('jason.wong@company.com.my')
    expect(await attempt(app, (tx) => tx`update auth_accounts set user_id = ${jason} where false`)).toBe(INSUFFICIENT_PRIVILEGE)
  })

  it('reach nothing outside the public schema, such as the migrations table', async () => {
    expect(await attempt(app, (tx) => tx`select * from drizzle.__drizzle_migrations`)).toBe(INSUFFICIENT_PRIVILEGE)
  })

  it('refuse DELETE on every table but the two auth tables, even a row nothing refers to', async () => {
    for (const table of ['users', 'departments', 'user_roles', 'audit_events', 'auth_accounts', 'rate_limits', 'policies', 'policy_versions', 'acknowledgements', 'gift_limits', 'declarations', 'attachments']) {
      expect(await attempt(app, (tx) => tx`delete from ${tx(table)} where false`), table).toBe(INSUFFICIENT_PRIVILEGE)
    }
  })

  it('refuse TRUNCATE on every table', async () => {
    for (const table of [
      'users', 'departments', 'user_roles', 'audit_events',
      'auth_accounts', 'auth_sessions', 'auth_verifications', 'rate_limits',
      'policies', 'policy_versions', 'acknowledgements', 'gift_limits', 'declarations', 'attachments',
    ]) {
      expect(await attempt(app, (tx) => tx`truncate ${tx(table)} cascade`), table).toBe(INSUFFICIENT_PRIVILEGE)
    }
  })

  it('refuse creating tables in public', async () => {
    expect(await attempt(app, (tx) => tx`create table sneaky (id int)`)).toBe(INSUFFICIENT_PRIVILEGE)
  })

  it('let the app revoke a role, but not change who holds it or which role it is', async () => {
    const jason = await userId('jason.wong@company.com.my')
    const daniel = await userId('daniel.tan@company.com.my')
    const siti = await userId('siti.aminah@company.com.my')
    expect(
      await attempt(app, (tx) => tx`update user_roles set revoked_at = now(), revoked_by = ${siti}
        where user_id = ${daniel} and role = 'line_manager'`),
    ).toBe('OK')
    expect(
      await attempt(app, (tx) => tx`update user_roles set role = 'admin' where user_id = ${jason} and role = 'staff'`),
    ).toBe(INSUFFICIENT_PRIVILEGE)
    expect(
      await attempt(app, (tx) => tx`update user_roles set granted_by = ${siti} where user_id = ${jason}`),
    ).toBe(INSUFFICIENT_PRIVILEGE)
  })
})

describe('audit trail is insert-only, for everyone', () => {
  let eventId: string
  beforeAll(async () => {
    const siti = await userId('siti.aminah@company.com.my')
    const [row] = await app`insert into audit_events (actor_id, entity_type, entity_id, action, after)
      values (${siti}, 'user', ${siti}, 'test_event', '{"a":1}') returning id`
    eventId = row.id
  })

  it('the app can add and read events', async () => {
    const rows = await app`select action from audit_events where id = ${eventId}`
    expect(rows[0].action).toBe('test_event')
  })

  it('the app cannot edit or delete one', async () => {
    expect(await attempt(app, (tx) => tx`update audit_events set action = 'x' where id = ${eventId}`)).toBe(
      INSUFFICIENT_PRIVILEGE,
    )
    expect(await attempt(app, (tx) => tx`delete from audit_events where id = ${eventId}`)).toBe(INSUFFICIENT_PRIVILEGE)
  })

  it('the table owner cannot edit, delete or truncate either', async () => {
    expect(await attempt(owner, (tx) => tx`update audit_events set action = 'x' where id = ${eventId}`)).toBe(
      INSUFFICIENT_PRIVILEGE,
    )
    expect(await attempt(owner, (tx) => tx`delete from audit_events where id = ${eventId}`)).toBe(INSUFFICIENT_PRIVILEGE)
    expect(await attempt(owner, (tx) => tx`truncate audit_events`)).toBe(INSUFFICIENT_PRIVILEGE)
  })

  it('rejects malformed events', async () => {
    const siti = await userId('siti.aminah@company.com.my')
    expect(
      await attempt(owner, (tx) => tx`insert into audit_events (entity_type, entity_id, action, after)
        values ('User Role', ${siti}, 'grant', '{}')`),
    ).toBe('audit_events_entity_type_shape')
    expect(
      await attempt(owner, (tx) => tx`insert into audit_events (entity_type, entity_id, action) values ('user', ${siti}, 'grant')`),
    ).toBe('audit_events_has_state')
  })
})

describe('role history', () => {
  it('nobody can grant a role to themselves', async () => {
    const siti = await userId('siti.aminah@company.com.my')
    expect(
      await attempt(owner, (tx) => tx`insert into user_roles (user_id, role, granted_by) values (${siti}, 'compliance_officer', ${siti})`),
    ).toBe('user_roles_not_self_granted')
  })

  it('the app must name a grantor; only setup (the table owner) may leave it empty', async () => {
    const jason = await userId('jason.wong@company.com.my')
    expect(await attempt(app, (tx) => tx`insert into user_roles (user_id, role) values (${jason}, 'admin')`)).toBe(
      'user_roles_granted_by_required',
    )
    expect(await attempt(owner, (tx) => tx`insert into user_roles (user_id, role) values (${jason}, 'admin')`)).toBe('OK')
  })

  it('a revoked role cannot be un-revoked or re-dated, even by the owner', async () => {
    const jason = await userId('jason.wong@company.com.my')
    const siti = await userId('siti.aminah@company.com.my')
    const [row] = await owner`insert into user_roles (user_id, role, granted_by, revoked_at, revoked_by)
      values (${jason}, 'investigator', ${siti}, now(), ${siti}) returning id`
    expect(await attempt(owner, (tx) => tx`update user_roles set revoked_at = null, revoked_by = null where id = ${row.id}`)).toBe(
      'user_roles_revoked_is_final',
    )
    expect(await attempt(owner, (tx) => tx`update user_roles set revoked_at = now() + interval '1 day' where id = ${row.id}`)).toBe(
      'user_roles_revoked_is_final',
    )
    expect(await attempt(app, (tx) => tx`update user_roles set revoked_at = null where id = ${row.id}`)).toBe(
      'user_roles_revoked_is_final',
    )
  })

  it('a current grant can only be revoked, not changed, even by the owner', async () => {
    const jason = await userId('jason.wong@company.com.my')
    expect(await attempt(owner, (tx) => tx`update user_roles set role = 'admin' where user_id = ${jason} and role = 'staff'`)).toBe(
      'user_roles_grant_is_final',
    )
    expect(
      await attempt(owner, (tx) => tx`update user_roles set granted_at = granted_at - interval '1 year' where user_id = ${jason}`),
    ).toBe('user_roles_grant_is_final')
  })
})

describe('updated_at', () => {
  it('moves on every update, including raw SQL that does not set it', async () => {
    const [before] = await owner`select updated_at from users where email = 'kumar.selvam@company.com.my'`
    await new Promise((r) => setTimeout(r, 5))
    const [after] = await app`update users set name = 'Kumar Selvam' where email = 'kumar.selvam@company.com.my' returning updated_at`
    expect(after.updated_at.getTime()).toBeGreaterThan(before.updated_at.getTime())
  })

  it('cannot be set backwards by hand', async () => {
    const [row] = await app`update users set updated_at = '2000-01-01' where email = 'kumar.selvam@company.com.my' returning updated_at`
    expect(row.updated_at.getFullYear()).toBeGreaterThan(2000)
  })
})
