import postgres from 'postgres'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { runMigrations } from '../scripts/db-migrate'
import { seed, seedRefusal } from '../scripts/db-seed'
import { seedDepartments, seedUsers } from '../src/server/db/seed-data'
import { createTestDatabase } from './helpers/test-db'

let testDb: Awaited<ReturnType<typeof createTestDatabase>>
let sql: ReturnType<typeof postgres>

beforeAll(async () => {
  testDb = await createTestDatabase()
  await runMigrations(testDb.url)
  sql = postgres(testDb.url, { max: 1, onnotice: () => {} })
})

afterAll(async () => {
  await sql?.end()
  await testDb?.drop()
})

/** Run a statement that should fail, inside a transaction that is always rolled back; return the constraint it broke. */
async function violation(run: (tx: postgres.TransactionSql) => Promise<unknown>): Promise<string> {
  try {
    await sql.begin(async (tx) => {
      await run(tx)
      throw new Error('__expected_failure_did_not_happen__')
    })
  } catch (err) {
    const e = err as { message: string; constraint_name?: string; code?: string }
    if (e.message === '__expected_failure_did_not_happen__') return 'NO VIOLATION'
    return e.constraint_name ?? e.code ?? e.message
  }
  return 'NO VIOLATION'
}

async function deptId(name = 'Finance') {
  const [row] = await sql`select id from departments where name = ${name}`
  return row.id as string
}

describe('migrations', () => {
  it('apply a second time without error (already applied)', async () => {
    await expect(runMigrations(testDb.url)).resolves.toBeUndefined()
  })

  it('create the tables of tickets 01 to 06', async () => {
    const rows = await sql`select table_name from information_schema.tables where table_schema = 'public' order by 1`
    expect(rows.map((r) => r.table_name)).toEqual([
      'acknowledgements', 'attachments', 'audit_events', 'auth_accounts', 'auth_sessions', 'auth_verifications',
      'declarations', 'departments', 'gift_limits', 'policies', 'policy_versions', 'rate_limits',
      'user_invites', 'user_roles', 'users',
    ])
  })
})

describe('seed', () => {
  it('loads the sample people from the mockups', async () => {
    const count = await seed(testDb.url)
    expect(count).toBe(seedUsers.length)
    const [{ n }] = await sql`select count(*)::int as n from departments`
    expect(n).toBe(seedDepartments.length)
  })

  it('sets reporting lines and roles as in the mockups', async () => {
    const [aisyah] = await sql`
      select m.name as manager from users u join users m on m.id = u.manager_id
      where u.email = 'aisyah.rahman@company.com.my'`
    expect(aisyah.manager).toBe('Daniel Tan')

    const [lim] = await sql`select manager_id from users where email = 'weiming.lim@company.com.my'`
    expect(lim.manager_id).toBeNull()

    const roles = await sql`
      select r.role from user_roles r join users u on u.id = r.user_id
      where u.email = 'priya.nair@company.com.my' order by 1`
    expect(roles.map((r) => r.role)).toEqual(['staff', 'compliance_officer'])

    const [{ n }] = await sql`
      select count(*)::int as n from users u
      where not exists (select 1 from user_roles r where r.user_id = u.id and r.role = 'staff' and r.revoked_at is null)`
    expect(n).toBe(0) // everyone holds staff
  })

  it('keeps Farid Hassan deactivated, not deleted', async () => {
    const [farid] = await sql`select active, deactivated_at from users where email = 'farid.hassan@company.com.my'`
    expect(farid.active).toBe(false)
    expect(farid.deactivated_at).not.toBeNull()
  })

  it('can run again without duplicating or undoing later changes', async () => {
    const lim = sql`(select id from users where email = 'weiming.lim@company.com.my')`
    // Changes made after seeding: a new manager, a cleared manager, a revoked role.
    await sql`update users set manager_id = ${lim} where email = 'aisyah.rahman@company.com.my'`
    await sql`update users set manager_id = null where email = 'kumar.selvam@company.com.my'`
    // Not Siti's admin role: she is the only admin, and the last admin can't be revoked (ticket 04).
    await sql`update user_roles set revoked_at = now(), revoked_by = ${lim}
              where role = 'line_manager' and user_id = (select id from users where email = 'daniel.tan@company.com.my')`

    await seed(testDb.url)

    const [{ users, roles }] = await sql`
      select (select count(*)::int from users) as users, (select count(*)::int from user_roles) as roles`
    expect(users).toBe(seedUsers.length)
    expect(roles).toBe(seedUsers.reduce((n, u) => n + u.roles.length, 0)) // nothing re-added
    const [aisyah] = await sql`
      select m.name from users u join users m on m.id = u.manager_id where u.email = 'aisyah.rahman@company.com.my'`
    expect(aisyah.name).toBe('Lim Wei Ming')
    const [kumar] = await sql`select manager_id from users where email = 'kumar.selvam@company.com.my'`
    expect(kumar.manager_id).toBeNull()
    const current = await sql`
      select 1 from user_roles r join users u on u.id = r.user_id
      where u.email = 'daniel.tan@company.com.my' and r.role = 'line_manager' and r.revoked_at is null`
    expect(current.length).toBe(0)
  })

  it('refuses a database that holds real people', async () => {
    const other = await createTestDatabase()
    try {
      await runMigrations(other.url)
      const o = postgres(other.url, { max: 1, onnotice: () => {} })
      const [d] = await o`insert into departments (name) values ('Finance') returning id`
      await o`insert into users (email, name, department_id) values ('real.person@company.com.my', 'Real Person', ${d.id})`
      await o.end()
      await expect(seed(other.url)).rejects.toThrow(/1 people who are not sample data/)
    } finally {
      await other.drop()
    }
  })

  it('refuses an unmarked database, such as a brand-new empty production one', async () => {
    const other = await createTestDatabase()
    try {
      await runMigrations(other.url)
      const o = postgres(other.url, { max: 1, onnotice: () => {} })
      await o.unsafe(`COMMENT ON DATABASE "${new URL(other.url).pathname.slice(1)}" IS NULL`)
      await o.end()
      await expect(seed(other.url)).rejects.toThrow(/isn't marked as development or preview/)
    } finally {
      await other.drop()
    }
  })

  it('refuses a database marked as production', async () => {
    const other = await createTestDatabase()
    try {
      await runMigrations(other.url)
      const o = postgres(other.url, { max: 1, onnotice: () => {} })
      const dbName = new URL(other.url).pathname.slice(1)
      await o.unsafe(`COMMENT ON DATABASE "${dbName}" IS 'abms.environment=production'`)
      await o.end()
      await expect(seed(other.url)).rejects.toThrow(/marked 'production'/)
      const check = postgres(other.url, { max: 1, onnotice: () => {} })
      const [{ n }] = await check`select count(*)::int as n from users`
      await check.end()
      expect(n).toBe(0)
    } finally {
      await other.drop()
    }
  })

  it('refuses production and needs an explicit opt-in', () => {
    expect(seedRefusal({ ABMS_ALLOW_SEED: '1', VERCEL_ENV: 'production' } as NodeJS.ProcessEnv)).toMatch(/production/)
    expect(seedRefusal({ ABMS_ALLOW_SEED: '1', NODE_ENV: 'production' } as NodeJS.ProcessEnv)).toMatch(/production/)
    expect(seedRefusal({} as NodeJS.ProcessEnv)).toMatch(/ABMS_ALLOW_SEED/)
    expect(seedRefusal({ ABMS_ALLOW_SEED: '1', VERCEL_ENV: 'preview' } as NodeJS.ProcessEnv)).toBeNull()
  })
})

describe('database rules', () => {
  let fin: string
  beforeAll(async () => {
    fin = await deptId()
  })

  it('rejects a second account with the same email', async () => {
    expect(
      await violation((tx) => tx`insert into users (email, name, department_id)
        values ('aisyah.rahman@company.com.my', 'Someone Else', ${fin})`),
    ).toBe('users_email_key')
  })

  it('rejects emails that are not lower-case, so case variants cannot slip past the unique check', async () => {
    expect(
      await violation((tx) => tx`insert into users (email, name, department_id)
        values ('Aisyah.Rahman@company.com.my', 'Aisyah', ${fin})`),
    ).toBe('users_email_lower')
  })

  it('rejects something that is not an email address', async () => {
    expect(
      await violation((tx) => tx`insert into users (email, name, department_id) values ('aisyah', 'Aisyah', ${fin})`),
    ).toBe('users_email_shape')
  })

  it('rejects a blank name', async () => {
    expect(
      await violation((tx) => tx`insert into users (email, name, department_id) values ('x@company.com.my', '  ', ${fin})`),
    ).toBe('users_name_not_blank')
  })

  it('rejects a person being their own line manager', async () => {
    expect(
      await violation((tx) => tx`update users set manager_id = id where email = 'daniel.tan@company.com.my'`),
    ).toBe('users_not_own_manager')
  })

  it('rejects a manager who does not exist', async () => {
    expect(
      await violation((tx) => tx`update users set manager_id = gen_random_uuid() where email = 'daniel.tan@company.com.my'`),
    ).toBe('users_manager_id_users_id_fk')
  })

  it('rejects "deactivated" without a date, and a date on an active account', async () => {
    expect(
      await violation((tx) => tx`update users set active = false where email = 'jason.wong@company.com.my'`),
    ).toBe('users_deactivated_consistent')
    expect(
      await violation((tx) => tx`update users set deactivated_at = now() where email = 'jason.wong@company.com.my'`),
    ).toBe('users_deactivated_consistent')
  })

  it('rejects giving someone a role they already hold', async () => {
    expect(
      await violation((tx) => tx`insert into user_roles (user_id, role)
        select id, 'staff' from users where email = 'jason.wong@company.com.my'`),
    ).toBe('user_roles_one_current_key')
  })

  it('keeps a revoked role on record and allows granting it again', async () => {
    const jason = sql`(select id from users where email = 'jason.wong@company.com.my')`
    const siti = sql`(select id from users where email = 'siti.aminah@company.com.my')`
    await sql.begin(async (tx) => {
      await tx`insert into user_roles (user_id, role, granted_by) values (${jason}, 'line_manager', ${siti})`
      await tx`update user_roles set revoked_at = now(), revoked_by = ${siti}
               where user_id = ${jason} and role = 'line_manager' and revoked_at is null`
      await tx`insert into user_roles (user_id, role, granted_by) values (${jason}, 'line_manager', ${siti})`
      const rows = await tx`select revoked_at from user_roles where user_id = ${jason} and role = 'line_manager' order by granted_at`
      expect(rows.length).toBe(2)
      expect(rows.filter((r) => r.revoked_at === null).length).toBe(1)
      throw new Error('rollback')
    }).catch((e) => {
      if (e.message !== 'rollback') throw e
    })
  })

  it('rejects a revoked-by without a revoke date, and a revoke before the grant', async () => {
    expect(
      await violation((tx) => tx`update user_roles set revoked_by = user_id where role = 'investigator'`),
    ).toBe('user_roles_revoked_by_needs_date')
    expect(
      await violation((tx) => tx`update user_roles set revoked_at = granted_at - interval '1 day' where role = 'investigator'`),
    ).toBe('user_roles_revoked_after_granted')
  })

  it('rejects a role for someone who does not exist', async () => {
    expect(
      await violation((tx) => tx`insert into user_roles (user_id, role) values (gen_random_uuid(), 'staff')`),
    ).toBe('user_roles_user_id_users_id_fk')
  })

  it('rejects a role that does not exist', async () => {
    expect(
      await violation((tx) => tx`insert into user_roles (user_id, role)
        select id, 'superuser' from users where email = 'jason.wong@company.com.my'`),
    ).toBe('22P02') // invalid input value for enum
  })

  it('blocks deleting a person who still has roles or reports', async () => {
    expect(await violation((tx) => tx`delete from users where email = 'daniel.tan@company.com.my'`)).toMatch(/_fk$/)
  })

  it('blocks deleting a department that people belong to', async () => {
    expect(await violation((tx) => tx`delete from departments where name = 'Procurement'`)).toBe(
      'users_department_id_departments_id_fk',
    )
  })

  it('treats department names case-insensitively', async () => {
    expect(await violation((tx) => tx`insert into departments (name) values ('FINANCE')`)).toBe('departments_name_lower_key')
  })
})
