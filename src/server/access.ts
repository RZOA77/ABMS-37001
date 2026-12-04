// Who is asking, and may they see this? (brief rule 4, ARCHITECTURE.md §6)
// Every server function starts with requireUser(), then an explicit rule. A failed
// rule throws NotFoundError (404), never "forbidden", so nobody learns a record exists.
import '@tanstack/react-start/server-only'
import { and, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import type { Db } from './db/client'
import { type Role, userRoles, users } from './db/schema'
import { NotFoundError, TwoFactorSetupRequiredError, UnauthenticatedError } from './errors'

export type CurrentUser = {
  id: string
  name: string
  email: string
  departmentId: string
  managerId: string | null
  // Ticket 05: false means this person may only set up two-step sign-in (requireViewer refuses them).
  twoFactorEnabled: boolean
  roles: ReadonlySet<Role>
}

const uuid = z.guid()

// Users loaded here this request. requireUser() trusts these as they are, so a server function
// that already has the viewer (requireViewer()) doesn't load them a second time. Only objects
// this module created are in the set; nothing from a request can be.
const loaded = new WeakSet<CurrentUser>()

/**
 * The person behind `userId`, with only the roles they hold now. Null if the id is not
 * a valid id, nobody has it, or the account is deactivated.
 */
export async function loadCurrentUser(database: Db, userId: unknown): Promise<CurrentUser | null> {
  const id = uuid.safeParse(userId)
  if (!id.success) return null
  const [user] = await database
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      departmentId: users.departmentId,
      managerId: users.managerId,
      twoFactorEnabled: users.twoFactorEnabled,
    })
    .from(users)
    .where(and(eq(users.id, id.data), eq(users.active, true)))
  if (!user) return null
  const roles = await database
    .select({ role: userRoles.role })
    .from(userRoles)
    .where(and(eq(userRoles.userId, user.id), isNull(userRoles.revokedAt)))
  const current: CurrentUser = { ...user, roles: new Set(roles.map((r) => r.role)) }
  loaded.add(current)
  return current
}

/**
 * The acting person, from a user id or from the viewer requireViewer() already loaded for this
 * request. No user, or a deactivated one, means sign in again.
 */
export async function requireUser(database: Db, who: unknown): Promise<CurrentUser> {
  if (typeof who === 'object' && who !== null && loaded.has(who as CurrentUser)) return who as CurrentUser
  const user = await loadCurrentUser(database, who)
  if (!user) throw new UnauthenticatedError()
  return user
}

/**
 * Ticket 05: everyone must have two-step sign-in on. Until then, a signed-in person may only
 * set it up (requireViewerForSetup); everything else refuses them.
 */
export function requireTwoFactorOn(user: CurrentUser): CurrentUser {
  if (!user.twoFactorEnabled) throw new TwoFactorSetupRequiredError()
  return user
}

export function hasRole(user: CurrentUser, ...roles: Role[]) {
  return roles.some((r) => user.roles.has(r))
}

/** Holds at least one of `roles`, or the request is answered as if nothing were there. */
export function requireRole(user: CurrentUser, ...roles: Role[]): void {
  if (!hasRole(user, ...roles)) throw new NotFoundError()
}

/** For ownership rules: `notFoundUnless(row.declarantId === user.id || ...)`. */
export function notFoundUnless(allowed: boolean): asserts allowed {
  if (!allowed) throw new NotFoundError()
}

/** Parse a record id from the request; a malformed id is just another missing record. */
export function parseId(value: unknown): string {
  const id = uuid.safeParse(value)
  if (!id.success) throw new NotFoundError()
  return id.data
}
