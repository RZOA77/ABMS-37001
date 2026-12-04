// The one way to change data (brief rule 3, ARCHITECTURE.md §5): the change and its
// audit events commit together or not at all.
//
//   await audited(db(), actor.id, async (tx, record) => {
//     const [after] = await tx.update(users).set({ ... }).where(...).returning()
//     record({ entityType: 'user', entityId: after.id, action: 'deactivate', before, after })
//   })
//
// Keep `before`/`after` to the fields that matter. Never pass whistleblower identity,
// case content, passphrases or tokens: the audit trail can be read by compliance and admin.
import '@tanstack/react-start/server-only'
import { z } from 'zod'
import type { Db } from './db/client'
import { auditEvents } from './db/schema'

export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

// Every audited thing is listed here, so a typo can't start a new, unread trail.
// Sign-in events (ticket 03) are on `user`: sign_in, sign_in_failed, sign_out,
// password_reset_requested, password_reset.
// Ticket 05: policy (create), policy_version (publish), acknowledgement (acknowledge).
// Ticket 06: gift_limit (set), declaration (submit, reroute), attachment (upload).
export const AUDIT_ENTITY_TYPES = [
  'department', 'user', 'user_role', 'policy', 'policy_version', 'acknowledgement', 'gift_limit', 'declaration', 'attachment',
] as const
export type AuditEntityType = (typeof AUDIT_ENTITY_TYPES)[number]

export type AuditEntry = {
  entityType: AuditEntityType
  entityId: string
  action: string
  before?: unknown
  after?: unknown
}

const entrySchema = z
  .object({
    entityType: z.enum(AUDIT_ENTITY_TYPES),
    entityId: z.guid(),
    action: z.string().regex(/^[a-z][a-z_]*$/, 'action must be lower_snake_case'),
    before: z.unknown().optional(),
    after: z.unknown().optional(),
  })
  .refine((e) => e.before != null || e.after != null, 'an audit event needs before, after, or both')

export class AuditMissingError extends Error {
  constructor() {
    super('audited(): the write recorded no audit event, so it was rolled back')
    this.name = 'AuditMissingError'
  }
}

/** Dates become ISO strings, undefined fields drop out: what jsonb will store anyway. */
function snapshot(value: unknown) {
  return value == null ? null : (JSON.parse(JSON.stringify(value)) as unknown)
}

/**
 * Run `work` in a transaction and insert every event it records before committing.
 * `actorId` is null only for an anonymous reporter or setup. If `work` throws, records
 * nothing, or an event is invalid, the whole transaction rolls back.
 */
export async function audited<T>(
  database: Db,
  actorId: string | null,
  work: (tx: Tx, record: (entry: AuditEntry) => void) => Promise<T>,
): Promise<T> {
  return database.transaction(async (tx) => {
    const entries: AuditEntry[] = []
    const result = await work(tx, (entry) => {
      entries.push(entrySchema.parse(entry) as AuditEntry)
    })
    if (entries.length === 0) throw new AuditMissingError()
    await tx.insert(auditEvents).values(
      entries.map((e) => ({
        actorId,
        entityType: e.entityType,
        entityId: e.entityId,
        action: e.action,
        before: snapshot(e.before),
        after: snapshot(e.after),
      })),
    )
    return result
  })
}
