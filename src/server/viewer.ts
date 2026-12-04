// The signed-in person for the request being handled. Server functions and server routes
// call `requireViewer()` instead of passing ids around; it loads the session and the user
// once per request and reuses the answer (ticket 02 carry-forward).
import '@tanstack/react-start/server-only'
import { getRequest } from '@tanstack/react-start/server'
import type { CurrentUser } from './access'
import { auth } from './auth'
import { db } from './db/client'
import { UnauthenticatedError } from './errors'
import { signedInFromHeaders, type SignedIn } from './session'

const perRequest = new WeakMap<Request, Promise<SignedIn | null>>()

function signedIn(): Promise<SignedIn | null> {
  const request = getRequest()
  let found = perRequest.get(request)
  if (!found) {
    found = signedInFromHeaders(db(), auth(), request.headers)
    perRequest.set(request, found)
  }
  return found
}

/** The signed-in, active person, or null. Loaded at most once per request. */
export async function currentViewer(): Promise<CurrentUser | null> {
  return (await signedIn())?.user ?? null
}

/** As currentViewer(), but not signed in is an UnauthenticatedError (401, then sign-in). */
export async function requireViewer(): Promise<CurrentUser> {
  const viewer = await currentViewer()
  if (!viewer) throw new UnauthenticatedError()
  return viewer
}

/**
 * As requireViewer(), with the id of the session in use. Ticket 05: turning two-step sign-in
 * on, changing it or turning it off ends the person's other sessions, but not this one.
 */
export async function requireViewerSession(): Promise<SignedIn> {
  const found = await signedIn()
  if (!found) throw new UnauthenticatedError()
  return found
}
