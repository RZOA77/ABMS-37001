// Server functions for two-step sign-in (ticket 05): the setup page, My profile's "use a new
// phone", and the admin reset on user detail. The rules and their tests live in
// src/server/two-factor.ts; these only find the viewer and pass the request's details in.
//
// Setup is the one place a person without two-step may act, so those functions use
// requireViewerForSetup(); everything else uses requireViewer() as usual.
import { redirect } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { getRequest, setResponseStatus } from '@tanstack/react-start/server'
import { auth } from './auth'
import { db } from './db/client'
import { authEnv } from './env'
import { toErrorResponse, UnauthenticatedError, type ErrorBody } from './errors'
import { clientIp } from './rate-limit'
import * as twoStep from './two-factor'
import { requireViewer, requireViewerForSetup } from './viewer'

type ActionResult<T> = ({ ok: true } & T) | ({ ok: false } & ErrorBody)

async function act<T extends object>(work: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, ...(await work()) }
  } catch (err) {
    const { status, body } = toErrorResponse(err, 'two-factor')
    setResponseStatus(status)
    return { ok: false, ...body }
  }
}

async function deps(): Promise<twoStep.TwoFactorDeps> {
  return {
    key: (await auth().$context).secretConfig,
    rateSecret: authEnv().BETTER_AUTH_SECRET,
    ip: clientIp(getRequest().headers),
  }
}

const passThrough = (data: unknown) => data

/** What the setup page needs: whether two-step is already on, and the email the app will show. */
export const getTwoStepSetupFn = createServerFn({ method: 'GET' }).handler(async () => {
  try {
    const { user } = await requireViewerForSetup()
    return { enabled: user.twoFactorEnabled, email: user.email }
  } catch (err) {
    if (err instanceof UnauthenticatedError) throw redirect({ to: '/sign-in' })
    throw err
  }
})

/** First setup. POST: it writes a new secret (and an audit event). */
export const startSetupFn = createServerFn({ method: 'POST' }).handler(() =>
  act(async () => ({ secret: await twoStep.startSetup(db(), (await requireViewerForSetup()).user, await deps()) })),
)

/** Moving to a new phone: password and a current code first. Two-step must already be on. */
export const startChangeFn = createServerFn({ method: 'POST' })
  .validator(passThrough)
  .handler(({ data }) => act(async () => ({ secret: await twoStep.startChange(db(), await requireViewer(), data, await deps()) })))

/** The first code from the new secret: turns two-step on (or completes the move). */
export const finishSetupFn = createServerFn({ method: 'POST' })
  .validator(passThrough)
  .handler(({ data }) =>
    act(async () => {
      const { user, sessionId } = await requireViewerForSetup()
      return twoStep.finishSetup(db(), user, sessionId, data, await deps())
    }),
  )

/** Admin, on someone else's user detail. */
export const resetTwoFactorFn = createServerFn({ method: 'POST' })
  .validator(passThrough)
  .handler(({ data }) => act(async () => twoStep.resetTwoFactor(db(), await requireViewer(), data)))
