// Load the sample people from the mockups. Run: ABMS_ALLOW_SEED=1 npm run db:seed
// Safe to run more than once: existing departments, users and roles are left as they are.
// Refuses to run on Vercel production, and without ABMS_ALLOW_SEED=1, so it can't be
// pointed at real data by accident.
import { drizzle } from 'drizzle-orm/postgres-js'
import { inArray, sql as dsql } from 'drizzle-orm'
import postgres from 'postgres'
import * as schema from '../src/server/db/schema'
import { seedDepartments, seedUsers } from '../src/server/db/seed-data'

const { departments, users, userRoles } = schema

export function seedRefusal(env: NodeJS.ProcessEnv): string | null {
  if (env.VERCEL_ENV === 'production' || env.NODE_ENV === 'production') {
    return 'Refusing to seed: this looks like production.'
  }
  if (env.ABMS_ALLOW_SEED !== '1') {
    return 'Refusing to seed: set ABMS_ALLOW_SEED=1 to confirm this is a development or preview database.'
  }
  return null
}

export async function seed(url: string) {
  const client = postgres(url, { max: 1, prepare: false, onnotice: () => {} })
  const db = drizzle(client, { schema, casing: 'snake_case' })
  try {
    await db.transaction(async (tx) => {
      await tx
        .insert(departments)
        .values(seedDepartments.map((name) => ({ name })))
        .onConflictDoNothing()
      const deptRows = await tx.select().from(departments)
      const deptId = new Map(deptRows.map((r) => [r.name.toLowerCase(), r.id]))

      // Pass 1: people, without managers (a manager may not exist yet).
      await tx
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

      const emails = seedUsers.map((u) => u.email)
      const userRows = await tx.select({ id: users.id, email: users.email }).from(users).where(inArray(users.email, emails))
      const userId = new Map(userRows.map((r) => [r.email, r.id]))

      // Pass 2: line managers, only where none is set, so a re-run never overwrites a change.
      for (const u of seedUsers) {
        if (!u.manager) continue
        const managerId = userId.get(u.manager)
        if (!managerId) throw new Error(`Unknown manager in seed data: ${u.manager}`)
        await tx
          .update(users)
          .set({ managerId })
          .where(dsql`${users.email} = ${u.email} AND ${users.managerId} IS NULL`)
      }

      await tx
        .insert(userRoles)
        .values(seedUsers.flatMap((u) => u.roles.map((role) => ({ userId: userId.get(u.email)!, role }))))
        .onConflictDoNothing()
    })
    const [{ count }] = await db.select({ count: dsql<number>`count(*)::int` }).from(users)
    return count
  } finally {
    await client.end({ timeout: 5 })
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const refusal = seedRefusal(process.env)
  const url = process.env.DATABASE_URL
  if (refusal || !url) {
    console.error(refusal ?? 'DATABASE_URL is not set.')
    process.exit(1)
  }
  seed(url)
    .then((count) => console.log(`Seed done. ${count} users in the database.`))
    .catch((err) => {
      console.error('Seed failed:', err instanceof Error ? err.message : err)
      process.exit(1)
    })
}
