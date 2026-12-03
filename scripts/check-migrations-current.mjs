// Fails if schema.ts has changes that no migration covers yet (someone forgot
// `npm run db:generate`). Works on a temporary copy, so ./drizzle is never touched.
import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const tmp = mkdtempSync(join(tmpdir(), 'abms-migrations-'))
try {
  cpSync('drizzle', tmp, { recursive: true })
  const before = readdirSync(tmp).filter((f) => f.endsWith('.sql')).length
  execFileSync(
    'npx',
    ['drizzle-kit', 'generate', '--dialect', 'postgresql', '--schema', './src/server/db/schema.ts', '--out', tmp, '--casing', 'snake_case'],
    { stdio: 'pipe' },
  )
  const after = readdirSync(tmp).filter((f) => f.endsWith('.sql')).length
  if (after !== before) {
    console.error('schema.ts has changes with no migration. Run `npm run db:generate` and commit the new SQL file.')
    process.exit(1)
  }
  console.log('Migrations are up to date with schema.ts.')
} finally {
  rmSync(tmp, { recursive: true, force: true })
}
