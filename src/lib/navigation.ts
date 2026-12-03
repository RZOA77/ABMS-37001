// Where people go, used by both the server and the browser. None of this is a security
// control on its own: every server function checks the viewer again (brief rule 4).

/** Pages anyone may open without signing in. Everything else needs a session. */
const PUBLIC_PREFIXES = ['/sign-in', '/reset-password', '/speak-up', '/invite', '/api/']

export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PREFIXES.some((p) => pathname === p || pathname.startsWith(p.endsWith('/') ? p : `${p}/`))
}

// Each role's home, as in the mockups. Someone with several roles lands on the first match.
const HOMES: Array<[role: string, path: string]> = [
  ['compliance_officer', '/home/compliance'],
  ['top_management', '/dashboard'],
  ['investigator', '/home/investigator'],
  ['line_manager', '/home'],
  ['admin', '/home/admin'],
  ['staff', '/home/staff'],
]

export function homeFor(roles: readonly string[]): string {
  return HOMES.find(([role]) => roles.includes(role))?.[1] ?? '/profile'
}

/**
 * A path on this site to return to after sign-in, or null. Anything that could leave the
 * site (`//evil.example`, `/\evil.example`, `https://...`, `javascript:`) is refused.
 */
export function safeReturnPath(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2000) return null
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return null
  if (/[\u0000-\u001f]/.test(value)) return null
  const base = 'http://abms.invalid'
  let url: URL
  try {
    url = new URL(value, base)
  } catch {
    return null
  }
  if (url.origin !== base) return null
  if (isPublicPath(url.pathname)) return null
  return `${url.pathname}${url.search}${url.hash}`
}
