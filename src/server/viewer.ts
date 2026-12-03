// The signed-in person for the request being handled. Server functions and server routes
// call `requireViewer()` instead of passing ids around; it loads the session and the user
// once per request and reuses the answer (ticket 02 carry-forward).
import '@tanstack/react-start/server-only'
import { getRequest } from '@tanstack/react-start/server'
import type { CurrentUser } from './access'
import { auth } from './auth'
import { db } from './db/client'
import { UnauthenticatedError } from './errors'
import { viewerFromHeaders } from './session'

const perRequest = new WeakMap<Request, Promise<CurrentUser | null>>()

/** The signed-in, active person, or null. Loaded at most once per request. */
export function currentViewer(): Promise<CurrentUser | null> {
  const request = getRequest()
  let viewer = perRequest.get(request)
  if (!viewer) {
    viewer = viewerFromHeaders(db(), auth(), request.headers)
    perRequest.set(request, viewer)
  }
  return viewer
}

/** As currentViewer(), but not signed in is an UnauthenticatedError (401, then sign-in). */
export async function requireViewer(): Promise<CurrentUser> {
  const viewer = await currentViewer()
  if (!viewer) throw new UnauthenticatedError()
  return viewer
}
