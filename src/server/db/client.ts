// The one place the app opens a database connection (security checklist item 11:
// only server code touches the DB). Import `db()` from server functions and routes only.
import '@tanstack/react-start/server-only'
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import { serverEnv } from '../env'
import * as schema from './schema'

export type Db = PostgresJsDatabase<typeof schema>

let client: ReturnType<typeof postgres> | undefined
let database: Db | undefined

export function db(): Db {
  if (!database) {
    client = postgres(serverEnv().DATABASE_URL, {
      // Serverless functions each hold their own small pool; Neon's pooler does the rest.
      max: 3,
      idle_timeout: 20,
      connect_timeout: 10,
      // Neon's pooled endpoint runs PgBouncer in transaction mode, which can't
      // keep named prepared statements between transactions.
      prepare: false,
    })
    database = drizzle(client, { schema, casing: 'snake_case' })
  }
  return database
}

/** Close the pool. Used by scripts and tests so the process can exit. */
export async function closeDb() {
  await client?.end({ timeout: 5 })
  client = undefined
  database = undefined
}
