// Who is asking, from the session cookie (ticket 03). `requireViewer()` (viewer.ts) calls this
// once per request and reuses the answer, so a request never loads the user twice (ticket 02
// carry-forward).
import '@tanstack/react-start/server-only'
import { loadCurrentUser, type CurrentUser } from './access'
import type { Auth } from './auth'
import type { Db } from './db/client'

/** The signed-in person and the id of the session they are using. */
export type SignedIn = { user: CurrentUser; sessionId: string }

/**
 * The signed-in person, or null. Null when there's no session, it has expired or was
 * signed out, or the person was deactivated since. Roles are the ones held right now.
 * Two-step sign-in may still need setting up: check `user.twoFactorEnabled` (requireViewer does).
 */
export async function signedInFromHeaders(database: Db, a: Auth, headers: Headers): Promise<SignedIn | null> {
  const session = await a.api.getSession({ headers, query: { disableCookieCache: true } })
  if (!session) return null
  const user = await loadCurrentUser(database, session.user.id)
  return user ? { user, sessionId: session.session.id } : null
}

export async function viewerFromHeaders(database: Db, a: Auth, headers: Headers): Promise<CurrentUser | null> {
  return (await signedInFromHeaders(database, a, headers))?.user ?? null
}

/** What the browser may know about the viewer: enough to draw the menu, nothing more. */
export type ViewerSummary = { id: string; name: string; roles: string[]; setupRequired: boolean }

export function summarise(user: CurrentUser | null): ViewerSummary | null {
  return user ? { id: user.id, name: user.name, roles: [...user.roles].sort(), setupRequired: !user.twoFactorEnabled } : null
}
