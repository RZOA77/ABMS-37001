// People and roles, server side. The screens arrive in ticket 04; these functions are
// also the reference for how every later feature combines access checks, validation
// and the audit trail.
//
// Roles grid (ARCHITECTURE.md §6), "Users & roles": everyone reads their own profile;
// compliance reads all; admin reads all, grants and revokes.
import '@tanstack/react-start/server-only'
import { and, eq, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import { hasRole, notFoundUnless, parseId, requireRole, requireUser } from './access'
import { audited } from './audit'
import type { Db } from './db/client'
import { departments, ROLES, type Role, userRoles, users } from './db/schema'
import { NotFoundError, parseInput, UserError } from './errors'

export type UserProfile = {
  id: string
  name: string
  email: string
  department: string
  managerName: string | null
  active: boolean
  roles: Array<{ id: string; role: Role; grantedAt: Date }>
}

export async function getUserProfile(database: Db, viewerId: unknown, targetId: unknown): Promise<UserProfile> {
  const viewer = await requireUser(database, viewerId)
  const id = parseId(targetId)
  notFoundUnless(id === viewer.id || hasRole(viewer, 'compliance_officer', 'admin'))

  const [row] = await database
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      department: departments.name,
      managerId: users.managerId,
      active: users.active,
    })
    .from(users)
    .innerJoin(departments, eq(departments.id, users.departmentId))
    .where(eq(users.id, id))
  if (!row) throw new NotFoundError()

  const manager = row.managerId
    ? (await database.select({ name: users.name }).from(users).where(eq(users.id, row.managerId)))[0]
    : undefined
  const roles = await database
    .select({ id: userRoles.id, role: userRoles.role, grantedAt: userRoles.grantedAt })
    .from(userRoles)
    .where(and(eq(userRoles.userId, id), isNull(userRoles.revokedAt)))
    .orderBy(userRoles.grantedAt)

  const { managerId: _, ...profile } = row
  return { ...profile, managerName: manager?.name ?? null, roles }
}

const grantInput = z.object({ userId: z.string().uuid(), role: z.enum(ROLES) })

export async function grantRole(database: Db, actorId: unknown, input: unknown) {
  const actor = await requireUser(database, actorId)
  requireRole(actor, 'admin')
  const { userId, role } = parseInput(grantInput, input)
  // Brief rule 2. The database refuses it too (user_roles_not_self_granted).
  if (userId === actor.id) throw new UserError("You can't grant a role to yourself. Ask another admin.")

  try {
    return await audited(database, actor.id, async (tx, record) => {
      // Locked so a deactivation can't slip in between this check and the grant.
      const [target] = await tx.select({ active: users.active }).from(users).where(eq(users.id, userId)).for('share')
      if (!target) throw new NotFoundError()
      if (!target.active) throw new UserError("This person's account is deactivated.")
      const [row] = await tx.insert(userRoles).values({ userId, role, grantedBy: actor.id }).returning()
      record({ entityType: 'user_role', entityId: row.id, action: 'grant', after: row })
      return row
    })
  } catch (err) {
    if (constraintOf(err) === 'user_roles_one_current_key') throw new UserError('They already hold this role.', 409)
    throw err
  }
}

const revokeInput = z.object({ userRoleId: z.string().uuid() })

export async function revokeRole(database: Db, actorId: unknown, input: unknown) {
  const actor = await requireUser(database, actorId)
  requireRole(actor, 'admin')
  const { userRoleId } = parseInput(revokeInput, input)

  return audited(database, actor.id, async (tx, record) => {
    // Lock the row so two admins revoking at once get one revoke and one clear answer.
    const [before] = await tx.select().from(userRoles).where(eq(userRoles.id, userRoleId)).for('update')
    if (!before) throw new NotFoundError()
    if (before.revokedAt) throw new UserError('This role was already revoked.', 409)
    const [after] = await tx
      .update(userRoles)
      // The database clock, as for granted_at, so app-server clock skew can't break the order check.
      .set({ revokedAt: sql`clock_timestamp()`, revokedBy: actor.id })
      .where(and(eq(userRoles.id, userRoleId), isNull(userRoles.revokedAt)))
      .returning()
    record({ entityType: 'user_role', entityId: after.id, action: 'revoke', before, after })
    return after
  })
}

function constraintOf(err: unknown): string | undefined {
  let e = err as { constraint_name?: unknown; cause?: unknown } | undefined
  // Drizzle wraps driver errors; the Postgres detail is on `cause`.
  for (let i = 0; e && i < 3; i++, e = e.cause as typeof e) {
    if (typeof e.constraint_name === 'string') return e.constraint_name
  }
  return undefined
}
