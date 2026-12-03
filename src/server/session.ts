// Who is asking, from the session cookie (ticket 03). The request middleware in
// src/start.ts calls this once per request and hands the result to server functions,
// so a request never loads the user twice (ticket 02 carry-forward).
import '@tanstack/react-start/server-only'
import { loadCurrentUser, type CurrentUser } from './access'
import type { Auth } from './auth'
import type { Db } from './db/client'

/**
 * The signed-in person, or null. Null when there's no session, it has expired or was
 * signed out, or the person was deactivated since. Roles are the ones held right now.
 */
export async function viewerFromHeaders(database: Db, a: Auth, headers: Headers): Promise<CurrentUser | null> {
  const session = await a.api.getSession({ headers, query: { disableCookieCache: true } })
  if (!session) return null
  return loadCurrentUser(database, session.user.id)
}

/** What the browser may know about the viewer: enough to draw the menu, nothing more. */
export type ViewerSummary = { id: string; name: string; roles: string[] }

export function summarise(user: CurrentUser | null): ViewerSummary | null {
  return user ? { id: user.id, name: user.name, roles: [...user.roles].sort() } : null
}
