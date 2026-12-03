import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { runMigrations } from '../scripts/db-migrate'
import { createTestDatabase } from './helpers/test-db'

let testDb: Awaited<ReturnType<typeof createTestDatabase>>

beforeAll(async () => {
  testDb = await createTestDatabase()
  await runMigrations(testDb.url)
})
afterAll(async () => {
  await testDb?.drop()
})
afterEach(async () => {
  const { closeDb } = await import('../src/server/db/client')
  await closeDb()
  vi.resetModules()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('health check', () => {
  it('reports ok when the database answers', async () => {
    vi.stubEnv('DATABASE_URL', testDb.url)
    const { checkDatabase } = await import('../src/server/health')
    expect(await checkDatabase()).toEqual({ status: 200, body: { status: 'ok' } })
  })

  it('reports unavailable with a reference, and leaks no connection details', async () => {
    const secretUrl = 'postgres://secret_user:secret_pw@127.0.0.1:1/secret_db'
    vi.stubEnv('DATABASE_URL', secretUrl)
    const logged: string[] = []
    vi.spyOn(console, 'error').mockImplementation((...args) => void logged.push(args.join(' ')))
    const { checkDatabase } = await import('../src/server/health')

    const result = await checkDatabase()
    expect(result.status).toBe(503)
    expect(result.body).toMatchObject({ status: 'unavailable', reference: expect.stringMatching(/^[0-9A-F]{8}$/) })

    const everything = JSON.stringify(result) + logged.join('\n')
    for (const secret of ['secret_user', 'secret_pw', 'secret_db']) expect(everything).not.toContain(secret)
    expect(logged.join('\n')).toContain((result.body as { reference: string }).reference)
  })

  it('answers repeat calls from a 5-second cache', async () => {
    vi.stubEnv('DATABASE_URL', testDb.url)
    const { checkDatabase } = await import('../src/server/health')
    const client = await import('../src/server/db/client')
    const spy = vi.spyOn(client, 'db')
    await checkDatabase(1_000)
    await checkDatabase(4_000)
    expect(spy).toHaveBeenCalledTimes(1)
    await checkDatabase(7_000)
    expect(spy).toHaveBeenCalledTimes(2)
  })

  it('refuses to start without DATABASE_URL, naming the variable only', async () => {
    vi.stubEnv('DATABASE_URL', '')
    const { serverEnv } = await import('../src/server/env')
    expect(() => serverEnv()).toThrow(/DATABASE_URL/)
  })
})
