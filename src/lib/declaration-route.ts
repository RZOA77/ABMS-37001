// Who must approve a declaration (ticket 06). A pure function shared by the New declaration
// form's preview and the server, which works it out again on submit and stores the result.
//
// Decided 4 Dec 2026 (Gift limits screen):
//   - Donation or sponsorship: always compliance, then top management, whatever the value.
//   - Gift or hospitality within its limit: noted, no approval. Hospitality's limit is per
//     person: the value is compared with the limit times the headcount (no division, so no
//     rounding). The second-approval amount is always on the total.
//   - Above the limit: the line manager; with no line manager, compliance.
//   - A public official involved: compliance as well, whatever the value.
//   - Above the second-approval amount: top management as well, last.
// "Within" includes equal: only an amount above the limit needs approval.

export type DeclarationType = 'gift' | 'hospitality' | 'donation'
export type ApprovalStep = 'line_manager' | 'compliance' | 'top_management'
export type Limits = { hospitalitySen: number; giftSen: number; secondApprovalSen: number }

export type Route = {
  status: 'noted' | 'pending'
  steps: ApprovalStep[]
  /** The limit this type is checked against; null for donations, which have none. */
  limitSen: number | null
}

export function routeFor(
  d: { type: DeclarationType; valueSen: number; publicOfficial: boolean; hasManager: boolean; headcount?: number | null },
  limits: Limits,
): Route {
  if (d.type === 'donation') return { status: 'pending', steps: ['compliance', 'top_management'], limitSen: null }
  const limitSen = d.type === 'gift' ? limits.giftSen : limits.hospitalitySen
  const people = d.type === 'hospitality' ? Math.max(1, Math.trunc(d.headcount ?? 1)) : 1
  const steps: ApprovalStep[] = []
  if (d.valueSen > limitSen * people) steps.push(d.hasManager ? 'line_manager' : 'compliance')
  if (d.publicOfficial && !steps.includes('compliance')) steps.push('compliance')
  if (d.valueSen > limits.secondApprovalSen) steps.push('top_management')
  return { status: steps.length ? 'pending' : 'noted', steps, limitSen }
}

export const STEP_LABEL: Record<ApprovalStep, string> = {
  line_manager: 'your line manager',
  compliance: 'compliance',
  top_management: 'top management',
}
