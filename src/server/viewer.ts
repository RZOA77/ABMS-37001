// The signed-in person for the request being handled. Server functions and server routes
// call `requireViewer()` instead of passing ids around; it loads the session and the user
// once per request and reuses the answer (ticket 02 carry-forward).
//
// Ticket 05: everyone must use two-step sign-in. Someone signed in without it set up (seeded
// people, people invited before ticket 05, people an admin reset) may only set it up:
// requireViewer() refuses them, and only the setup functions use requireViewerForSetup().
import '@tanstack/react-start/server-only'
import { getRequest } from '@tanstack/react-start/server'
import { type CurrentUser, requireTwoFactorOn } from './access'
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

/** The signed-in, active person, or null, whether or not two-step is set up. Loaded at most once per request. */
export async function currentViewer(): Promise<CurrentUser | null> {
  return (await signedIn())?.user ?? null
}

/**
 * The signed-in person, with two-step sign-in on. Not signed in is an UnauthenticatedError
 * (401, then sign-in); two-step not set up is a TwoFactorSetupRequiredError (to the setup page).
 */
export async function requireViewer(): Promise<CurrentUser> {
  const viewer = await currentViewer()
  if (!viewer) throw new UnauthenticatedError()
  return requireTwoFactorOn(viewer)
}

/** Only for setting up two-step sign-in: the person and their session, set up or not. */
export async function requireViewerForSetup(): Promise<SignedIn> {
  const found = await signedIn()
  if (!found) throw new UnauthenticatedError()
  return found
}
