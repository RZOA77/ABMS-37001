// How server functions answer pages (ticket 04, shared from ticket 05). Pages load with GET
// functions wrapped in load(): a refused or missing record becomes the router's 404, and
// "not signed in" goes to sign-in. Forms use POST functions wrapped in act(), which answer
// with an ActionResult and the matching HTTP status, never a stack trace (checklist item 8).
import '@tanstack/react-start/server-only'
import { notFound, redirect } from '@tanstack/react-router'
import { setResponseStatus } from '@tanstack/react-start/server'
import { NotFoundError, toErrorResponse, UnauthenticatedError, type ErrorBody } from './errors'

export type ActionResult<T> = ({ ok: true } & T) | ({ ok: false } & ErrorBody)

/** For page loaders: 404 and sign-in are the router's, anything else a generic error. */
export async function load<T>(scope: string, work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (err) {
    if (err instanceof NotFoundError) throw notFound()
    if (err instanceof UnauthenticatedError) throw redirect({ to: '/sign-in' })
    const { body } = toErrorResponse(err, scope)
    throw new Error(body.error)
  }
}

/** For forms: a result the page can show, with the right status. */
export async function act<T extends object>(scope: string, work: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, ...(await work()) }
  } catch (err) {
    const { status, body } = toErrorResponse(err, scope)
    setResponseStatus(status)
    return { ok: false, ...body }
  }
}

/** Server functions validate inside the server module with Zod; this only hands the data on. */
export const passThrough = (data: unknown) => data
