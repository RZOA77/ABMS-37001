// Server functions for the user admin screens (ticket 04) and My profile. Each one starts
// with requireViewer() (ARCHITECTURE §5 rule 4); the access rule and validation live in
// src/server/users.ts, where the tests exercise them directly.
//
// Pages load with GET functions: a refused or missing record becomes the router's 404, and
// "not signed in" goes to sign-in. Forms use POST functions that answer with an
// ActionResult and the matching HTTP status, never a stack trace (checklist item 8).
import { notFound, redirect } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { appendResponseHeader, getRequest, setResponseStatus } from '@tanstack/react-start/server'
import { APIError } from 'better-auth/api'
import { auth } from './auth'
import { db } from './db/client'
import { authEnv } from './env'
import { describeError, NotFoundError, toErrorResponse, TwoFactorSetupRequiredError, UnauthenticatedError, UserError, type ErrorBody } from './errors'
import { mailerFor } from './mail'
import { clientIp } from './rate-limit'
import * as people from './users'
import { requireViewer } from './viewer'

export type ActionResult<T> = ({ ok: true } & T) | ({ ok: false } & ErrorBody)

/** For page loaders: 404 and sign-in are the router's, anything else a generic error. */
async function load<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (err) {
    if (err instanceof NotFoundError) throw notFound()
    if (err instanceof UnauthenticatedError) throw redirect({ to: '/sign-in' })
    if (err instanceof TwoFactorSetupRequiredError) throw redirect({ to: '/two-step-setup' })
    const { body } = toErrorResponse(err, 'users')
    throw new Error(body.error)
  }
}

/** For forms: a result the page can show, with the right status. */
async function act<T extends object>(work: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, ...(await work()) }
  } catch (err) {
    const { status, body } = toErrorResponse(err, 'users')
    setResponseStatus(status)
    return { ok: false, ...body }
  }
}

const inviteDeps = () => {
  const env = authEnv()
  return { mailer: mailerFor(env.MAIL_TRANSPORT), baseURL: env.BETTER_AUTH_URL }
}

const inviteRequest = () => ({ secret: authEnv().BETTER_AUTH_SECRET, ip: clientIp(getRequest().headers) })

const passThrough = (data: unknown) => data

// --- Reads ------------------------------------------------------------------------------

export const listUsersFn = createServerFn({ method: 'GET' }).handler(() =>
  load(async () => people.listUsers(db(), await requireViewer())),
)

export const getUserDetailFn = createServerFn({ method: 'GET' })
  .validator(passThrough)
  .handler(({ data }) =>
    load(async () => {
      const { options, ...detail } = await people.getUserDetail(db(), await requireViewer(), data)
      return { detail, options }
    }),
  )

export const getUserFormOptionsFn = createServerFn({ method: 'GET' }).handler(() =>
  load(async () => people.getUserFormOptions(db(), await requireViewer())),
)

export const getMyProfileFn = createServerFn({ method: 'GET' }).handler(() =>
  load(async () => {
    const viewer = await requireViewer()
    return people.getUserProfile(db(), viewer, viewer.id)
  }),
)

// --- Admin actions ----------------------------------------------------------------------

export const updateUserFn = createServerFn({ method: 'POST' })
  .validator(passThrough)
  .handler(({ data }) => act(async () => people.updateUser(db(), await requireViewer(), data)))

export const deactivateUserFn = createServerFn({ method: 'POST' })
  .validator(passThrough)
  .handler(({ data }) => act(async () => people.deactivateUser(db(), await requireViewer(), data)))

export const reactivateUserFn = createServerFn({ method: 'POST' })
  .validator(passThrough)
  .handler(({ data }) => act(async () => people.reactivateUser(db(), await requireViewer(), data)))

export const inviteUserFn = createServerFn({ method: 'POST' })
  .validator(passThrough)
  .handler(({ data }) => act(async () => people.inviteUser(db(), await requireViewer(), data, inviteDeps())))

export const resendInviteFn = createServerFn({ method: 'POST' })
  .validator(passThrough)
  .handler(({ data }) => act(async () => people.resendInvite(db(), await requireViewer(), data, inviteDeps())))

export const sendResetLinkFn = createServerFn({ method: 'POST' })
  .validator(passThrough)
  .handler(({ data }) =>
    act(async () =>
      people.sendResetLink(db(), await requireViewer(), data, async (email) => {
        try {
          await auth().api.requestPasswordReset({ body: { email }, headers: getRequest().headers })
        } catch (err) {
          if (err instanceof APIError && err.statusCode === 429) {
            throw new UserError('Too many reset links were sent for this person recently. Try again in an hour.')
          }
          throw err
        }
      }),
    ),
  )

// --- Accept invite (signed out) ---------------------------------------------------------

/**
 * What the invite page shows. POST, though it only reads: the rate-limit counter is a write
 * (no change on GET, checklist item 5), and the token stays out of URLs and request logs.
 */
export const getInviteFn = createServerFn({ method: 'POST' })
  .validator(passThrough)
  .handler(({ data }) => act(async () => ({ invite: await people.getInvite(db(), data, inviteRequest()) })))

/**
 * Accept, then sign straight in, so the person goes on to set up two-step sign-in (ticket 05,
 * AcceptInvite mockup "Step 2 of 2"). The sign-in is an ordinary one through Better Auth, with
 * its rate limits and audit event; the session it makes can only set two-step up. If it is
 * refused (for example by a rate limit), the account is still made: `signedIn` is false and the
 * page sends them to sign in, which leads to the same setup.
 */
export const acceptInviteFn = createServerFn({ method: 'POST' })
  .validator(passThrough)
  .handler(({ data }) =>
    act(async () => {
      const accepted = await people.acceptInvite(db(), data, inviteRequest())
      const password = (data as { password?: unknown }).password
      let signedIn = false
      try {
        const { headers } = await auth().api.signInEmail({
          body: { email: accepted.email, password: String(password), rememberMe: false },
          headers: getRequest().headers,
          returnHeaders: true,
        })
        for (const cookie of headers.getSetCookie()) appendResponseHeader('set-cookie', cookie)
        signedIn = true
      } catch (err) {
        // The account is made either way; they sign in by hand instead.
        if (!(err instanceof APIError)) console.error(`[users] sign-in after accepting an invite failed ${describeError(err)}`)
      }
      return { ...accepted, signedIn }
    }),
  )
