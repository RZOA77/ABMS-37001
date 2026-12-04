// Gifts, hospitality and donations (ticket 06), server side: the limits, the routing rules,
// and submitting a declaration with an optional receipt. Deciding comes in ticket 07.
//
// Roles grid (ARCHITECTURE §6), "Declarations": staff read and create their own; a line manager
// reads their team's; compliance reads all. Gift limits: compliance reads and changes them.
//
// Routing (decided 4 Dec 2026, Gift limits screen):
//   - Donation or sponsorship: always compliance, then top management, whatever the value.
//   - Gift or hospitality within its limit: noted, no approval.
//   - Above the limit: the line manager; with no line manager, compliance.
//   - A public official involved: compliance as well, whatever the value.
//   - Above the second-approval amount: top management as well, last.
import '@tanstack/react-start/server-only'
import { and, desc, eq, isNull, ne, sql } from 'drizzle-orm'
import { z } from 'zod'
import { formatRinggit, MAX_SEN, parseRinggit } from '../lib/money'
import { type CurrentUser, hasRole, parseId, requireRole, requireUser } from './access'
import { audited, type Tx } from './audit'
import type { Db } from './db/client'
import {
  type ApprovalStep,
  attachments,
  DECLARATION_TYPES,
  declarations,
  DIRECTIONS,
  giftLimits,
  type Role,
  userRoles,
  users,
} from './db/schema'
import { NotFoundError, parseInput, UserError } from './errors'
import {
  EXTENSION,
  type FileStore,
  MAX_UPLOAD_REQUEST_BYTES,
  newFileKey,
  readLimitedForm,
  readReceiptUpload,
  type ReceiptType,
  sha256Hex,
} from './files'
import type { Mailer } from './mail'
import { declarationsPolicyInForce, TODAY_KL, versionLabel } from './policies'
import { hit, LIMITS, rateKey } from './rate-limit'

import { type Limits, type Route, routeFor } from '../lib/declaration-route'

export type { Limits, Route }

/** "D-0042" */
export const declarationRef = (n: number) => `D-${String(n).padStart(4, '0')}`

// ---------------------------------------------------------------------------------------
// Limits

async function currentLimits(database: Db | Tx) {
  const [row] = await database.select().from(giftLimits).orderBy(desc(giftLimits.setAt)).limit(1)
  // The migration inserts the first row, so this only happens on a broken database.
  if (!row) throw new Error('gift_limits is empty')
  return row
}

export type LimitsPage = {
  current: Limits & { setAt: Date }
  history: Array<Limits & { id: string; setAt: Date; setBy: string | null; reason: string }>
}

/** The Gift limits screen: compliance only. */
export async function getLimitsPage(database: Db, viewerId: unknown): Promise<LimitsPage> {
  const viewer = await requireUser(database, viewerId)
  requireRole(viewer, 'compliance_officer')
  const rows = await database
    .select({
      id: giftLimits.id,
      hospitalitySen: giftLimits.hospitalitySen,
      giftSen: giftLimits.giftSen,
      secondApprovalSen: giftLimits.secondApprovalSen,
      reason: giftLimits.reason,
      setAt: giftLimits.setAt,
      setBy: users.name,
    })
    .from(giftLimits)
    .leftJoin(users, eq(users.id, giftLimits.setBy))
    .orderBy(desc(giftLimits.setAt))
  const [latest] = rows
  return {
    current: { hospitalitySen: latest.hospitalitySen, giftSen: latest.giftSen, secondApprovalSen: latest.secondApprovalSen, setAt: latest.setAt },
    history: rows,
  }
}

const ringgit = (what: string) =>
  z
    .string()
    .transform((v, ctx) => {
      const sen = parseRinggit(v)
      if (sen === null || sen === 0) {
        ctx.addIssue({ code: 'custom', message: `Enter the ${what} in ringgit, such as 300 or 300.00.` })
        return z.NEVER
      }
      return sen
    })

const limitsInput = z
  .object({
    hospitality: ringgit('hospitality limit'),
    gift: ringgit('gift limit'),
    secondApproval: ringgit('second-approval amount'),
    reason: z.string().trim().min(1, 'Say why the limits are changing.').max(500, 'At most 500 characters.'),
  })
  .refine((v) => v.secondApproval >= v.hospitality && v.secondApproval >= v.gift, {
    path: ['secondApproval'],
    message: 'The second-approval amount must be at least as high as both limits.',
  })

/** A new limits row. Declarations already made keep the row they were checked against. */
export async function setLimits(database: Db, viewerId: unknown, input: unknown): Promise<{ changed: boolean }> {
  const viewer = await requireUser(database, viewerId)
  requireRole(viewer, 'compliance_officer')
  const data = parseInput(limitsInput, input)
  return audited(database, viewer.id, async (tx, record) => {
    // One change at a time, so "before" in the trail is what was really in force.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('abms.gift_limits', 0))`)
    const before = await currentLimits(tx)
    const next = { hospitalitySen: data.hospitality, giftSen: data.gift, secondApprovalSen: data.secondApproval }
    if (next.hospitalitySen === before.hospitalitySen && next.giftSen === before.giftSen && next.secondApprovalSen === before.secondApprovalSen) {
      throw new UserError('These are the limits already in force. Change at least one amount.')
    }
    const [row] = await tx.insert(giftLimits).values({ ...next, reason: data.reason, setBy: viewer.id }).returning()
    const pick = ({ hospitalitySen, giftSen, secondApprovalSen }: Limits) => ({ hospitalitySen, giftSen, secondApprovalSen })
    record({ entityType: 'gift_limit', entityId: row.id, action: 'set', before: pick(before), after: { ...pick(row), reason: row.reason } })
    return { changed: true }
  })
}

// ---------------------------------------------------------------------------------------
// The New declaration form

export type DeclarationForm = {
  limits: Limits
  managerName: string | null
  /** The procedure version that will be saved with the declaration; null blocks submitting. */
  policy: { title: string; versionNo: string } | null
  today: string
}

/** What the form needs to preview the route. The server works it out again on submit. */
export async function getDeclarationForm(database: Db, viewerId: unknown): Promise<DeclarationForm> {
  const viewer = await requireUser(database, viewerId)
  const limits = await currentLimits(database)
  const [manager] = viewer.managerId
    ? await database.select({ name: users.name }).from(users).where(and(eq(users.id, viewer.managerId), eq(users.active, true)))
    : []
  const policy = await declarationsPolicyInForce(database, TODAY_KL)
  const [{ today }] = await database.execute<{ today: string }>(sql`select ${TODAY_KL}::text as today`)
  return {
    limits: { hospitalitySen: limits.hospitalitySen, giftSen: limits.giftSen, secondApprovalSen: limits.secondApprovalSen },
    managerName: manager?.name ?? null,
    policy: policy ? { title: policy.title, versionNo: policy.versionNo } : null,
    today,
  }
}

const text = (max: number, empty: string) => z.string().trim().min(1, empty).max(max, `At most ${max.toLocaleString('en-GB')} characters.`)

/** Most people one hospitality declaration may cover. */
export const MAX_HEADCOUNT = 1000

export const declarationInput = z.object({
  type: z.enum(DECLARATION_TYPES),
  direction: z.enum(DIRECTIONS),
  counterparty: text(200, 'Name the company or person on the other side.'),
  publicOfficial: z.boolean(),
  occurredOn: z.iso.date('Choose the date.'),
  value: z.string().transform((v, ctx) => {
    const sen = parseRinggit(v)
    if (sen === null || sen === 0) {
      ctx.addIssue({ code: 'custom', message: `Enter the value in ringgit, such as 480 or 480.00, up to ${formatRinggit(MAX_SEN)}.` })
      return z.NEVER
    }
    return sen
  }),
  // Hospitality only; ignored for gifts and donations (below).
  headcount: z.union([z.string(), z.number()]).optional(),
  attendees: z.string().optional(),
  description: text(2000, 'Describe what was given or received.'),
  businessReason: text(1000, 'Give the business reason.'),
}).transform((d, ctx) => {
  if (d.type !== 'hospitality') return { ...d, headcount: null, attendees: null }
  const raw = typeof d.headcount === 'number' ? String(d.headcount) : (d.headcount ?? '').trim()
  const headcount = /^\d{1,4}$/.test(raw) ? Number(raw) : NaN
  if (!(headcount >= 1 && headcount <= MAX_HEADCOUNT)) {
    ctx.addIssue({ code: 'custom', path: ['headcount'], message: `Enter how many people, from 1 to ${MAX_HEADCOUNT.toLocaleString('en-GB')}, including you.` })
  }
  const attendees = (d.attendees ?? '').trim()
  if (!attendees) ctx.addIssue({ code: 'custom', path: ['attendees'], message: 'Say who attended: names, or the companies and how many from each.' })
  else if (attendees.length > 1000) ctx.addIssue({ code: 'custom', path: ['attendees'], message: 'At most 1,000 characters.' })
  return { ...d, headcount, attendees }
})

export type Receipt = { bytes: Uint8Array; contentType: ReceiptType }

export type SubmitDeps = { store: FileStore; secret: string; mailer: Mailer; baseURL: string }

export type SubmitResult = {
  id: string
  reference: string
  status: 'noted' | 'pending'
  steps: ApprovalStep[]
  /** The line manager's name when the first step is theirs. */
  lineManagerName: string | null
  emailed: boolean
}

/** How far back or ahead a declaration's date may be, in days. */
const DATE_WINDOW_DAYS = 366

export async function submitDeclaration(
  database: Db,
  viewerId: unknown,
  input: unknown,
  receipt: Receipt | null,
  deps: SubmitDeps,
): Promise<SubmitResult> {
  const viewer = await requireUser(database, viewerId)
  const data = parseInput(declarationInput, input)
  // Review finding 5: each declaration may email an approver, so submissions are capped too.
  if (!(await hit(database, rateKey(deps.secret, 'declaration-user', viewer.id), LIMITS.declarationUser))) {
    throw new UserError('Too many declarations in the last hour. Please try again later.', 429)
  }
  if (receipt && !(await hit(database, rateKey(deps.secret, 'upload-user', viewer.id), LIMITS.uploadUser))) {
    throw new UserError('Too many uploads in the last hour. Submit without the receipt, or try again later.', 429)
  }

  const made = await audited(database, viewer.id, async (tx, record) => {
    const [{ inWindow }] = await tx.execute<{ inWindow: boolean }>(
      sql`select ${data.occurredOn}::date between ${TODAY_KL} - ${DATE_WINDOW_DAYS}::int and ${TODAY_KL} + ${DATE_WINDOW_DAYS}::int as "inWindow"`,
    )
    if (!inWindow) throw new UserError('The date must be within a year of today.')

    // Locks the declarant's row, so a deactivation moving their reporting line waits for this
    // declaration (or this one waits for it) and then moves its approval too (ticket 04 carry-forward).
    const [me] = await tx
      .select({ managerId: users.managerId, active: users.active })
      .from(users)
      .where(eq(users.id, viewer.id))
      .for('share')
    if (!me?.active) throw new NotFoundError()
    let managerName: string | null = null
    if (me.managerId) {
      const [m] = await tx.select({ name: users.name, active: users.active }).from(users).where(eq(users.id, me.managerId))
      managerName = m?.active ? m.name : null
    }
    const hasManager = managerName !== null

    const limits = await currentLimits(tx)
    const policy = await declarationsPolicyInForce(tx, TODAY_KL)
    if (!policy) {
      throw new UserError(
        "Declarations can't be recorded yet: compliance hasn't published the gifts, hospitality and donations procedure. Please tell your compliance officer.",
        409,
      )
    }
    const route = routeFor(
      { type: data.type, valueSen: data.value, publicOfficial: data.publicOfficial, hasManager, headcount: data.headcount },
      limits,
    )
    const lineManagerId = route.steps.includes('line_manager') ? me.managerId : null

    const [row] = await tx
      .insert(declarations)
      .values({
        declarantId: viewer.id,
        type: data.type,
        direction: data.direction,
        counterparty: data.counterparty,
        publicOfficial: data.publicOfficial,
        occurredOn: data.occurredOn,
        valueSen: data.value,
        headcount: data.headcount,
        attendees: data.attendees,
        description: data.description,
        businessReason: data.businessReason,
        status: route.status,
        approvalSteps: route.steps,
        lineManagerId,
        giftLimitId: limits.id,
        limitSenAtTime: route.limitSen,
        secondApprovalSenAtTime: limits.secondApprovalSen,
        policyVersionId: policy.id,
      })
      .returning({ id: declarations.id, number: declarations.number })
    // The trail keeps the facts that decide the route; description, reason and who attended stay
    // in the record only.
    record({
      entityType: 'declaration',
      entityId: row.id,
      action: 'submit',
      after: {
        reference: declarationRef(row.number),
        type: data.type,
        direction: data.direction,
        valueSen: data.value,
        headcount: data.headcount,
        publicOfficial: data.publicOfficial,
        occurredOn: data.occurredOn,
        status: route.status,
        approvalSteps: route.steps,
        lineManagerId,
        giftLimitId: limits.id,
        limitSenAtTime: route.limitSen,
        secondApprovalSenAtTime: limits.secondApprovalSen,
        policyVersionId: policy.id,
      },
    })

    if (receipt) {
      const fileKey = newFileKey('receipts', EXTENSION[receipt.contentType])
      const [file] = await tx
        .insert(attachments)
        .values({
          entityType: 'declaration',
          entityId: row.id,
          fileKey,
          contentType: receipt.contentType,
          fileBytes: receipt.bytes.byteLength,
          sha256: sha256Hex(receipt.bytes),
          uploadedBy: viewer.id,
        })
        .returning({ id: attachments.id, contentType: attachments.contentType, fileBytes: attachments.fileBytes, sha256: attachments.sha256 })
      await deps.store.put(fileKey, receipt.bytes, receipt.contentType)
      record({ entityType: 'attachment', entityId: file.id, action: 'upload', after: { declarationId: row.id, ...file } })
    }
    return { id: row.id, reference: declarationRef(row.number), route, lineManagerId, lineManagerName: lineManagerId ? managerName : null }
  })

  const emailed = made.route.status === 'pending' ? await notifyFirstApprovers(database, viewer, made, deps) : false
  return {
    id: made.id,
    reference: made.reference,
    status: made.route.status,
    steps: made.route.steps,
    lineManagerName: made.lineManagerName,
    emailed,
  }
}

/**
 * The submit route's work (src/routes/api/declarations/submit.ts): who is asking first, then the
 * size-limited form, then submitDeclaration. Everyone signed in may declare.
 */
export async function submitFromRequest(database: Db, viewerId: unknown, request: Request, deps: SubmitDeps) {
  const viewer = await requireUser(database, viewerId)
  const form = await readLimitedForm(request, MAX_UPLOAD_REQUEST_BYTES)
  const field = (name: string) => {
    const v = form.get(name)
    return typeof v === 'string' ? v : undefined
  }
  const input = {
    type: field('type'),
    direction: field('direction'),
    counterparty: field('counterparty'),
    publicOfficial: field('publicOfficial') === 'on',
    occurredOn: field('occurredOn'),
    value: field('value'),
    headcount: field('headcount'),
    attendees: field('attendees'),
    description: field('description'),
    businessReason: field('businessReason'),
  }
  // Checked before the receipt is read, so a bad form doesn't cost an upload.
  parseInput(declarationInput, input)
  const receipt = await readReceiptUpload(form.get('receipt'))
  return submitDeclaration(database, viewer, input, receipt, deps)
}

const STEP_ROLE: Record<Exclude<ApprovalStep, 'line_manager'>, Role> = {
  compliance: 'compliance_officer',
  top_management: 'top_management',
}

/**
 * Email whoever acts first: the line manager, or everyone holding the step's role (never the
 * declarant). A short message and a link, with no detail of the declaration (ARCHITECTURE §7).
 * Best effort: the declaration stands if mail fails, and the approver still sees it on their home.
 */
async function notifyFirstApprovers(
  database: Db,
  declarant: CurrentUser,
  made: { id: string; reference: string; route: Route; lineManagerId: string | null },
  deps: SubmitDeps,
): Promise<boolean> {
  const first = made.route.steps[0]
  const to =
    first === 'line_manager'
      ? await database.select({ email: users.email }).from(users).where(and(eq(users.id, made.lineManagerId!), eq(users.active, true)))
      : await database
          .selectDistinct({ email: users.email })
          .from(users)
          .innerJoin(userRoles, eq(userRoles.userId, users.id))
          .where(and(eq(userRoles.role, STEP_ROLE[first]), isNull(userRoles.revokedAt), eq(users.active, true), ne(users.id, declarant.id)))
  const link = new URL(`/declarations/${made.id}`, deps.baseURL).toString()
  let all = to.length > 0
  for (const { email } of to) {
    try {
      await deps.mailer({
        to: email,
        subject: `Declaration ${made.reference} needs your review`,
        text: `A gift, hospitality or donation declaration (${made.reference}) is waiting for your review in ABMS:\n${link}\n`,
      })
    } catch {
      all = false
      console.error('[mail] declaration notice failed')
    }
  }
  return all
}

// ---------------------------------------------------------------------------------------
// Who may read a declaration (and so its receipt)

/**
 * Roles grid: the declarant; compliance (all); the manager a step is routed to, whatever
 * roles they hold (review finding 1: reporting lines don't require the line_manager role);
 * a line manager for their team (people they manage now). Top management reads those routed
 * to them for approval. Everyone else: 404, never "forbidden".
 */
export function canReadDeclaration(
  viewer: CurrentUser,
  d: { declarantId: string; declarantManagerId: string | null; lineManagerId: string | null; approvalSteps: ApprovalStep[] },
) {
  if (d.declarantId === viewer.id) return true
  if (d.lineManagerId === viewer.id) return true
  if (hasRole(viewer, 'compliance_officer')) return true
  if (hasRole(viewer, 'line_manager') && d.declarantManagerId === viewer.id) return true
  if (hasRole(viewer, 'top_management') && d.approvalSteps.includes('top_management')) return true
  return false
}

/** A receipt, after the declaration's access rule. */
export async function openAttachment(database: Db, viewerId: unknown, attachmentId: unknown, store: FileStore) {
  const viewer = await requireUser(database, viewerId)
  const id = parseId(attachmentId)
  const [row] = await database
    .select({
      fileKey: attachments.fileKey,
      contentType: attachments.contentType,
      number: declarations.number,
      declarantId: declarations.declarantId,
      declarantManagerId: users.managerId,
      lineManagerId: declarations.lineManagerId,
      approvalSteps: declarations.approvalSteps,
    })
    .from(attachments)
    .innerJoin(declarations, and(eq(attachments.entityType, 'declaration'), eq(declarations.id, attachments.entityId)))
    .innerJoin(users, eq(users.id, declarations.declarantId))
    .where(eq(attachments.id, id))
  if (!row || !canReadDeclaration(viewer, row)) throw new NotFoundError()
  const file = await store.get(row.fileKey)
  if (!file) throw new NotFoundError()
  return { ...file, filename: `${declarationRef(row.number)} receipt.${EXTENSION[row.contentType as ReceiptType]}` }
}

// ---------------------------------------------------------------------------------------
// When a line manager is deactivated (called by users.ts, inside its transaction)

/**
 * Pending declarations waiting on `managerId` go to `nextManagerId` (the deactivated person's
 * own manager, who now manages their reports), or to compliance when there is none, or when the
 * next manager made the declaration themselves (review finding 2: nobody approves their own).
 * Returns the moves for the audit trail.
 */
export async function movePendingApprovals(tx: Tx, managerId: string, nextManagerId: string | null) {
  const waiting = and(eq(declarations.lineManagerId, managerId), eq(declarations.status, 'pending'))
  const toCompliance = {
    lineManagerId: null,
    approvalSteps: sql`case when 'compliance' = any(${declarations.approvalSteps})
      then array_remove(${declarations.approvalSteps}, 'line_manager')
      else array_replace(${declarations.approvalSteps}, 'line_manager', 'compliance') end`,
  }
  const moved = { id: declarations.id, approvalSteps: declarations.approvalSteps, lineManagerId: declarations.lineManagerId }
  if (!nextManagerId) return tx.update(declarations).set(toCompliance).where(waiting).returning(moved)
  const own = await tx
    .update(declarations)
    .set(toCompliance)
    .where(and(waiting, eq(declarations.declarantId, nextManagerId)))
    .returning(moved)
  const others = await tx.update(declarations).set({ lineManagerId: nextManagerId }).where(waiting).returning(moved)
  return [...own, ...others]
}

/** For tests and the ticket notes: the policy label saved with a declaration. */
export async function declarationSnapshot(database: Db | Tx, declarationId: string) {
  const rows = await database.execute<{ version_no: string; title: string; limit_sen_at_time: number | null }>(sql`
    select v.version_no, p.title, d.limit_sen_at_time
      from declarations d join policy_versions v on v.id = d.policy_version_id join policies p on p.id = v.policy_id
     where d.id = ${declarationId}::uuid`)
  const r = rows[0]
  return r ? { policy: `${r.title} ${versionLabel(r.version_no)}`, limitSen: r.limit_sen_at_time === null ? null : Number(r.limit_sen_at_time) } : null
}
