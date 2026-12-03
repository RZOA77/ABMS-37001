// Database schema. Ticket 01: people, departments, line managers and roles.
// Ticket 02: the audit trail. Grants for the app's database role and the triggers
// live in hand-written migrations (drizzle/0002_*), because Drizzle can't express them.
// Later tickets add their own tables here. Rules from BRIEF.md that the database
// itself enforces are noted next to the constraint that does it.
import { sql } from 'drizzle-orm'
import {
  boolean,
  check,
  index,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core'

// The six roles in ARCHITECTURE.md §4. Everyone holds `staff`; the others are added.
export const ROLES = [
  'staff',
  'line_manager',
  'compliance_officer',
  'investigator',
  'top_management',
  'admin',
] as const
export type Role = (typeof ROLES)[number]
export const roleEnum = pgEnum('role', ROLES)

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
const updatedAt = () =>
  timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date())

export const departments = pgTable(
  'departments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    // Case-insensitive: "Finance" and "finance" are the same department.
    uniqueIndex('departments_name_lower_key').on(sql`lower(${t.name})`),
    check('departments_name_not_blank', sql`length(btrim(${t.name})) > 0`),
  ],
)

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').notNull(),
    name: text('name').notNull(),
    departmentId: uuid('department_id')
      .notNull()
      .references(() => departments.id, { onDelete: 'restrict' }),
    // Approves this person's declarations above the limit. Null = no manager,
    // so their declarations go to compliance (Gift limits screen).
    managerId: uuid('manager_id').references((): AnyPgColumn => users.id, { onDelete: 'restrict' }),
    // Brief rule 3: people are deactivated, never deleted.
    active: boolean('active').notNull().default(true),
    deactivatedAt: timestamp('deactivated_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // Emails are stored lower-case, so a plain unique index is case-insensitive.
    uniqueIndex('users_email_key').on(t.email),
    check('users_email_lower', sql`${t.email} = lower(${t.email})`),
    check('users_email_shape', sql`${t.email} ~ '^[^@[:space:]]+@[^@[:space:]]+\\.[^@[:space:]]+$'`),
    check('users_name_not_blank', sql`length(btrim(${t.name})) > 0`),
    // Nobody is their own line manager (feeds brief rule 2: no self-approval).
    check('users_not_own_manager', sql`${t.managerId} IS NULL OR ${t.managerId} <> ${t.id}`),
    // `active` and `deactivated_at` always agree.
    check(
      'users_deactivated_consistent',
      sql`(${t.active} AND ${t.deactivatedAt} IS NULL) OR (NOT ${t.active} AND ${t.deactivatedAt} IS NOT NULL)`,
    ),
    index('users_manager_id_idx').on(t.managerId),
    index('users_department_id_idx').on(t.departmentId),
  ],
)

// One row per grant. Revoking sets `revoked_at` instead of deleting the row (brief
// rule 3), so we can always answer "who held this role on that date?". A person
// holds a role while a row for it has no `revoked_at`; at most one such row exists.
export const userRoles = pgTable(
  'user_roles',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    role: roleEnum('role').notNull(),
    grantedAt: timestamp('granted_at', { withTimezone: true }).notNull().defaultNow(),
    // Null when granted by setup (seed or first-admin bootstrap), not by a person.
    grantedBy: uuid('granted_by').references((): AnyPgColumn => users.id, { onDelete: 'restrict' }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    revokedBy: uuid('revoked_by').references((): AnyPgColumn => users.id, { onDelete: 'restrict' }),
  },
  (t) => [
    uniqueIndex('user_roles_one_current_key').on(t.userId, t.role).where(sql`${t.revokedAt} IS NULL`),
    check('user_roles_revoked_by_needs_date', sql`${t.revokedBy} IS NULL OR ${t.revokedAt} IS NOT NULL`),
    check('user_roles_revoked_after_granted', sql`${t.revokedAt} IS NULL OR ${t.revokedAt} >= ${t.grantedAt}`),
    // Brief rule 2: nobody grants a role to themselves. Null `granted_by` is setup only.
    check('user_roles_not_self_granted', sql`${t.grantedBy} IS NULL OR ${t.grantedBy} <> ${t.userId}`),
    index('user_roles_user_id_idx').on(t.userId),
  ],
)

// Brief rule 3: every change leaves a trail. Written only through `audited()`
// (src/server/audit.ts), in the same transaction as the change. Insert-only for
// everyone: a trigger refuses UPDATE, DELETE and TRUNCATE (migration 0002).
// Never put whistleblower identity, case content or secrets in `before`/`after`.
export const auditEvents = pgTable(
  'audit_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    // Null for an anonymous reporter or for setup (seed, first-admin bootstrap).
    actorId: uuid('actor_id').references((): AnyPgColumn => users.id, { onDelete: 'restrict' }),
    entityType: text('entity_type').notNull(),
    entityId: uuid('entity_id').notNull(),
    action: text('action').notNull(),
    before: jsonb('before'),
    after: jsonb('after'),
    // clock_timestamp(), not now(): events in one transaction keep their order.
    at: timestamp('at', { withTimezone: true }).notNull().default(sql`clock_timestamp()`),
  },
  (t) => [
    check('audit_events_entity_type_shape', sql`${t.entityType} ~ '^[a-z][a-z_]*$'`),
    check('audit_events_action_shape', sql`${t.action} ~ '^[a-z][a-z_]*$'`),
    check('audit_events_has_state', sql`${t.before} IS NOT NULL OR ${t.after} IS NOT NULL`),
    index('audit_events_entity_idx').on(t.entityType, t.entityId, t.at),
    index('audit_events_actor_idx').on(t.actorId, t.at),
  ],
)

export type Department = typeof departments.$inferSelect
export type User = typeof users.$inferSelect
export type NewUser = typeof users.$inferInsert
export type UserRole = typeof userRoles.$inferSelect
export type AuditEvent = typeof auditEvents.$inferSelect
