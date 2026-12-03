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

/** Run a statement that should fail, inside a rolled-back savepoint; return the constraint it broke. */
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

  it('create the three ticket-01 tables', async () => {
    const rows = await sql`select table_name from information_schema.tables where table_schema = 'public' order by 1`
    expect(rows.map((r) => r.table_name)).toEqual(['departments', 'user_roles', 'users'])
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
      where not exists (select 1 from user_roles r where r.user_id = u.id and r.role = 'staff')`
    expect(n).toBe(0) // everyone holds staff
  })

  it('keeps Farid Hassan deactivated, not deleted', async () => {
    const [farid] = await sql`select active, deactivated_at from users where email = 'farid.hassan@company.com.my'`
    expect(farid.active).toBe(false)
    expect(farid.deactivated_at).not.toBeNull()
  })

  it('can run again without duplicating or overwriting anything', async () => {
    await sql`update users set manager_id = (select id from users where email = 'weiming.lim@company.com.my')
              where email = 'aisyah.rahman@company.com.my'`
    await seed(testDb.url)
    const [{ users, roles }] = await sql`
      select (select count(*)::int from users) as users, (select count(*)::int from user_roles) as roles`
    expect(users).toBe(seedUsers.length)
    expect(roles).toBe(seedUsers.reduce((n, u) => n + u.roles.length, 0))
    const [aisyah] = await sql`
      select m.name from users u join users m on m.id = u.manager_id where u.email = 'aisyah.rahman@company.com.my'`
    expect(aisyah.name).toBe('Lim Wei Ming') // the change made after seeding is kept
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

  it('rejects giving someone the same role twice', async () => {
    expect(
      await violation((tx) => tx`insert into user_roles (user_id, role)
        select id, 'staff' from users where email = 'jason.wong@company.com.my'`),
    ).toBe('user_roles_pkey')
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
