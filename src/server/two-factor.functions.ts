// Server functions for two-step sign-in (ticket 05): My profile's two-step card (turn on, use a
// new phone, turn off) and the admin reset on user detail. The rules and their tests live in
// src/server/two-factor.ts; these only find the viewer and pass the request's details in.
import { createServerFn } from '@tanstack/react-start'
import { getRequest, setResponseStatus } from '@tanstack/react-start/server'
import { auth } from './auth'
import { db } from './db/client'
import { authEnv } from './env'
import { toErrorResponse, type ErrorBody } from './errors'
import { clientIp } from './rate-limit'
import * as twoStep from './two-factor'
import { requireViewer, requireViewerSession } from './viewer'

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

/** Turning two-step on: password first. POST: it writes a new secret (and an audit event). */
export const startSetupFn = createServerFn({ method: 'POST' })
  .validator(passThrough)
  .handler(({ data }) => act(async () => ({ secret: await twoStep.startSetup(db(), await requireViewer(), data, await deps()) })))

/** Moving to a new phone: password and a current code first. Two-step must already be on. */
export const startChangeFn = createServerFn({ method: 'POST' })
  .validator(passThrough)
  .handler(({ data }) => act(async () => ({ secret: await twoStep.startChange(db(), await requireViewer(), data, await deps()) })))

/** The first code from the new secret: turns two-step on (or completes the move). */
export const finishSetupFn = createServerFn({ method: 'POST' })
  .validator(passThrough)
  .handler(({ data }) =>
    act(async () => {
      const { user, sessionId } = await requireViewerSession()
      return twoStep.finishSetup(db(), user, sessionId, data, await deps())
    }),
  )

/** Turning two-step off: password and a current code. */
export const turnOffTwoFactorFn = createServerFn({ method: 'POST' })
  .validator(passThrough)
  .handler(({ data }) =>
    act(async () => {
      const { user, sessionId } = await requireViewerSession()
      return twoStep.turnOffTwoFactor(db(), user, sessionId, data, await deps())
    }),
  )

/** Admin, on someone else's user detail. */
export const resetTwoFactorFn = createServerFn({ method: 'POST' })
  .validator(passThrough)
  .handler(({ data }) => act(async () => twoStep.resetTwoFactor(db(), await requireViewer(), data)))
