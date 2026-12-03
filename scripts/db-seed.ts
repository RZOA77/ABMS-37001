// Load the sample people from the mockups. Run: ABMS_ALLOW_SEED=1 npm run db:seed
//
// Guards, because hard deletes are banned and seeded people could never be removed:
//  1. Needs ABMS_ALLOW_SEED=1.
//  2. Refuses when VERCEL_ENV or NODE_ENV is "production".
//  3. Runs only on a database explicitly marked as development or preview:
//       COMMENT ON DATABASE <db> IS 'abms.environment=development';   -- or preview
//     An unmarked database (a brand-new production one, say) is refused. A database
//     comment is used because Neon doesn't let non-superusers set custom parameters.
//  4. Refuses a database that already holds anyone who isn't a sample person.
//
// Safe to re-run: it only adds sample people who are missing. Managers and roles are set
// only for people added in this run, so later changes (a cleared manager, a revoked role)
// are never undone.
//
// Passwords (ticket 03): with ABMS_SEED_PASSWORD set (12+ characters), every sample person
// who has no password yet gets that one, so the app can be tried locally. A password that
// is already set, by a reset say, is never replaced.
import { hashPassword } from 'better-auth/crypto'
import { drizzle } from 'drizzle-orm/postgres-js'
import { inArray, notInArray, sql as dsql } from 'drizzle-orm'
import postgres from 'postgres'
import * as schema from '../src/server/db/schema'
import { seedDepartments, seedUsers } from '../src/server/db/seed-data'
import { isMain } from './run-main'

const { authAccounts, departments, users, userRoles } = schema

export class SeedRefused extends Error {}

export function seedRefusal(env: NodeJS.ProcessEnv): string | null {
  if (env.VERCEL_ENV === 'production' || env.NODE_ENV === 'production') {
    return 'Refusing to seed: this looks like production.'
  }
  if (env.ABMS_ALLOW_SEED !== '1') {
    return 'Refusing to seed: set ABMS_ALLOW_SEED=1 to confirm this is a development or preview database.'
  }
  return null
}

export async function seed(url: string, options: { password?: string } = {}) {
  if (options.password !== undefined && options.password.length < 12) {
    throw new SeedRefused('Refusing to seed: ABMS_SEED_PASSWORD must be at least 12 characters.')
  }
  const passwordHash = options.password ? await hashPassword(options.password) : undefined
  const client = postgres(url, { max: 1, prepare: false, onnotice: () => {} })
  const db = drizzle(client, { schema, casing: 'snake_case' })
  const emails = seedUsers.map((u) => u.email)
  try {
    await db.transaction(async (tx) => {
      const [{ comment }] = await tx.execute<{ comment: string | null }>(
        dsql`select shobj_description(oid, 'pg_database') as comment from pg_database where datname = current_database()`,
      )
      const environment = /(?:^|\s)abms\.environment=([a-z]+)(?:\s|$)/.exec(comment ?? '')?.[1] ?? null
      if (environment !== 'development' && environment !== 'preview') {
        throw new SeedRefused(
          environment
            ? `Refusing to seed: this database is marked '${environment}', not development or preview.`
            : "Refusing to seed: this database isn't marked as development or preview. Run: COMMENT ON DATABASE <name> IS 'abms.environment=development';",
        )
      }
      const [{ others }] = await tx
        .select({ others: dsql<number>`count(*)::int` })
        .from(users)
        .where(notInArray(users.email, emails))
      if (others > 0) {
        throw new SeedRefused(`Refusing to seed: the database already has ${others} people who are not sample data.`)
      }

      await tx
        .insert(departments)
        .values(seedDepartments.map((name) => ({ name })))
        .onConflictDoNothing()
      const deptRows = await tx.select().from(departments)
      const deptId = new Map(deptRows.map((r) => [r.name.toLowerCase(), r.id]))

      // Pass 1: people who are missing, without managers (a manager may not exist yet).
      const added = await tx
        .insert(users)
        .values(
          seedUsers.map((u) => {
            const departmentId = deptId.get(u.department.toLowerCase())
            if (!departmentId) throw new Error(`Unknown department in seed data: ${u.department}`)
            const active = u.active ?? true
            return {
              email: u.email,
              name: u.name,
              departmentId,
              active,
              deactivatedAt: active ? null : new Date('2026-12-02T08:40:00Z'),
            }
          }),
        )
        .onConflictDoNothing({ target: users.email })
        .returning({ id: users.id, email: users.email })
      if (passwordHash) {
        // Sample people only (guard 4 above means there is nobody else), and only those with no password.
        const people = await tx.select({ id: users.id }).from(users).where(inArray(users.email, emails))
        await tx
          .insert(authAccounts)
          .values(people.map((p) => ({ userId: p.id, providerId: 'credential', accountId: p.id, password: passwordHash })))
          .onConflictDoNothing()
      }
      if (added.length === 0) return

      const all = await tx.select({ id: users.id, email: users.email }).from(users).where(inArray(users.email, emails))
      const userId = new Map(all.map((r) => [r.email, r.id]))
      const addedEmails = new Set(added.map((r) => r.email))
      const newPeople = seedUsers.filter((u) => addedEmails.has(u.email))

      // Pass 2: line managers and roles, for people added in this run only.
      for (const u of newPeople) {
        if (!u.manager) continue
        const managerId = userId.get(u.manager)
        if (!managerId) throw new Error(`Unknown manager in seed data: ${u.manager}`)
        await tx.update(users).set({ managerId }).where(dsql`${users.email} = ${u.email}`)
      }
      await tx.insert(userRoles).values(newPeople.flatMap((u) => u.roles.map((role) => ({ userId: userId.get(u.email)!, role }))))
    })
    const [{ count }] = await db.select({ count: dsql<number>`count(*)::int` }).from(users)
    return count
  } finally {
    await client.end({ timeout: 5 })
  }
}

if (isMain(import.meta.url)) {
  const refusal = seedRefusal(process.env)
  const url = process.env.DATABASE_URL
  if (refusal || !url) {
    console.error(refusal ?? 'DATABASE_URL is not set.')
    process.exit(1)
  }
  seed(url, { password: process.env.ABMS_SEED_PASSWORD || undefined })
    .then((count) => console.log(`Seed done. ${count} users in the database.`))
    .catch((err) => {
      console.error(err instanceof SeedRefused ? err.message : `Seed failed: ${err instanceof Error ? err.message : err}`)
      process.exit(1)
    })
}
