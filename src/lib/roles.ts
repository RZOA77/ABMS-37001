// How roles and statuses read on screen. Shared by the user admin pages and My profile.
export const ROLE_LABELS: Record<string, { label: string; hint: string }> = {
  staff: { label: 'Staff', hint: 'Everyone has this. Declare, acknowledge policies.' },
  line_manager: { label: 'Line manager', hint: 'Approves declarations from their direct reports.' },
  compliance_officer: { label: 'Compliance officer', hint: 'Runs the registers, assigns cases, exports evidence.' },
  investigator: { label: 'Investigator', hint: 'Sees only cases assigned to them.' },
  top_management: { label: 'Top management', hint: 'Dashboard and approvals for high-risk third parties.' },
  admin: { label: 'Administrator', hint: 'Manages accounts only. Cannot see cases, declarations or reporter identity.' },
}

/** Every role but staff, in the order the forms list them. */
export const EXTRA_ROLES = ['line_manager', 'compliance_officer', 'investigator', 'top_management', 'admin'] as const

/** Roles that can see whistleblowing cases: the forms warn about conflicts of interest. */
export const CASE_ROLES = ['compliance_officer', 'investigator']

export const roleLabel = (role: string) => ROLE_LABELS[role]?.label ?? role

export const STATUS = {
  active: { label: 'Active', tone: 'ok' },
  invited: { label: 'Invited', tone: 'info' },
  deactivated: { label: 'Deactivated', tone: 'no' },
} as const

export function formatDateTime(value: Date | string | null | undefined) {
  if (!value) return null
  return new Date(value).toLocaleString('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kuala_Lumpur',
  })
}

export function formatDate(value: Date | string | null | undefined) {
  if (!value) return null
  return new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kuala_Lumpur' })
}

type ShellRole = 'staff' | 'manager' | 'compliance' | 'investigator' | 'management' | 'admin'
const SHELL_ORDER: Array<[string, ShellRole]> = [
  ['compliance_officer', 'compliance'],
  ['top_management', 'management'],
  ['investigator', 'investigator'],
  ['line_manager', 'manager'],
  ['admin', 'admin'],
]

/** Which menu a page shared by every role shows the signed-in person (same order as their home). */
export function shellRoleFor(roles: readonly string[] | undefined): ShellRole {
  return SHELL_ORDER.find(([role]) => roles?.includes(role))?.[1] ?? 'staff'
}
