// Apply pending migrations from ./drizzle. Run: npm run db:migrate
// Migrations create tables, roles and grants, so they need the database owner:
// MIGRATION_DATABASE_URL if set, else DATABASE_URL (fine locally, where both are the owner).
// The deployed app's DATABASE_URL is a member of `abms_app` and can't run them.
// Uses its own single connection so it works against Neon's direct or pooled URL.
import { fileURLToPath } from 'node:url'
import { drizzle } from 'drizzle-orm/postgres-js'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import postgres from 'postgres'
import { isMain } from './run-main'

export async function runMigrations(url: string) {
  const sql = postgres(url, { max: 1, prepare: false, onnotice: () => {} })
  try {
    await migrate(drizzle(sql), { migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)) })
  } finally {
    await sql.end({ timeout: 5 })
  }
}

if (isMain(import.meta.url)) {
  const url = process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL
  if (!url) {
    console.error('Neither MIGRATION_DATABASE_URL nor DATABASE_URL is set.')
    process.exit(1)
  }
  runMigrations(url)
    .then(() => console.log('Migrations applied.'))
    .catch((err) => {
      console.error('Migration failed:', err instanceof Error ? err.message : err)
      process.exit(1)
    })
}
