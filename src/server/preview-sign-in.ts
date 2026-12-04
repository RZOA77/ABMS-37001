// "Try as…" sign-in for the preview and test site only (ticket 05, decision 5, 4 Dec 2026).
//
// The user asked to skip sign-in on the test site. On a Vercel preview (or local dev) whose
// database is marked as development or preview, the sign-in page lists the sample people from
// the seed; picking one signs in as them with no password. Everywhere else it doesn't exist:
//
//   - Both checks must pass, every request: the deployment is a preview / local dev, AND the
//     database's comment says abms.environment=development or preview (the seed's own guard).
//     Production, an unmarked database, or anything unexpected: the endpoint answers 404 and
//     the page shows no list. It fails closed.
//   - Only the sample people (seed-data emails) who are active, and only those without two-step
//     sign-in on (they sign in with password and code instead).
//   - A normal Better Auth session with the 8-hour cap ("keep me signed in" off), audited as
//     sign_in with method preview_pick, rate-limited like the password sign-in.
import '@tanstack/react-start/server-only'
import { APIError, createAuthEndpoint } from 'better-auth/api'
import { setSessionCookie } from 'better-auth/cookies'
import type { BetterAuthPlugin } from 'better-auth'
import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { Db } from './db/client'
import { userRoles, users } from './db/schema'
import { seedUsers } from './db/seed-data'

export const PREVIEW_PICK_PATH = '/sign-in/preview-pick'

/** Where the deployment runs. From process.env normally; passed in by tests. */
export type DeployEnv = { VERCEL_ENV?: string; NODE_ENV?: string }

const SAMPLE_EMAILS: readonly string[] = seedUsers.map((u) => u.email)

/**
 * A Vercel preview, or local development (`vite dev`, not on Vercel). Never production, and
 * never a build run with NODE_ENV=production off Vercel.
 */
export function previewDeployment(env: DeployEnv): boolean {
  if (env.VERCEL_ENV) return env.VERCEL_ENV === 'preview'
  return env.NODE_ENV === 'development'
}

/** The database says it is development or preview data (the same marker the seed requires). */
export async function databaseMarkedForPreview(database: Db): Promise<boolean> {
  try {
    const [row] = await database.execute<{ comment: string | null }>(
      sql`select shobj_description(oid, 'pg_database') as comment from pg_database where datname = current_database()`,
    )
    const environment = /(?:^|\s)abms\.environment=([a-z]+)(?:\s|$)/.exec(row?.comment ?? '')?.[1]
    return environment === 'development' || environment === 'preview'
  } catch {
    return false
  }
}

export async function previewSignInEnabled(database: Db, env: DeployEnv): Promise<boolean> {
  return previewDeployment(env) && (await databaseMarkedForPreview(database))
}

export type PreviewPerson = { email: string; name: string; roles: string[] }

/** The people the sign-in page offers, or null when preview sign-in is off. */
export async function listPreviewPeople(database: Db, env: DeployEnv): Promise<PreviewPerson[] | null> {
  if (!(await previewSignInEnabled(database, env))) return null
  const people = await database
    .select({ id: users.id, email: users.email, name: users.name })
    .from(users)
    .where(and(inArray(users.email, [...SAMPLE_EMAILS]), eq(users.active, true), eq(users.twoFactorEnabled, false)))
    .orderBy(users.name)
  const roles = people.length
    ? await database
        .select({ userId: userRoles.userId, role: userRoles.role })
        .from(userRoles)
        .where(and(inArray(userRoles.userId, people.map((p) => p.id)), isNull(userRoles.revokedAt)))
    : []
  return people.map((p) => ({
    email: p.email,
    name: p.name,
    roles: roles.filter((r) => r.userId === p.id).map((r) => r.role),
  }))
}

const NOT_FOUND = () => new APIError('NOT_FOUND', { code: 'NOT_FOUND', message: 'Not found.' })

/** The Better Auth endpoint behind the list. Served only through the allow-list in auth.ts. */
export function previewPick(database: Db, env: () => DeployEnv): BetterAuthPlugin {
  return {
    id: 'abms-preview-pick',
    endpoints: {
      previewPick: createAuthEndpoint(
        PREVIEW_PICK_PATH,
        { method: 'POST', body: z.object({ email: z.string().max(254) }) },
        async (ctx) => {
          if (!(await previewSignInEnabled(database, env()))) throw NOT_FOUND()
          const email = ctx.body.email.trim().toLowerCase()
          if (!SAMPLE_EMAILS.includes(email)) throw NOT_FOUND()
          const [person] = await database
            .select({ id: users.id, active: users.active, twoFactorEnabled: users.twoFactorEnabled })
            .from(users)
            .where(eq(users.email, email))
          if (!person?.active) throw NOT_FOUND()
          if (person.twoFactorEnabled) {
            throw new APIError('BAD_REQUEST', {
              code: 'TWO_FACTOR_ON',
              message: 'This person has two-step sign-in on. Sign in with their email, password and code instead.',
            })
          }
          const user = await ctx.context.internalAdapter.findUserById(person.id)
          if (!user) throw NOT_FOUND()
          // dontRememberMe: the session hook in auth.ts caps it at 8 hours and audits it.
          const session = await ctx.context.internalAdapter.createSession(person.id, true)
          await setSessionCookie(ctx, { session, user }, true)
          return ctx.json({ ok: true })
        },
      ),
    },
  } satisfies BetterAuthPlugin
}
