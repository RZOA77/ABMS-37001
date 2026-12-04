// Policies, versions and acknowledgements (ticket 05), server side.
//
// Roles grid (ARCHITECTURE §6):
//   Policies & versions: everyone reads and acknowledges their own; compliance creates and publishes.
//   Acknowledgement status: own; line manager their team; compliance all; top management summary.
//
// Which version someone must acknowledge: the latest version of the policy that "needs
// acknowledging". A minor correction published without it keeps earlier acknowledgements
// valid. An acknowledgement is always of the latest version (app check here, and the trigger
// acknowledgements_latest_only in migration 0009 as the backstop).
import '@tanstack/react-start/server-only'
import { and, asc, desc, eq, type SQL, sql } from 'drizzle-orm'
import { z } from 'zod'
import { type CurrentUser, hasRole, parseId, requireRole, requireUser } from './access'
import { audited, type Tx } from './audit'
import type { Db } from './db/client'
import { acknowledgements, policies, policyVersions } from './db/schema'
import { NotFoundError, parseInput, UserError } from './errors'
import { type FileStore, MAX_UPLOAD_REQUEST_BYTES, newFileKey, readLimitedForm, readPdfUpload, sha256Hex } from './files'
import { hit, LIMITS, rateKey } from './rate-limit'
import { constraintOf } from './users'

/** Today's date in Malaysia, where every date in the policy screens is meant. */
export const TODAY_KL = sql<string>`(now() at time zone 'Asia/Kuala_Lumpur')::date`

const lockPolicy = (tx: Tx, policyId: string) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('abms.policy:' || ${policyId}::text, 0))`)

/** "v3.0" */
export const versionLabel = (versionNo: string) => `v${versionNo}`

// ---------------------------------------------------------------------------------------
// Reading, for everyone

export type PolicyListRow = {
  id: string
  title: string
  versionId: string
  versionNo: string
  effectiveFrom: string
  /** When the viewer acknowledged what is needed now; null if they still need to. */
  acknowledgedAt: Date | null
}

type StatusRow = {
  policy_id: string
  title: string
  version_id: string
  version_no: string
  effective_from: string
  acknowledged_at: Date | string | null
}

/**
 * One row per policy that has a version: its latest version, and when `userId` acknowledged
 * the version that counts now (the latest one that needs acknowledging, or anything after it).
 */
async function policyStatusFor(database: Db | Tx, userId: string, policyId?: string) {
  const rows = await database.execute<StatusRow>(sql`
    with latest as (
      select distinct on (policy_id) policy_id, id, version_no, effective_from
        from policy_versions order by policy_id, published_at desc
    ), ${TARGET}
    select p.id as policy_id, p.title, l.id as version_id, l.version_no, l.effective_from::text as effective_from,
           (select min(a.acknowledged_at)
              from acknowledgements a join policy_versions v on v.id = a.policy_version_id
             where a.user_id = ${userId}::uuid and v.policy_id = p.id and v.published_at >= t.published_at) as acknowledged_at
      from policies p
      join latest l on l.policy_id = p.id
      join target t on t.policy_id = p.id
     where ${policyId ? sql`p.id = ${policyId}::uuid` : sql`true`}
     order by p.title`)
  return rows.map(
    (r): PolicyListRow => ({
      id: r.policy_id,
      title: r.title,
      versionId: r.version_id,
      versionNo: r.version_no,
      effectiveFrom: r.effective_from,
      acknowledgedAt: r.acknowledged_at ? new Date(r.acknowledged_at) : null,
    }),
  )
}

/** Every policy with a published version, and the viewer's own status (roles grid: R, ack own). */
export async function listPolicies(database: Db, viewerId: unknown): Promise<PolicyListRow[]> {
  const viewer = await requireUser(database, viewerId)
  return policyStatusFor(database, viewer.id)
}

export type PolicyDetail = PolicyListRow & {
  summary: string
  publishedAt: Date
  requiresAck: boolean
  fileBytes: number
  /** Earlier versions, newest first. */
  history: Array<{ id: string; versionNo: string; effectiveFrom: string; publishedAt: Date }>
}

export async function getPolicy(database: Db, viewerId: unknown, policyId: unknown): Promise<PolicyDetail> {
  const viewer = await requireUser(database, viewerId)
  const id = parseId(policyId)
  const [status] = await policyStatusFor(database, viewer.id, id)
  if (!status) throw new NotFoundError()
  const versions = await database
    .select({
      id: policyVersions.id,
      versionNo: policyVersions.versionNo,
      effectiveFrom: policyVersions.effectiveFrom,
      publishedAt: policyVersions.publishedAt,
      summary: policyVersions.summary,
      requiresAck: policyVersions.requiresAck,
      fileBytes: policyVersions.fileBytes,
    })
    .from(policyVersions)
    .where(eq(policyVersions.policyId, id))
    .orderBy(desc(policyVersions.publishedAt))
  const [latest, ...older] = versions
  return {
    ...status,
    summary: latest.summary,
    publishedAt: latest.publishedAt,
    requiresAck: latest.requiresAck,
    fileBytes: latest.fileBytes,
    history: older.map(({ id: vid, versionNo, effectiveFrom, publishedAt }) => ({ id: vid, versionNo, effectiveFrom, publishedAt })),
  }
}

const ackInput = z.object({ versionId: z.guid() })

const NEWER_VERSION = 'A newer version of this policy was just published. Reload the page to read it.'

/**
 * Acknowledge the latest version of a policy. Acknowledging again is harmless: the first
 * time stands, and the answer says so.
 */
export async function acknowledgePolicy(database: Db, viewerId: unknown, input: unknown) {
  const viewer = await requireUser(database, viewerId)
  const { versionId } = parseInput(ackInput, input)
  try {
    return await audited(database, viewer.id, async (tx, record) => {
      const [version] = await tx
        .select({ policyId: policyVersions.policyId, versionNo: policyVersions.versionNo })
        .from(policyVersions)
        .where(eq(policyVersions.id, versionId))
      if (!version) throw new NotFoundError()
      // Same lock as publishing, so a new version can't be published between this check and the insert.
      await lockPolicy(tx, version.policyId)
      const [latest] = await tx
        .select({ id: policyVersions.id })
        .from(policyVersions)
        .where(eq(policyVersions.policyId, version.policyId))
        .orderBy(desc(policyVersions.publishedAt))
        .limit(1)
      if (latest.id !== versionId) throw new UserError(NEWER_VERSION, 409)
      const [existing] = await tx
        .select({ acknowledgedAt: acknowledgements.acknowledgedAt })
        .from(acknowledgements)
        .where(and(eq(acknowledgements.userId, viewer.id), eq(acknowledgements.policyVersionId, versionId)))
      if (existing) throw new AlreadyAcknowledged(existing.acknowledgedAt)
      const [row] = await tx.insert(acknowledgements).values({ userId: viewer.id, policyVersionId: versionId }).returning()
      record({
        entityType: 'acknowledgement',
        entityId: row.id,
        action: 'acknowledge',
        // The name as it was, so the trail still says who even if the name is later corrected (review finding 2).
        after: { userId: viewer.id, name: viewer.name, policyId: version.policyId, policyVersionId: versionId, versionNo: version.versionNo },
      })
      return { acknowledgedAt: row.acknowledgedAt, alreadyAcknowledged: false }
    })
  } catch (err) {
    if (err instanceof AlreadyAcknowledged) return { acknowledgedAt: err.at, alreadyAcknowledged: true }
    const constraint = constraintOf(err)
    if (constraint === 'acknowledgements_latest_only') throw new UserError(NEWER_VERSION, 409)
    if (constraint === 'acknowledgements_user_version_key') return { acknowledgedAt: null, alreadyAcknowledged: true }
    throw err
  }
}

class AlreadyAcknowledged extends Error {
  constructor(readonly at: Date) {
    super('already acknowledged')
  }
}

/** The PDF of any published version. Everyone may read every policy (roles grid). */
export async function openVersionFile(database: Db, viewerId: unknown, versionId: unknown, store: FileStore) {
  await requireUser(database, viewerId)
  const id = parseId(versionId)
  const [row] = await database
    .select({ fileKey: policyVersions.fileKey, versionNo: policyVersions.versionNo, title: policies.title })
    .from(policyVersions)
    .innerJoin(policies, eq(policies.id, policyVersions.policyId))
    .where(eq(policyVersions.id, id))
  if (!row) throw new NotFoundError()
  const file = await store.get(row.fileKey)
  if (!file) throw new NotFoundError()
  return { ...file, filename: `${row.title} ${versionLabel(row.versionNo)}.pdf` }
}

// ---------------------------------------------------------------------------------------
// Compliance: publishing

const versionNo = z
  .string()
  .trim()
  .regex(/^v?[0-9]{1,3}(\.[0-9]{1,3}){0,2}$/i, 'Write the version as numbers, such as 3.0 or 2.1.')
  .transform((v) => v.replace(/^v/i, ''))

export const publishInput = z
  .object({
    policyId: z.guid('Choose a policy from the list.').nullable(),
    // Only for a new policy (policyId null).
    title: z.string().trim().max(200, 'At most 200 characters.').optional(),
    coversDeclarations: z.boolean().default(false),
    versionNo,
    effectiveFrom: z.iso.date('Choose the date this version takes effect.'),
    summary: z.string().trim().min(1, "Say briefly what's changed.").max(2000, 'At most 2,000 characters.'),
    requiresAck: z.boolean(),
  })
  .refine((v) => v.policyId !== null || (v.title?.length ?? 0) > 0, { path: ['title'], message: 'Give the new policy a title.' })

export type PublishDeps = { store: FileStore; secret: string }

export type PublishResult = { policyId: string; versionId: string }

/**
 * Publish a version of an existing policy, or a new policy with its first version. The PDF is
 * stored under a fresh key inside the transaction, after every check: if storing fails nothing
 * is recorded; if the commit fails, an unreferenced file is left behind, never a record without its file.
 */
export async function publishVersion(
  database: Db,
  viewerId: unknown,
  input: unknown,
  pdf: Uint8Array,
  deps: PublishDeps,
): Promise<PublishResult> {
  const viewer = await requireUser(database, viewerId)
  requireRole(viewer, 'compliance_officer')
  const data = parseInput(publishInput, input)
  if (!(await hit(database, rateKey(deps.secret, 'upload-user', viewer.id), LIMITS.uploadUser))) {
    throw new UserError('Too many uploads in the last hour. Please try again later.', 429)
  }
  try {
    return await audited(database, viewer.id, async (tx, record) => {
      let policyId = data.policyId
      if (policyId === null) {
        if (!data.requiresAck) throw new UserError('The first version of a policy must be acknowledged by everyone.')
        const [created] = await tx
          .insert(policies)
          .values({ title: data.title!, coversDeclarations: data.coversDeclarations, createdBy: viewer.id })
          .returning({ id: policies.id, title: policies.title, coversDeclarations: policies.coversDeclarations })
        record({ entityType: 'policy', entityId: created.id, action: 'create', after: created })
        policyId = created.id
      } else {
        const [policy] = await tx.select({ id: policies.id }).from(policies).where(eq(policies.id, policyId))
        if (!policy) throw new UserError('Choose a policy from the list.')
        await lockPolicy(tx, policyId)
        const [latest] = await tx
          .select({ versionNo: policyVersions.versionNo, effectiveFrom: policyVersions.effectiveFrom })
          .from(policyVersions)
          .where(eq(policyVersions.policyId, policyId))
          .orderBy(desc(policyVersions.publishedAt))
          .limit(1)
        if (!latest && !data.requiresAck) throw new UserError('The first version of a policy must be acknowledged by everyone.')
        if (latest && compareVersions(data.versionNo, latest.versionNo) <= 0) {
          throw new UserError(`The version must be after the current one, ${versionLabel(latest.versionNo)}.`)
        }
        if (latest && data.effectiveFrom < latest.effectiveFrom) {
          throw new UserError(`The effective date can't be before the current version's (${latest.effectiveFrom}).`)
        }
      }

      const fileKey = newFileKey('policy-versions', 'pdf')
      const [version] = await tx
        .insert(policyVersions)
        .values({
          policyId,
          versionNo: data.versionNo,
          effectiveFrom: data.effectiveFrom,
          summary: data.summary,
          requiresAck: data.requiresAck,
          fileKey,
          fileSha256: sha256Hex(pdf),
          fileBytes: pdf.byteLength,
          publishedBy: viewer.id,
        })
        .returning()
      await deps.store.put(fileKey, pdf, 'application/pdf')
      const { fileKey: _key, ...shown } = version
      record({ entityType: 'policy_version', entityId: version.id, action: 'publish', after: shown })
      return { policyId, versionId: version.id }
    })
  } catch (err) {
    switch (constraintOf(err)) {
      case 'policies_title_lower_key':
        throw new UserError('A policy with this title already exists. Choose it from the list instead.', 409)
      case 'policies_one_declarations_key':
        throw new UserError('Another policy is already the one saved with gift declarations.', 409)
      case 'policy_versions_policy_version_key':
      case 'policy_versions_number_goes_up':
        throw new UserError('That version number is already used or is lower than the current one.', 409)
      case 'policy_versions_effective_goes_forward':
        throw new UserError("The effective date can't be before the current version's.")
      case 'policy_versions_first_needs_ack':
        throw new UserError('The first version of a policy must be acknowledged by everyone.')
    }
    throw err
  }
}

/**
 * The upload route's work (src/routes/api/policies/publish.ts): the role check first, before a
 * byte of the body is read (review finding 1), then the size-limited form, then publishVersion.
 */
export async function publishFromRequest(database: Db, viewerId: unknown, request: Request, deps: PublishDeps) {
  const viewer = await requireUser(database, viewerId)
  requireRole(viewer, 'compliance_officer')
  const form = await readLimitedForm(request, MAX_UPLOAD_REQUEST_BYTES)
  const field = (name: string) => {
    const v = form.get(name)
    return typeof v === 'string' ? v : undefined
  }
  const policyId = field('policyId')
  const input = {
    policyId: policyId ? policyId : null,
    title: field('title'),
    coversDeclarations: field('coversDeclarations') === 'on',
    versionNo: field('versionNo'),
    effectiveFrom: field('effectiveFrom'),
    summary: field('summary'),
    requiresAck: field('requiresAck') === 'on',
  }
  const pdf = await readPdfUpload(form.get('file'))
  return publishVersion(database, viewer, input, pdf, deps)
}

/** -1, 0 or 1, comparing "2.1" and "2.10" as numbers part by part ("2" equals "2.0"). */
export function compareVersions(a: string, b: string) {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d !== 0) return Math.sign(d)
  }
  return 0
}

// ---------------------------------------------------------------------------------------
// Compliance: the management page

export type PolicyAdminRow = {
  id: string
  title: string
  coversDeclarations: boolean
  versionNo: string | null
  effectiveFrom: string | null
  done: number
  total: number
}

/** Every policy, its latest version and how many active people have acknowledged it. */
export async function listPolicyAdmin(database: Db, viewerId: unknown): Promise<PolicyAdminRow[]> {
  const viewer = await requireUser(database, viewerId)
  requireRole(viewer, 'compliance_officer')
  const rows = await database.execute<{
    id: string
    title: string
    covers_declarations: boolean
    version_no: string | null
    effective_from: string | null
    done: number
    total: number
  }>(sql`
    with latest as (
      select distinct on (policy_id) policy_id, version_no, effective_from
        from policy_versions order by policy_id, published_at desc
    ), ${TARGET}, acked as (
      select t.policy_id, count(distinct a.user_id) as done
        from target t
        join policy_versions v on v.policy_id = t.policy_id and v.published_at >= t.published_at
        join acknowledgements a on a.policy_version_id = v.id
        join users u on u.id = a.user_id and u.active
       group by t.policy_id
    ), people as (select count(*) as total from users where active)
    select p.id, p.title, p.covers_declarations, l.version_no, l.effective_from::text as effective_from,
           coalesce(acked.done, 0)::int as done,
           (case when l.policy_id is null then 0 else people.total end)::int as total
      from policies p
      cross join people
      left join latest l on l.policy_id = p.id
      left join acked on acked.policy_id = p.id
     order by p.title`)
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    coversDeclarations: r.covers_declarations,
    versionNo: r.version_no,
    effectiveFrom: r.effective_from,
    done: Number(r.done),
    total: Number(r.total),
  }))
}

/**
 * For each policy, the version whose acknowledgement counts now: the latest one that needs
 * acknowledging. An acknowledgement of it, or of any later version, counts.
 */
const TARGET = sql`target as (
  select distinct on (policy_id) policy_id, published_at
    from policy_versions where requires_ack order by policy_id, published_at desc
)`

export type AckReport = {
  policy: { id: string; title: string; versionNo: string; versionId: string }
  /** Whose numbers these are: everyone (compliance, top management) or the viewer's team. */
  scope: 'all' | 'team'
  done: number
  total: number
  byDepartment: Array<{ department: string; done: number; total: number }>
  /** Who still needs to acknowledge. Null for top management, who see a summary only. */
  outstanding: Array<{ id: string; name: string; department: string }> | null
}

/**
 * Who has acknowledged a policy (roles grid, "Acknowledgement status"): compliance sees
 * everyone by name; top management sees counts only; a line manager sees their direct reports.
 */
export async function getAckReport(database: Db, viewerId: unknown, policyId: unknown): Promise<AckReport> {
  const viewer = await requireUser(database, viewerId)
  const id = parseId(policyId)
  const scope = reportScope(viewer)
  const [policy] = await database
    .select({ id: policies.id, title: policies.title, versionId: policyVersions.id, versionNo: policyVersions.versionNo })
    .from(policies)
    .innerJoin(policyVersions, eq(policyVersions.policyId, policies.id))
    .where(eq(policies.id, id))
    .orderBy(desc(policyVersions.publishedAt))
    .limit(1)
  if (!policy) throw new NotFoundError()

  const who = scope.team ? sql`u.manager_id = ${viewer.id}::uuid` : sql`true`
  const rows = await database.execute<{ id: string; name: string; department: string; done: boolean }>(sql`
    with ${TARGET}, acked as (
      select distinct a.user_id
        from target t
        join policy_versions v on v.policy_id = t.policy_id and v.published_at >= t.published_at
        join acknowledgements a on a.policy_version_id = v.id
       where t.policy_id = ${id}::uuid
    )
    select u.id, u.name, d.name as department, (acked.user_id is not null) as done
      from users u
      join departments d on d.id = u.department_id
      left join acked on acked.user_id = u.id
     where u.active and ${who}
     order by d.name, u.name`)

  const depts = new Map<string, { done: number; total: number }>()
  for (const r of rows) {
    const d = depts.get(r.department) ?? { done: 0, total: 0 }
    d.total++
    if (r.done) d.done++
    depts.set(r.department, d)
  }
  return {
    policy,
    scope: scope.team ? 'team' : 'all',
    done: rows.filter((r) => r.done).length,
    total: rows.length,
    byDepartment: [...depts].map(([department, c]) => ({ department, ...c })),
    outstanding: scope.names ? rows.filter((r) => !r.done).map(({ id: uid, name, department }) => ({ id: uid, name, department })) : null,
  }
}

// Someone with several of these roles gets the first match: compliance's full view, then top
// management's organisation-wide counts, then a line manager's team (review nit 4: a top manager
// who also manages people sees the whole organisation here; their team view is on their home, ticket 12).
function reportScope(viewer: CurrentUser): { team: boolean; names: boolean } {
  if (hasRole(viewer, 'compliance_officer')) return { team: false, names: true }
  if (hasRole(viewer, 'top_management')) return { team: false, names: false }
  if (hasRole(viewer, 'line_manager')) return { team: true, names: true }
  throw new NotFoundError()
}

/** For the publish form: policies to add a version to, with their current version. */
export async function getPublishOptions(database: Db, viewerId: unknown) {
  const viewer = await requireUser(database, viewerId)
  requireRole(viewer, 'compliance_officer')
  const rows = await database
    .select({ id: policies.id, title: policies.title, coversDeclarations: policies.coversDeclarations })
    .from(policies)
    .orderBy(asc(policies.title))
  return rows
}

// ---------------------------------------------------------------------------------------
// For declarations (ticket 06)

/**
 * The version of the declarations policy in force on `onDate` (YYYY-MM-DD): the latest one
 * effective by then. Null if no policy is marked for declarations or none is in force yet.
 */
export async function declarationsPolicyInForce(database: Db | Tx, onDate: string | SQL) {
  const [row] = await database
    .select({ id: policyVersions.id, versionNo: policyVersions.versionNo, title: policies.title })
    .from(policyVersions)
    .innerJoin(policies, eq(policies.id, policyVersions.policyId))
    .where(and(eq(policies.coversDeclarations, true), sql`${policyVersions.effectiveFrom} <= ${onDate}`))
    .orderBy(desc(policyVersions.effectiveFrom), desc(policyVersions.publishedAt))
    .limit(1)
  return row ?? null
}
