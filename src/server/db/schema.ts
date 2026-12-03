// Database schema, ticket 01: people, departments, line managers and roles.
// Later tickets add their own tables here. Rules from BRIEF.md that the database
// itself enforces are noted next to the constraint that does it.
import { sql } from 'drizzle-orm'
import {
  boolean,
  check,
  index,
  pgEnum,
  pgTable,
  primaryKey,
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

export const userRoles = pgTable(
  'user_roles',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    role: roleEnum('role').notNull(),
    grantedAt: timestamp('granted_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ name: 'user_roles_pkey', columns: [t.userId, t.role] })],
)

export type Department = typeof departments.$inferSelect
export type User = typeof users.$inferSelect
export type NewUser = typeof users.$inferInsert
