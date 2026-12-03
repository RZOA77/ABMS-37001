// Runs the real npm db:* entry points as separate processes, from a copy of the
// project in a folder whose name has a space (the case that used to do nothing).
import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestDatabase } from './helpers/test-db'

const repo = resolve(__dirname, '..')
let dir: string
let testDb: Awaited<ReturnType<typeof createTestDatabase>>

function run(cmd: string, args: string[], env: Record<string, string> = {}) {
  const r = spawnSync(cmd, args, {
    cwd: dir,
    encoding: 'utf8',
    env: { PATH: process.env.PATH!, HOME: process.env.HOME ?? '', ...env },
    timeout: 60_000,
  })
  return { code: r.status, out: `${r.stdout}${r.stderr}` }
}

beforeAll(async () => {
  dir = join(mkdtempSync(join(tmpdir(), 'abms ')), 'my repo')
  for (const p of ['package.json', 'drizzle.config.ts', 'drizzle', 'scripts', 'src/server/db']) {
    cpSync(join(repo, p), join(dir, p), { recursive: true })
  }
  symlinkSync(join(repo, 'node_modules'), join(dir, 'node_modules'))
  testDb = await createTestDatabase()
}, 60_000)

afterAll(async () => {
  await testDb?.drop()
  if (dir) rmSync(resolve(dir, '..'), { recursive: true, force: true })
})

describe('db scripts', () => {
  it('migrate and seed work from a path with spaces, reading DATABASE_URL from .env', () => {
    writeFileSync(join(dir, '.env'), `DATABASE_URL=${testDb.url}\n`)
    const m = run('npm', ['run', '-s', 'db:migrate'])
    expect(m.out).toContain('Migrations applied.')
    expect(m.code).toBe(0)
    const s = run('npm', ['run', '-s', 'db:seed'], { ABMS_ALLOW_SEED: '1' })
    expect(s.out).toContain('Seed done. 12 users')
    expect(s.code).toBe(0)
  })

  it('seed exits with an error, not silently, when not allowed', () => {
    const s = run('npm', ['run', '-s', 'db:seed'])
    expect(s.out).toContain('Refusing to seed')
    expect(s.code).not.toBe(0)
  })

  it('migration check passes when schema and migrations match', () => {
    const c = run('node', ['scripts/check-migrations-current.mjs'])
    expect(c.out).toContain('Migrations are up to date')
    expect(c.code).toBe(0)
  })

  it('migration check fails when schema.ts changed without a migration', () => {
    const schemaPath = join(dir, 'src/server/db/schema.ts')
    const original = readFileSync(schemaPath, 'utf8')
    try {
      writeFileSync(schemaPath, original.replace("email: text('email').notNull(),", "email: text('email').notNull(),\n    phone: text('phone'),"))
      const c = run('node', ['scripts/check-migrations-current.mjs'])
      expect(c.out).toContain('schema.ts has changes with no migration')
      expect(c.code).not.toBe(0)
    } finally {
      writeFileSync(schemaPath, original)
    }
  })
})
