// Apply pending migrations from ./drizzle. Run: npm run db:migrate
// Uses its own single connection so it works against Neon's direct or pooled URL.
import { drizzle } from 'drizzle-orm/postgres-js'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import postgres from 'postgres'

export async function runMigrations(url: string) {
  const sql = postgres(url, { max: 1, prepare: false, onnotice: () => {} })
  try {
    await migrate(drizzle(sql), { migrationsFolder: new URL('../drizzle', import.meta.url).pathname })
  } finally {
    await sql.end({ timeout: 5 })
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const url = process.env.DATABASE_URL
  if (!url) {
    console.error('DATABASE_URL is not set.')
    process.exit(1)
  }
  runMigrations(url)
    .then(() => console.log('Migrations applied.'))
    .catch((err) => {
      console.error('Migration failed:', err instanceof Error ? err.message : err)
      process.exit(1)
    })
}
