// Errors the app shows to people, and the one place unknown errors become a
// generic message with a reference code (security checklist item 8).
import '@tanstack/react-start/server-only'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'

/** Not signed in, or the account is deactivated. Ticket 03 turns this into a sign-in redirect. */
export class UnauthenticatedError extends Error {
  constructor() {
    super('Please sign in.')
    this.name = 'UnauthenticatedError'
  }
}

/**
 * Signed in, but two-step sign-in isn't set up yet (ticket 05). Everyone must have it, so the
 * only things such a session may do are set it up and sign out. Pages send them to /two-step-setup.
 */
export class TwoFactorSetupRequiredError extends Error {
  constructor() {
    super('Set up two-step sign-in first.')
    this.name = 'TwoFactorSetupRequiredError'
  }
}

/**
 * The record doesn't exist, or this person may not know it exists (brief rule 4).
 * The two are deliberately indistinguishable: same status, same message.
 */
export class NotFoundError extends Error {
  constructor() {
    super('Not found.')
    this.name = 'NotFoundError'
  }
}

/** A request that is allowed but can't be done as asked; the message is safe to show. */
export class UserError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 409 | 429 = 400,
  ) {
    super(message)
    this.name = 'UserError'
  }
}

/** Input failed validation. Carries field paths and messages only, never the values sent. */
export class ValidationError extends Error {
  constructor(readonly issues: Array<{ path: string; message: string }>) {
    super('Some fields need attention.')
    this.name = 'ValidationError'
  }
}

// Zod's default messages for some issues describe what was sent. Replace those so a
// response or log never echoes user input. Messages written in a schema (`.min(1, '...')`)
// take precedence over this function and are used as written.
const noEchoMessages: z.core.$ZodErrorMap = (issue) => {
  switch (issue.code) {
    case 'invalid_value':
      // Enums and literals: list what is allowed, never what was sent.
      return issue.values.length > 1 ? `Must be one of: ${issue.values.join(', ')}.` : 'Invalid value.'
    case 'invalid_type':
      return issue.input === undefined ? 'Required.' : `Expected ${issue.expected}.`
    case 'unrecognized_keys':
      return 'Unexpected field.'
    default:
      return undefined
  }
}

/** Parse server input with Zod (security checklist item 2). */
export function parseInput<S extends z.ZodType>(schema: S, input: unknown): z.infer<S> {
  const parsed = schema.safeParse(input, { error: noEchoMessages })
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues.map((i) => ({ path: i.path.map(String).join('.'), message: i.message })))
  }
  return parsed.data
}

export function newReference() {
  return randomUUID().slice(0, 8).toUpperCase()
}

/**
 * Error name and code only: driver messages can contain a host, user name or the
 * values from a failed row, and error text can echo user input.
 */
export function describeError(err: unknown) {
  const e = err as { name?: unknown; code?: unknown; constraint_name?: unknown; errors?: Array<{ code?: unknown }> }
  const kind = typeof e?.name === 'string' ? e.name : 'UnknownError'
  const code = e?.code ?? e?.errors?.find((x) => x?.code)?.code ?? '-'
  const constraint = typeof e?.constraint_name === 'string' ? ` constraint=${e.constraint_name}` : ''
  return `kind=${kind} code=${String(code)}${constraint}`
}

export type ErrorBody =
  | { error: string; issues?: Array<{ path: string; message: string }> }
  | { error: string; reference: string }

/** Turn any error into a status and a body that is safe to send to the browser. */
export function toErrorResponse(err: unknown, scope: string): { status: number; body: ErrorBody } {
  if (err instanceof NotFoundError) return { status: 404, body: { error: err.message } }
  if (err instanceof UnauthenticatedError) return { status: 401, body: { error: err.message } }
  if (err instanceof TwoFactorSetupRequiredError) return { status: 403, body: { error: err.message } }
  if (err instanceof ValidationError) return { status: 400, body: { error: err.message, issues: err.issues } }
  if (err instanceof UserError) return { status: err.status, body: { error: err.message } }
  const reference = newReference()
  console.error(`[${scope}] unexpected error ref=${reference} ${describeError(err)}`)
  return {
    status: 500,
    body: { error: `Something went wrong. Please try again, or quote reference ${reference}.`, reference },
  }
}
