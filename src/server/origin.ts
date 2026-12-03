// Security checklist item 5: a request that can change something must come from our own
// pages. Browsers send Origin on every POST, PUT, PATCH and DELETE, and a page on another
// site can't fake it, so "Origin is missing or isn't us" means refuse.
import '@tanstack/react-start/server-only'

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

/**
 * True when the request is safe to run. `allowed` is our public origin (BETTER_AUTH_URL);
 * the request's own origin is accepted too, for preview deployments with their own URL.
 */
export function originAllowed(request: Request, allowed: string[]): boolean {
  if (SAFE_METHODS.has(request.method.toUpperCase())) return true
  const origin = request.headers.get('origin')
  if (!origin || origin === 'null') return false
  const own = new URL(request.url).origin
  return origin === own || allowed.includes(origin)
}

export function originRefused() {
  return Response.json({ error: 'This request came from another site, so it was refused.' }, { status: 403 })
}
