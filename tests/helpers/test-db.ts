// Each test file gets its own empty database, created on the server in
// TEST_DATABASE_URL and dropped afterwards, so tests never touch dev or preview data.
import { randomBytes } from 'node:crypto'
import postgres from 'postgres'

export function adminUrl() {
  const url = process.env.TEST_DATABASE_URL
  if (!url) throw new Error('TEST_DATABASE_URL is not set (a Postgres server the tests may create databases on).')
  return url
}

function withDatabase(url: string, name: string) {
  const u = new URL(url)
  u.pathname = `/${name}`
  return u.toString()
}

export async function createTestDatabase() {
  const name = `abms_test_${randomBytes(4).toString('hex')}`
  const admin = postgres(adminUrl(), { max: 1, onnotice: () => {} })
  await admin.unsafe(`CREATE DATABASE "${name}"`)
  // Test databases count as development, so the seed may run on them.
  await admin.unsafe(`COMMENT ON DATABASE "${name}" IS 'abms.environment=development'`)
  await admin.end()
  const url = withDatabase(adminUrl(), name)
  return {
    url,
    async drop() {
      const a = postgres(adminUrl(), { max: 1, onnotice: () => {} })
      await a.unsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`)
      await a.end()
    },
  }
}

/**
 * A login that is a member of `abms_app`, as each environment sets up by hand, so tests
 * run with the app's real privileges. Roles are server-wide: drop it when done.
 * Call after migrations, which create `abms_app`.
 */
export async function createAppLogin(databaseUrl: string) {
  const name = `abms_app_test_${randomBytes(4).toString('hex')}`
  const password = randomBytes(12).toString('hex')
  const admin = postgres(adminUrl(), { max: 1, onnotice: () => {} })
  await admin.unsafe(`CREATE ROLE "${name}" LOGIN PASSWORD '${password}' IN ROLE abms_app`)
  await admin.end()
  const u = new URL(databaseUrl)
  u.username = name
  u.password = password
  return {
    url: u.toString(),
    async drop() {
      const a = postgres(adminUrl(), { max: 1, onnotice: () => {} })
      await a.unsafe(`DROP ROLE IF EXISTS "${name}"`)
      await a.end()
    },
  }
}
