// People and roles, server side (ticket 02 helpers; ticket 04 screens). Also the reference
// for how every later feature combines access checks, validation and the audit trail.
//
// Roles grid (ARCHITECTURE.md §6), "Users & roles": everyone reads their own profile;
// compliance reads all; admin reads all, invites, edits, grants, revokes and deactivates.
//
// Rules held here and, as a backstop, in the database (migration 0007):
//   - everyone keeps `staff` (trigger user_roles_keep_staff)
//   - at least one active admin remains (deferred trigger abms_keep_one_admin)
//   - no line-manager loops (trigger users_manager_no_loop)
// The app takes the same advisory locks as those triggers before it checks, so it can give
// a clear message, and two admins acting at once take turns.
import '@tanstack/react-start/server-only'
import { createHash, randomBytes } from 'node:crypto'
import { hashPassword } from 'better-auth/crypto'
import { and, asc, eq, isNull, max, ne, sql } from 'drizzle-orm'
import { z } from 'zod'
import { type CurrentUser, hasRole, notFoundUnless, parseId, requireRole, requireUser } from './access'
import { audited, type Tx } from './audit'
import type { Db } from './db/client'
import {
  auditEvents,
  authAccounts,
  authSessions,
  departments,
  ROLES,
  type Role,
  type UserRole,
  userInvites,
  userRoles,
  users,
} from './db/schema'
import { movePendingApprovals } from './declarations'
import type { Mailer } from './mail'
import { MIN_PASSWORD_LENGTH } from './auth'
import { hit, LIMITS, rateKey, under } from './rate-limit'
import { constraintOf, NotFoundError, parseInput, UserError } from './errors'

export { constraintOf }

export const INVITE_DAYS = 5
export const INVITE_LINK_FAILED = 'This link has expired or was already used. Ask your administrator to send a new one.'

// ---------------------------------------------------------------------------------------
// Reading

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
  const roles = await currentRoles(database, id)
  const { managerId: _, ...profile } = row
  return { ...profile, managerName: manager?.name ?? null, roles }
}

function currentRoles(database: Db | Tx, userId: string) {
  return database
    .select({ id: userRoles.id, role: userRoles.role, grantedAt: userRoles.grantedAt })
    .from(userRoles)
    .where(and(eq(userRoles.userId, userId), isNull(userRoles.revokedAt)))
    .orderBy(userRoles.grantedAt)
}

/** Admin manages; compliance only reads (roles grid). Everyone else: 404. */
function requireUserReader(viewer: CurrentUser) {
  requireRole(viewer, 'admin', 'compliance_officer')
}

export type UserStatus = 'active' | 'invited' | 'deactivated'

// Invited = active, but no password yet (the invite hasn't been accepted).
// Correlated subqueries name the outer column in full: Drizzle leaves the table name off
// columns in single-table queries, which would bind `id` to the inner table instead.
const hasPassword = sql<boolean>`exists (select 1 from auth_accounts a where a.user_id = "users"."id" and a.provider_id = 'credential')`
const managerName = sql<string | null>`(select m.name from users m where m.id = "users"."manager_id")`

function statusOf(active: boolean, withPassword: boolean): UserStatus {
  return !active ? 'deactivated' : withPassword ? 'active' : 'invited'
}

export type UserListRow = {
  id: string
  name: string
  email: string
  department: string
  managerName: string | null
  roles: Role[]
  status: UserStatus
}

export async function listUsers(database: Db, viewerId: unknown): Promise<UserListRow[]> {
  const viewer = await requireUser(database, viewerId)
  requireUserReader(viewer)
  const rows = await database
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      department: departments.name,
      managerName,
      active: users.active,
      withPassword: hasPassword,
    })
    .from(users)
    .innerJoin(departments, eq(departments.id, users.departmentId))
    .orderBy(asc(users.name))
  const roleRows = await database
    .select({ userId: userRoles.userId, role: userRoles.role })
    .from(userRoles)
    .where(isNull(userRoles.revokedAt))
  const rolesOf = new Map<string, Role[]>()
  for (const r of roleRows) rolesOf.set(r.userId, [...(rolesOf.get(r.userId) ?? []), r.role])
  return rows.map(({ active, withPassword, ...r }) => ({
    ...r,
    roles: ROLES.filter((role) => rolesOf.get(r.id)?.includes(role)),
    status: statusOf(active, withPassword),
  }))
}

export type UserDetail = {
  id: string
  name: string
  email: string
  departmentId: string
  department: string
  managerId: string | null
  managerName: string | null
  roles: Role[]
  status: UserStatus
  lastSignInAt: Date | null
  openInviteExpiresAt: Date | null
  directReports: number
  /** True for an admin: the page shows the forms. Compliance gets the same page read-only. */
  canManage: boolean
  isSelf: boolean
  /** The edit form's choices: admins only, null for compliance. */
  options: UserFormOptions | null
}

export async function getUserDetail(database: Db, viewerId: unknown, targetId: unknown): Promise<UserDetail> {
  const viewer = await requireUser(database, viewerId)
  requireUserReader(viewer)
  const id = parseId(targetId)
  const [row] = await database
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      departmentId: users.departmentId,
      department: departments.name,
      managerId: users.managerId,
      managerName,
      active: users.active,
      withPassword: hasPassword,
    })
    .from(users)
    .innerJoin(departments, eq(departments.id, users.departmentId))
    .where(eq(users.id, id))
  if (!row) throw new NotFoundError()

  const roles = (await currentRoles(database, id)).map((r) => r.role)
  const [lastSignIn] = await database
    .select({ at: max(auditEvents.at) })
    .from(auditEvents)
    .where(and(eq(auditEvents.entityType, 'user'), eq(auditEvents.entityId, id), eq(auditEvents.action, 'sign_in')))
  const [invite] = await database
    .select({ expiresAt: userInvites.expiresAt })
    .from(userInvites)
    .where(and(eq(userInvites.userId, id), isNull(userInvites.acceptedAt), isNull(userInvites.cancelledAt)))
  const [{ reports }] = await database
    .select({ reports: sql<number>`count(*)::int` })
    .from(users)
    .where(and(eq(users.managerId, id), eq(users.active, true)))

  const { active, withPassword, ...rest } = row
  return {
    ...rest,
    roles: ROLES.filter((r) => roles.includes(r)),
    status: statusOf(active, withPassword),
    lastSignInAt: lastSignIn?.at ?? null,
    openInviteExpiresAt: invite?.expiresAt ?? null,
    directReports: reports,
    canManage: hasRole(viewer, 'admin'),
    isSelf: id === viewer.id,
    options: hasRole(viewer, 'admin') ? await formOptions(database) : null,
  }
}

export type UserFormOptions = {
  departments: Array<{ id: string; name: string }>
  managers: Array<{ id: string; name: string }>
}

/** Choices for the invite and edit forms: departments, and active people who can be a line manager. */
export async function getUserFormOptions(database: Db, viewerId: unknown): Promise<UserFormOptions> {
  const viewer = await requireUser(database, viewerId)
  requireRole(viewer, 'admin')
  return formOptions(database)
}

async function formOptions(database: Db): Promise<UserFormOptions> {
  const depts = await database.select({ id: departments.id, name: departments.name }).from(departments).orderBy(asc(departments.name))
  const managers = await database
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(eq(users.active, true))
    .orderBy(asc(users.name))
  return { departments: depts, managers }
}

// ---------------------------------------------------------------------------------------
// Shared checks, inside a transaction

const lockAdmins = (tx: Tx) => tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('abms.admins', 0))`)
const lockManagerTree = (tx: Tx) => tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('abms.manager_tree', 0))`)

/**
 * First thing in every user-admin write: the same two locks the database triggers take, in a
 * fixed order, before any row lock. User-admin writes then run one at a time, so they can't
 * deadlock on each other's rows (two admins revoking each other did, through the foreign-key
 * checks on revoked_by and the audit actor). They are rare; the wait is milliseconds.
 * Advisory locks are re-entrant, so the triggers taking them again is fine.
 */
async function lockUserAdmin(tx: Tx, actorId: string | null) {
  await lockManagerTree(tx)
  await lockAdmins(tx)
  if (actorId === null) return
  // Checked again under the lock: an admin revoked or deactivated while this request waited
  // must not act on the rights they had when it started.
  const [still] = await tx
    .select({ id: userRoles.id })
    .from(userRoles)
    .innerJoin(users, eq(users.id, userRoles.userId))
    .where(and(eq(userRoles.userId, actorId), eq(userRoles.role, 'admin'), isNull(userRoles.revokedAt), eq(users.active, true)))
  if (!still) throw new NotFoundError()
}

const LAST_ADMIN = "At least one active admin must remain. Make someone else an admin first."
const MANAGER_LOOP = 'That would make a loop: this person already manages the chosen line manager, directly or through others.'

/** Under the admins lock: is there an active admin other than `userId`? */
async function anotherActiveAdmin(tx: Tx, userId: string) {
  await lockAdmins(tx)
  const [row] = await tx
    .select({ id: userRoles.userId })
    .from(userRoles)
    .innerJoin(users, eq(users.id, userRoles.userId))
    .where(and(eq(userRoles.role, 'admin'), isNull(userRoles.revokedAt), eq(users.active, true), ne(userRoles.userId, userId)))
    .limit(1)
  return Boolean(row)
}

/** Under the manager-tree lock: refuse a manager who is missing, deactivated, the person, or below them. */
async function checkManager(tx: Tx, userId: string | null, managerId: string) {
  const [manager] = await tx.select({ active: users.active }).from(users).where(eq(users.id, managerId)).for('share')
  if (!manager) throw new UserError('Choose a line manager from the list.')
  if (!manager.active) throw new UserError('That line manager is deactivated. Choose someone else.')
  if (userId === null) return
  if (managerId === userId) throw new UserError("Someone can't be their own line manager.")
  await lockManagerTree(tx)
  const rows = await tx.execute<{ loops: boolean }>(sql`
    with recursive chain(id) as (
      select ${managerId}::uuid
      union
      select u.manager_id from users u join chain c on u.id = c.id where u.manager_id is not null
    )
    select exists (select 1 from chain where id = ${userId}::uuid) as loops`)
  if (rows[0]?.loops) throw new UserError(MANAGER_LOOP)
}

async function checkDepartment(tx: Tx, departmentId: string) {
  const [dept] = await tx.select({ id: departments.id }).from(departments).where(eq(departments.id, departmentId))
  if (!dept) throw new UserError('Choose a department from the list.')
}

type RecordFn = Parameters<Parameters<typeof audited>[2]>[1]

async function grantInTx(tx: Tx, record: RecordFn, actor: CurrentUser, userId: string, role: Role) {
  // Brief rule 2. The database refuses it too (user_roles_not_self_granted).
  if (userId === actor.id) throw new UserError("You can't grant a role to yourself. Ask another admin.")
  const [row] = await tx.insert(userRoles).values({ userId, role, grantedBy: actor.id }).returning()
  record({ entityType: 'user_role', entityId: row.id, action: 'grant', after: row })
  return row
}

async function revokeInTx(tx: Tx, record: RecordFn, actor: CurrentUser, before: UserRole) {
  if (before.revokedAt) throw new UserError('This role was already revoked.', 409)
  if (before.role === 'staff') throw new UserError('Everyone keeps the Staff role. Deactivate the person instead.')
  if (before.role === 'admin' && !(await anotherActiveAdmin(tx, before.userId))) throw new UserError(LAST_ADMIN, 409)
  const [after] = await tx
    .update(userRoles)
    // The database clock, as for granted_at, so app-server clock skew can't break the order check.
    .set({ revokedAt: sql`clock_timestamp()`, revokedBy: actor.id })
    .where(and(eq(userRoles.id, before.id), isNull(userRoles.revokedAt)))
    .returning()
  record({ entityType: 'user_role', entityId: after.id, action: 'revoke', before, after })
  return after
}

/** Postgres errors that mean "the rules said no", turned into messages people can act on. */
function friendly(err: unknown): never {
  switch (constraintOf(err)) {
    case 'user_roles_one_current_key':
      throw new UserError('They already hold this role.', 409)
    case 'abms_last_admin':
      throw new UserError(LAST_ADMIN, 409)
    case 'users_manager_no_loop':
      throw new UserError(MANAGER_LOOP)
    case 'users_email_shape':
      throw new UserError('Enter a work email such as name@company.com.my.')
    case 'users_email_key':
      throw new UserError('Someone with this email already has an account.', 409)
    case 'user_roles_staff_kept':
      throw new UserError('Everyone keeps the Staff role. Deactivate the person instead.')
  }
  throw err
}

// ---------------------------------------------------------------------------------------
// Ticket 02 helpers, kept for single grants and revokes

const grantInput = z.object({ userId: z.guid(), role: z.enum(ROLES) })

export async function grantRole(database: Db, actorId: unknown, input: unknown) {
  const actor = await requireUser(database, actorId)
  requireRole(actor, 'admin')
  const { userId, role } = parseInput(grantInput, input)
  if (userId === actor.id) throw new UserError("You can't grant a role to yourself. Ask another admin.")
  try {
    return await audited(database, actor.id, async (tx, record) => {
      await lockUserAdmin(tx, actor.id)
      // Locked so a deactivation can't slip in between this check and the grant.
      const [target] = await tx.select({ active: users.active }).from(users).where(eq(users.id, userId)).for('share')
      if (!target) throw new NotFoundError()
      if (!target.active) throw new UserError("This person's account is deactivated.")
      return grantInTx(tx, record, actor, userId, role)
    })
  } catch (err) {
    friendly(err)
  }
}

const revokeInput = z.object({ userRoleId: z.guid() })

export async function revokeRole(database: Db, actorId: unknown, input: unknown) {
  const actor = await requireUser(database, actorId)
  requireRole(actor, 'admin')
  const { userRoleId } = parseInput(revokeInput, input)
  try {
    return await audited(database, actor.id, async (tx, record) => {
      await lockUserAdmin(tx, actor.id)
      // Lock the row so two admins revoking at once get one revoke and one clear answer.
      const [before] = await tx.select().from(userRoles).where(eq(userRoles.id, userRoleId)).for('update')
      if (!before) throw new NotFoundError()
      return revokeInTx(tx, record, actor, before)
    })
  } catch (err) {
    friendly(err)
  }
}

// ---------------------------------------------------------------------------------------
// Edit: name, department, line manager and roles in one save

const name = z.string().trim().min(1, 'Enter their full name.').max(200, 'At most 200 characters.')
const roleList = z
  .array(z.enum(ROLES))
  .max(ROLES.length)
  .transform((roles) => [...new Set<Role>(['staff', ...roles])])

const updateInput = z.object({
  userId: z.guid(),
  name,
  departmentId: z.guid('Choose a department from the list.'),
  managerId: z.guid('Choose a line manager from the list.').nullable(),
  roles: roleList,
})

class NothingChanged extends Error {}

export async function updateUser(database: Db, actorId: unknown, input: unknown): Promise<{ changed: boolean }> {
  const actor = await requireUser(database, actorId)
  requireRole(actor, 'admin')
  const data = parseInput(updateInput, input)
  try {
    await audited(database, actor.id, async (tx, record) => {
      await lockUserAdmin(tx, actor.id)
      const [before] = await tx
        .select({ id: users.id, name: users.name, departmentId: users.departmentId, managerId: users.managerId, active: users.active })
        .from(users)
        .where(eq(users.id, data.userId))
        .for('no key update')
      if (!before) throw new NotFoundError()
      if (!before.active) throw new UserError('This account is deactivated. Reactivate it before making changes.')

      const changes: Partial<typeof before> = {}
      if (data.name !== before.name) changes.name = data.name
      if (data.departmentId !== before.departmentId) {
        await checkDepartment(tx, data.departmentId)
        changes.departmentId = data.departmentId
      }
      if (data.managerId !== before.managerId) {
        if (data.managerId) await checkManager(tx, data.userId, data.managerId)
        changes.managerId = data.managerId
      }
      if (Object.keys(changes).length > 0) {
        const [after] = await tx
          .update(users)
          .set(changes)
          .where(eq(users.id, data.userId))
          .returning({ name: users.name, departmentId: users.departmentId, managerId: users.managerId })
        // One event per field changed (review finding 2), so the trail can be read as
        // "who changed this person's manager, and when" without diffing.
        for (const k of Object.keys(changes) as Array<keyof typeof after>) {
          record({ entityType: 'user', entityId: data.userId, action: 'update', before: { [k]: before[k] }, after: { [k]: after[k] } })
        }
      }

      const held = await tx
        .select()
        .from(userRoles)
        .where(and(eq(userRoles.userId, data.userId), isNull(userRoles.revokedAt)))
        .for('update')
      const heldRoles = new Set(held.map((r) => r.role))
      for (const role of data.roles) {
        if (!heldRoles.has(role)) await grantInTx(tx, record, actor, data.userId, role)
      }
      for (const row of held) {
        if (!data.roles.includes(row.role)) await revokeInTx(tx, record, actor, row)
      }
      if (Object.keys(changes).length === 0 && data.roles.length === heldRoles.size && data.roles.every((r) => heldRoles.has(r))) {
        throw new NothingChanged()
      }
    })
    return { changed: true }
  } catch (err) {
    if (err instanceof NothingChanged) return { changed: false }
    friendly(err)
  }
}

// ---------------------------------------------------------------------------------------
// Deactivate and reactivate

const userIdInput = z.object({ userId: z.guid() })

export type DeactivateResult = { sessionsEnded: number; reportsMoved: number; invitesCancelled: number; approvalsMoved: number }

/**
 * Stops sign-in at once: the person's sessions are deleted (ticket 03 carry-forward), so an
 * old cookie stays dead even after a reactivation. Open invites are cancelled. Their direct
 * reports move to the person's own line manager (or none: declarations go to compliance).
 */
export async function deactivateUser(database: Db, actorId: unknown, input: unknown): Promise<DeactivateResult> {
  const actor = await requireUser(database, actorId)
  requireRole(actor, 'admin')
  const { userId } = parseInput(userIdInput, input)
  if (userId === actor.id) throw new UserError("You can't deactivate your own account. Ask another admin.")
  try {
    return await audited(database, actor.id, async (tx, record) => {
      // Also stops anyone choosing this person as a manager while they are being deactivated.
      await lockUserAdmin(tx, actor.id)
      const [before] = await tx
        .select({ id: users.id, active: users.active, managerId: users.managerId })
        .from(users)
        .where(eq(users.id, userId))
        .for('no key update')
      if (!before) throw new NotFoundError()
      if (!before.active) throw new UserError('This account is already deactivated.', 409)
      const [isAdmin] = await tx
        .select({ id: userRoles.id })
        .from(userRoles)
        .where(and(eq(userRoles.userId, userId), eq(userRoles.role, 'admin'), isNull(userRoles.revokedAt)))
      if (isAdmin && !(await anotherActiveAdmin(tx, userId))) throw new UserError(LAST_ADMIN, 409)

      await tx.update(users).set({ active: false, deactivatedAt: sql`clock_timestamp()` }).where(eq(users.id, userId))

      const reports = await tx
        .update(users)
        .set({ managerId: before.managerId })
        .where(eq(users.managerId, userId))
        .returning({ id: users.id })
      for (const r of reports) {
        record({
          entityType: 'user',
          entityId: r.id,
          action: 'update',
          before: { managerId: userId },
          after: { managerId: before.managerId, reason: 'manager_deactivated' },
        })
      }

      // Ticket 04 carry-forward, done in ticket 06: their pending approvals follow their reports.
      const moved = await movePendingApprovals(tx, userId, before.managerId)
      for (const d of moved) {
        record({
          entityType: 'declaration',
          entityId: d.id,
          action: 'reroute',
          before: { lineManagerId: userId },
          after: { lineManagerId: d.lineManagerId, approvalSteps: d.approvalSteps, reason: 'manager_deactivated' },
        })
      }

      const ended = await tx.delete(authSessions).where(eq(authSessions.userId, userId)).returning({ id: authSessions.id })
      const cancelled = await tx
        .update(userInvites)
        .set({ cancelledAt: sql`clock_timestamp()` })
        .where(and(eq(userInvites.userId, userId), isNull(userInvites.acceptedAt), isNull(userInvites.cancelledAt)))
        .returning({ id: userInvites.id })

      const result = {
        sessionsEnded: ended.length,
        reportsMoved: reports.length,
        invitesCancelled: cancelled.length,
        approvalsMoved: moved.length,
      }
      record({ entityType: 'user', entityId: userId, action: 'deactivate', before: { active: true }, after: { active: false, ...result } })
      return result
    })
  } catch (err) {
    friendly(err)
  }
}

export async function reactivateUser(database: Db, actorId: unknown, input: unknown) {
  const actor = await requireUser(database, actorId)
  requireRole(actor, 'admin')
  const { userId } = parseInput(userIdInput, input)
  return audited(database, actor.id, async (tx, record) => {
    await lockUserAdmin(tx, actor.id)
    const [before] = await tx.select({ active: users.active }).from(users).where(eq(users.id, userId)).for('no key update')
    if (!before) throw new NotFoundError()
    if (before.active) throw new UserError('This account is already active.', 409)
    await tx.update(users).set({ active: true, deactivatedAt: null }).where(eq(users.id, userId))
    // Again here, not only on deactivation: a sign-in racing the deactivation could have left a
    // session row behind, and it must not come back to life now (review finding 1).
    const ended = await tx.delete(authSessions).where(eq(authSessions.userId, userId)).returning({ id: authSessions.id })
    record({ entityType: 'user', entityId: userId, action: 'reactivate', before: { active: false }, after: { active: true, sessionsEnded: ended.length } })
    return { ok: true as const }
  })
}

// ---------------------------------------------------------------------------------------
// Invites

export type InviteDeps = { mailer: Mailer; baseURL: string }

const inviteInput = z.object({
  name,
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(254, 'At most 254 characters.')
    .pipe(z.email('Enter a work email such as name@company.com.my.')),
  departmentId: z.guid('Choose a department from the list.'),
  managerId: z.guid('Choose a line manager from the list.').nullable(),
  roles: roleList,
})

export function hashInviteToken(token: string) {
  return createHash('sha256').update(token).digest('hex')
}

async function createInvite(tx: Tx, userId: string, invitedBy: string) {
  const token = randomBytes(32).toString('base64url')
  const [invite] = await tx
    .insert(userInvites)
    .values({ userId, invitedBy, tokenHash: hashInviteToken(token), expiresAt: sql`now() + make_interval(days => ${INVITE_DAYS})` })
    .returning({ id: userInvites.id, expiresAt: userInvites.expiresAt })
  return { token, invite }
}

async function sendInviteMail(deps: InviteDeps, to: string, inviter: string, token: string, expiresAt: Date) {
  const url = new URL('/invite', deps.baseURL)
  url.searchParams.set('token', token)
  const until = expiresAt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kuala_Lumpur' })
  try {
    await deps.mailer({
      to,
      subject: 'Your ABMS account',
      text:
        `${inviter} has invited you to ABMS, the anti-bribery management system.\n\n` +
        `To set your password, open this link. It works once and expires on ${until}:\n${url}\n\n` +
        `If you weren't expecting this, ignore this email.`,
    })
    return true
  } catch {
    // The invite stands; the admin sees that the email failed and can resend.
    console.error('[mail] invite email failed')
    return false
  }
}

export async function inviteUser(database: Db, actorId: unknown, input: unknown, deps: InviteDeps) {
  const actor = await requireUser(database, actorId)
  requireRole(actor, 'admin')
  const data = parseInput(inviteInput, input)
  let created: { userId: string; token: string; expiresAt: Date }
  try {
    created = await audited(database, actor.id, async (tx, record) => {
      await lockUserAdmin(tx, actor.id)
      await checkDepartment(tx, data.departmentId)
      if (data.managerId) await checkManager(tx, null, data.managerId)
      const [person] = await tx
        .insert(users)
        .values({ name: data.name, email: data.email, departmentId: data.departmentId, managerId: data.managerId })
        .returning({ id: users.id, name: users.name, email: users.email, departmentId: users.departmentId, managerId: users.managerId })
      record({ entityType: 'user', entityId: person.id, action: 'invite', after: { ...person, roles: data.roles } })
      for (const role of data.roles) await grantInTx(tx, record, actor, person.id, role)
      const { token, invite } = await createInvite(tx, person.id, actor.id)
      return { userId: person.id, token, expiresAt: invite.expiresAt }
    })
  } catch (err) {
    friendly(err)
  }
  const emailed = await sendInviteMail(deps, data.email, actor.name, created.token, created.expiresAt)
  return { userId: created.userId, emailed }
}

/** A new link for someone who hasn't set a password yet. The older link stops working. */
export async function resendInvite(database: Db, actorId: unknown, input: unknown, deps: InviteDeps) {
  const actor = await requireUser(database, actorId)
  requireRole(actor, 'admin')
  const { userId } = parseInput(userIdInput, input)
  const sent = await audited(database, actor.id, async (tx, record) => {
    await lockUserAdmin(tx, actor.id)
    const [person] = await tx
      .select({ email: users.email, active: users.active, withPassword: hasPassword })
      .from(users)
      .where(eq(users.id, userId))
      .for('no key update', { of: users })
    if (!person) throw new NotFoundError()
    if (!person.active) throw new UserError('This account is deactivated. Reactivate it first.', 409)
    if (person.withPassword) throw new UserError('They have already set a password. Send a password reset link instead.', 409)
    const cancelled = await tx
      .update(userInvites)
      .set({ cancelledAt: sql`clock_timestamp()` })
      .where(and(eq(userInvites.userId, userId), isNull(userInvites.acceptedAt), isNull(userInvites.cancelledAt)))
      .returning({ id: userInvites.id })
    const { token, invite } = await createInvite(tx, userId, actor.id)
    record({ entityType: 'user', entityId: userId, action: 'invite_resent', after: { invitesCancelled: cancelled.length, expiresAt: invite.expiresAt } })
    return { email: person.email, token, expiresAt: invite.expiresAt }
  })
  const emailed = await sendInviteMail(deps, sent.email, actor.name, sent.token, sent.expiresAt)
  return { emailed }
}

// Accepting an invite happens signed out, so it is rate-limited by IP (checklist item 4).
export type InviteRequest = { secret: string; ip: string }

const tokenInput = z.string().regex(/^[A-Za-z0-9_-]{20,100}$/)

/** Find an open invite by its token. Expired, used, cancelled, or the account was deactivated: null. */
async function openInvite(database: Db | Tx, token: string, lock: boolean) {
  const query = database
    .select({
      id: userInvites.id,
      userId: userInvites.userId,
      expired: sql<boolean>`${userInvites.expiresAt} <= now()`,
      email: users.email,
      name: users.name,
      active: users.active,
      withPassword: hasPassword,
      inviter: sql<string>`(select i.name from users i where i.id = "user_invites"."invited_by")`,
      expiresAt: userInvites.expiresAt,
    })
    .from(userInvites)
    .innerJoin(users, eq(users.id, userInvites.userId))
    .where(and(eq(userInvites.tokenHash, hashInviteToken(token)), isNull(userInvites.acceptedAt), isNull(userInvites.cancelledAt)))
  const [row] = lock ? await query.for('update') : await query
  if (!row || row.expired || !row.active || row.withPassword) return null
  return row
}

export type InviteSummary = { email: string; name: string; inviter: string; expiresAt: Date }

const TOO_MANY = 'Too many attempts. Please wait and try again later.'
const failKey = (req: InviteRequest) => rateKey(req.secret, 'invite-fail-ip', req.ip)

/** Refuse once this IP has had too many links that didn't work. Working links cost nothing. */
async function checkInviteLimit(database: Db, req: InviteRequest) {
  if (!(await under(database, failKey(req), LIMITS.inviteFailIp))) throw new UserError(TOO_MANY, 429)
}

async function countInviteFailure(database: Db, req: InviteRequest) {
  await hit(database, failKey(req), LIMITS.inviteFailIp)
}

export async function getInvite(database: Db, token: unknown, req: InviteRequest): Promise<InviteSummary | null> {
  await checkInviteLimit(database, req)
  const parsed = tokenInput.safeParse(token)
  const invite = parsed.success ? await openInvite(database, parsed.data, false) : null
  if (!invite) {
    await countInviteFailure(database, req)
    return null
  }
  return { email: invite.email, name: invite.name, inviter: invite.inviter, expiresAt: invite.expiresAt }
}

const acceptInput = z.object({
  token: tokenInput,
  password: z.string().min(MIN_PASSWORD_LENGTH, `At least ${MIN_PASSWORD_LENGTH} characters.`).max(128, 'At most 128 characters.'),
})

export async function acceptInvite(database: Db, input: unknown, req: InviteRequest) {
  await checkInviteLimit(database, req)
  const parsedToken = tokenInput.safeParse((input as { token?: unknown } | null)?.token)
  // Checked before any lock (review nit 8): a link that doesn't work never waits on, or
  // holds up, an admin's change.
  if (!parsedToken.success || !(await openInvite(database, parsedToken.data, false))) {
    await countInviteFailure(database, req)
    throw new UserError(INVITE_LINK_FAILED)
  }
  const { token, password } = parseInput(acceptInput, input)
  const hash = await hashPassword(password)
  return audited(database, null, async (tx, record) => {
    // A deactivation or resend for this person may be running: take turns with it, then
    // look again, since either may have closed the invite meanwhile.
    await lockUserAdmin(tx, null)
    const invite = await openInvite(tx, token, true)
    if (!invite) throw new UserError(INVITE_LINK_FAILED)
    // Locked so a deactivation can't land between the check above and the password insert.
    const [person] = await tx.select({ active: users.active }).from(users).where(eq(users.id, invite.userId)).for('share')
    if (!person?.active) throw new UserError(INVITE_LINK_FAILED)
    await tx.insert(authAccounts).values({ userId: invite.userId, providerId: 'credential', accountId: invite.userId, password: hash })
    await tx.update(userInvites).set({ acceptedAt: sql`clock_timestamp()` }).where(eq(userInvites.id, invite.id))
    record({ entityType: 'user', entityId: invite.userId, action: 'invite_accepted', after: { inviteId: invite.id } })
    return { email: invite.email }
  })
}

// ---------------------------------------------------------------------------------------
// Password reset link, sent by an admin

/**
 * Sends the same link as "Forgot password?", through Better Auth, so the same expiry, hashing
 * and per-email limit apply. `send` is the auth API call; it is passed in so this file doesn't
 * import Better Auth's instance.
 */
export async function sendResetLink(
  database: Db,
  actorId: unknown,
  input: unknown,
  send: (email: string) => Promise<void>,
) {
  const actor = await requireUser(database, actorId)
  requireRole(actor, 'admin')
  const { userId } = parseInput(userIdInput, input)
  const [person] = await database
    .select({ email: users.email, active: users.active, withPassword: hasPassword })
    .from(users)
    .where(eq(users.id, userId))
  if (!person) throw new NotFoundError()
  if (!person.active) throw new UserError('This account is deactivated.', 409)
  if (!person.withPassword) throw new UserError("They haven't set a password yet. Resend the invite instead.", 409)
  // Sent first, then recorded (review nit 6): a refused or failed send leaves no "sent" event.
  // If this audit insert itself failed after the send, the trail would still hold Better
  // Auth's password_reset_requested event, just without the admin's name (round 2 nit A).
  // Better Auth's own password_reset_requested event (actor: none) is written as well; this
  // one says which admin asked.
  await send(person.email)
  await audited(database, actor.id, async (_tx, record) => {
    record({ entityType: 'user', entityId: userId, action: 'password_reset_link_sent', after: { by: 'admin' } })
  })
  return { ok: true as const }
}
