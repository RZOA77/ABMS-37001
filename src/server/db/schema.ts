// Database schema. Ticket 01: people, departments, line managers and roles.
// Ticket 02: the audit trail. Ticket 03: sign-in tables and rate limits. Grants for the app's database role and the triggers
// live in hand-written migrations (drizzle/0002_*), because Drizzle can't express them.
// Later tickets add their own tables here. Rules from BRIEF.md that the database
// itself enforces are noted next to the constraint that does it.
import { sql } from 'drizzle-orm'
import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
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

// Ticket 03: sign-in. Better Auth's own tables, keyed by `users.id`. Better Auth never
// creates or edits people (sign-up is off); it only reads `users` to sign someone in.

// One row per way of signing in. Today only `credential` (email + password), with the
// password hash in `password`. The token columns are for Microsoft sign-in later.
export const authAccounts = pgTable(
  'auth_accounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    providerId: text('provider_id').notNull(),
    accountId: text('account_id').notNull(),
    password: text('password'),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: timestamp('access_token_expires_at', { withTimezone: true }),
    refreshTokenExpiresAt: timestamp('refresh_token_expires_at', { withTimezone: true }),
    scope: text('scope'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('auth_accounts_provider_account_key').on(t.providerId, t.accountId),
    // One password per person.
    uniqueIndex('auth_accounts_one_credential_key').on(t.userId).where(sql`${t.providerId} = 'credential'`),
    index('auth_accounts_user_id_idx').on(t.userId),
  ],
)

// A signed-in browser. Deleted on sign-out or expiry (one of two tables `abms_app` may
// delete from; the audit trail keeps the history). No IP address or user agent: not needed.
export const authSessions = pgTable(
  'auth_sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    token: text('token').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    // Set for "keep me signed in" off: the latest this session may ever expire. A trigger
    // (migration 0005) keeps expires_at under it, so refreshing can't lengthen the session;
    // abms_app can't update this column.
    expiresCap: timestamp('expires_cap', { withTimezone: true }),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('auth_sessions_token_key').on(t.token),
    index('auth_sessions_user_id_idx').on(t.userId),
    // Data minimisation (PDPA): the app blanks these; the database makes sure.
    check('auth_sessions_no_ip', sql`${t.ipAddress} IS NULL OR ${t.ipAddress} = ''`),
    check('auth_sessions_no_user_agent', sql`${t.userAgent} IS NULL OR ${t.userAgent} = ''`),
    check('auth_sessions_within_cap', sql`${t.expiresCap} IS NULL OR ${t.expiresAt} <= ${t.expiresCap}`),
  ],
)

// Short-lived tokens (password reset links). `identifier` holds a hash of the token, never
// the token itself. Deleted once used.
export const authVerifications = pgTable(
  'auth_verifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('auth_verifications_identifier_idx').on(t.identifier)],
)

// Security checklist item 4: counters in the database, so every server instance shares them.
// `key` is a purpose plus a hash (of an email or an IP), never the raw value. One row per key,
// reused when its window has passed, so nothing needs deleting.
export const rateLimits = pgTable(
  'rate_limits',
  {
    key: text('key').primaryKey(),
    windowStart: timestamp('window_start', { withTimezone: true }).notNull(),
    count: integer('count').notNull(),
  },
  (t) => [check('rate_limits_count_positive', sql`${t.count} > 0`)],
)

// Ticket 04: invites. An admin creates the person (no password yet) and an invite; the
// emailed link carries a random token, and only its SHA-256 hash is stored here. Accepting
// sets the password and `accepted_at`. A resend or a deactivation sets `cancelled_at` on
// the open one. Rows are never deleted (brief rule 3); at most one is open per person.
export const userInvites = pgTable(
  'user_invites',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    tokenHash: text('token_hash').notNull(),
    invitedBy: uuid('invited_by')
      .notNull()
      .references((): AnyPgColumn => users.id, { onDelete: 'restrict' }),
    createdAt: createdAt(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('user_invites_token_hash_key').on(t.tokenHash),
    uniqueIndex('user_invites_one_open_key')
      .on(t.userId)
      .where(sql`${t.acceptedAt} IS NULL AND ${t.cancelledAt} IS NULL`),
    check('user_invites_token_hash_shape', sql`${t.tokenHash} ~ '^[0-9a-f]{64}$'`),
    check('user_invites_expires_after_created', sql`${t.expiresAt} > ${t.createdAt}`),
    check('user_invites_closed_once', sql`${t.acceptedAt} IS NULL OR ${t.cancelledAt} IS NULL`),
    check('user_invites_not_self', sql`${t.invitedBy} <> ${t.userId}`),
    index('user_invites_user_id_idx').on(t.userId),
  ],
)

// Ticket 05: policies, their published versions, and who acknowledged which version.
// Nothing here is ever deleted or rewritten (brief rule 3): a new version is a new row, and a
// trigger (migration 0009) refuses UPDATE on versions and acknowledgements, for the owner too.
export const policies = pgTable(
  'policies',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    title: text('title').notNull(),
    // The one policy whose version in force is saved with each gift, hospitality or donation
    // declaration (ticket 06). At most one policy has it.
    coversDeclarations: boolean('covers_declarations').notNull().default(false),
    createdBy: uuid('created_by')
      .notNull()
      .references((): AnyPgColumn => users.id, { onDelete: 'restrict' }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('policies_title_lower_key').on(sql`lower(${t.title})`),
    uniqueIndex('policies_one_declarations_key').on(t.coversDeclarations).where(sql`${t.coversDeclarations}`),
    check('policies_title_not_blank', sql`length(btrim(${t.title})) > 0`),
  ],
)

export const policyVersions = pgTable(
  'policy_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    policyId: uuid('policy_id')
      .notNull()
      .references(() => policies.id, { onDelete: 'restrict' }),
    // As people say it: "3.0", "2.1". Shown as "v3.0".
    versionNo: text('version_no').notNull(),
    effectiveFrom: date('effective_from').notNull(),
    // What's changed, shown to staff before they read. Plain text.
    summary: text('summary').notNull(),
    // False for a minor correction: earlier acknowledgements still count.
    requiresAck: boolean('requires_ack').notNull(),
    // The PDF, in file storage (src/server/files.ts). The database holds the key only.
    fileKey: text('file_key').notNull(),
    fileSha256: text('file_sha256').notNull(),
    fileBytes: bigint('file_bytes', { mode: 'number' }).notNull(),
    publishedBy: uuid('published_by')
      .notNull()
      .references((): AnyPgColumn => users.id, { onDelete: 'restrict' }),
    publishedAt: timestamp('published_at', { withTimezone: true }).notNull().default(sql`clock_timestamp()`),
  },
  (t) => [
    uniqueIndex('policy_versions_policy_version_key').on(t.policyId, t.versionNo),
    uniqueIndex('policy_versions_file_key_key').on(t.fileKey),
    check('policy_versions_version_no_shape', sql`${t.versionNo} ~ '^[0-9]{1,3}([.][0-9]{1,3}){0,2}$'`),
    check('policy_versions_summary_not_blank', sql`length(btrim(${t.summary})) > 0`),
    check('policy_versions_file_sha256_shape', sql`${t.fileSha256} ~ '^[0-9a-f]{64}$'`),
    check('policy_versions_file_bytes_positive', sql`${t.fileBytes} > 0`),
    index('policy_versions_policy_published_idx').on(t.policyId, t.publishedAt),
  ],
)

// One row per person per version they acknowledged (ARCHITECTURE §4).
export const acknowledgements = pgTable(
  'acknowledgements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    policyVersionId: uuid('policy_version_id')
      .notNull()
      .references(() => policyVersions.id, { onDelete: 'restrict' }),
    acknowledgedAt: timestamp('acknowledged_at', { withTimezone: true }).notNull().default(sql`clock_timestamp()`),
  },
  (t) => [
    uniqueIndex('acknowledgements_user_version_key').on(t.userId, t.policyVersionId),
    index('acknowledgements_version_idx').on(t.policyVersionId),
  ],
)

export type Department = typeof departments.$inferSelect
export type User = typeof users.$inferSelect
export type NewUser = typeof users.$inferInsert
export type UserRole = typeof userRoles.$inferSelect
export type AuditEvent = typeof auditEvents.$inferSelect
export type Policy = typeof policies.$inferSelect
export type PolicyVersion = typeof policyVersions.$inferSelect
