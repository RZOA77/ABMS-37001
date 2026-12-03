// Fails if schema.ts has changes that no migration covers yet (someone forgot
// `npm run db:generate`). Works on a scratch copy of ./drizzle, so the real folder
// is never touched. The copy sits inside the repo because drizzle-kit only handles
// a relative --out path (it prefixes "./", which breaks absolute paths).
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, readdirSync, rmSync } from 'node:fs'

const out = `.drizzle-check-${process.pid}`
const sqlFiles = () => readdirSync(out).filter((f) => f.endsWith('.sql')).length

function fail(message, detail) {
  console.error(message)
  if (detail) console.error(detail)
  process.exitCode = 1
}

try {
  if (!existsSync('drizzle')) throw new Error('No ./drizzle folder. Run `npm run db:generate` first.')
  cpSync('drizzle', out, { recursive: true })
  const before = sqlFiles()
  const run = spawnSync(
    'npx',
    ['drizzle-kit', 'generate', '--dialect', 'postgresql', '--schema', './src/server/db/schema.ts', '--out', out, '--casing', 'snake_case'],
    { encoding: 'utf8' },
  )
  const output = `${run.stdout}\n${run.stderr}`
  const after = sqlFiles()

  // drizzle-kit can print an error and still exit 0, so check what it said as well.
  if (run.status !== 0 || /\berror\b|ENOENT/i.test(output)) {
    fail('The migration check could not run drizzle-kit.', output.trim())
  } else if (after !== before) {
    fail('schema.ts has changes with no migration. Run `npm run db:generate`, read the SQL, and commit it.')
  } else if (!/No schema changes/i.test(output)) {
    fail('The migration check got an unexpected answer from drizzle-kit.', output.trim())
  } else {
    console.log('Migrations are up to date with schema.ts.')
  }
} catch (err) {
  fail(err instanceof Error ? err.message : String(err))
} finally {
  rmSync(out, { recursive: true, force: true })
}
