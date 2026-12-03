// The browser side of sign-in. It only calls our own /api/auth endpoints; no secret here.
import { createAuthClient } from 'better-auth/client'

export const authClient = createAuthClient({ basePath: '/api/auth' })

/** The message to show for a failed auth call: the server's own wording, or a safe fallback. */
export function authErrorMessage(error: { message?: string; status?: number } | null | undefined): string {
  if (error?.status === 403) return 'This page is out of date. Reload it and try again.'
  return error?.message || 'Something went wrong. Please try again.'
}
