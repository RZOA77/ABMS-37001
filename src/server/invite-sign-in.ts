// Accept an invite, then sign straight in (ticket 05), so the person lands on their home without
// typing the password again. Kept out of users.functions.ts so it can be tested
// without a request context (ticket 05 review finding 1).
import '@tanstack/react-start/server-only'
import { APIError } from 'better-auth/api'
import type { Auth } from './auth'
import type { Db } from './db/client'
import { describeError } from './errors'
import { acceptInvite, type InviteRequest } from './users'

export type AcceptedAndSignedIn = {
  email: string
  /** False if the sign-in was refused (for example by a rate limit): the account is made anyway. */
  signedIn: boolean
  /** Set-Cookie headers for the response: the new session, and Better Auth's dont_remember cookie. */
  cookies: string[]
}

/**
 * The sign-in is an ordinary one through Better Auth, with its rate limits and audit event. The
 * person has no authenticator yet, so no code is asked; they can turn one on in My profile.
 */
export async function acceptInviteAndSignIn(
  database: Db,
  a: Auth,
  input: unknown,
  req: InviteRequest,
  headers: Headers,
): Promise<AcceptedAndSignedIn> {
  const accepted = await acceptInvite(database, input, req)
  const password = String((input as { password?: unknown }).password)
  try {
    const result = await a.api.signInEmail({
      body: { email: accepted.email, password, rememberMe: false },
      headers,
      returnHeaders: true,
    })
    const cookies = result.headers.getSetCookie()
    return { email: accepted.email, signedIn: cookies.some((c) => /session_token=[^;]/.test(c)), cookies }
  } catch (err) {
    // The account is made either way; they sign in by hand instead.
    if (!(err instanceof APIError)) console.error(`[users] sign-in after accepting an invite failed ${describeError(err)}`)
    return { email: accepted.email, signedIn: false, cookies: [] }
  }
}
