// Server functions for the user admin screens (ticket 04) and My profile. Each one starts
// with requireViewer() (ARCHITECTURE §5 rule 4); the access rule and validation live in
// src/server/users.ts, where the tests exercise them directly.
//
// Pages load with GET functions and forms use POST functions (src/server/actions.ts).
import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import { APIError } from 'better-auth/api'
import { auth } from './auth'
import { db } from './db/client'
import { authEnv } from './env'
import { act as actAs, load as loadAs, passThrough } from './actions'
import { UserError } from './errors'
import { mailerFor } from './mail'
import { clientIp } from './rate-limit'
import * as people from './users'
import { requireViewer } from './viewer'

const load = <T,>(work: () => Promise<T>) => loadAs('users', work)
const act = <T extends object>(work: () => Promise<T>) => actAs('users', work)

const inviteDeps = () => {
  const env = authEnv()
  return { mailer: mailerFor(env.MAIL_TRANSPORT), baseURL: env.BETTER_AUTH_URL }
}

const inviteRequest = () => ({ secret: authEnv().BETTER_AUTH_SECRET, ip: clientIp(getRequest().headers) })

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

export const acceptInviteFn = createServerFn({ method: 'POST' })
  .validator(passThrough)
  .handler(({ data }) => act(async () => people.acceptInvite(db(), data, inviteRequest())))
