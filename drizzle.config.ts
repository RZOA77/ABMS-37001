import { existsSync } from 'node:fs'
import { defineConfig } from 'drizzle-kit'

// Read .env like the npm db:* scripts do, so `npx drizzle-kit ...` sees DATABASE_URL too.
if (existsSync('.env')) process.loadEnvFile('.env')

// Migrations are generated (`npm run db:generate`), reviewed as SQL, then applied
// with `npm run db:migrate`. Never `drizzle-kit push` (ARCHITECTURE.md §1).
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/server/db/schema.ts',
  out: './drizzle',
  casing: 'snake_case',
  strict: true,
  verbose: true,
  dbCredentials: { url: process.env.DATABASE_URL ?? '' },
})
