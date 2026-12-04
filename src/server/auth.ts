// Sign-in, sessions and password reset (ticket 03), with Better Auth (ARCHITECTURE §1).
//
// Better Auth owns passwords, session tokens and reset tokens. ABMS owns people: it reads
// `users` but never creates or edits them (sign-up is off). Around it, this file adds what
// ABMS needs and Better Auth doesn't do on its own:
//   - deactivated accounts can't sign in or reset a password (same answer as a wrong password)
//   - rate limits counted in the database, by email and by IP (security checklist item 4)
//   - "keep me signed in" off: the session ends after 8 hours at most
//   - audit events for sign-in, failed sign-in, sign-out, reset request and reset
//   - no IP address or user agent stored on sessions
//   - ticket 05: two-step sign-in. After a right password, a person with it on gets no session
//     until a code from their authenticator app (or a backup code) is checked. Wrong codes are
//     rate-limited and audited; a code can't be used twice; a deactivated person can't finish.
import '@tanstack/react-start/server-only'
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api'
import { twoFactor } from 'better-auth/plugins/two-factor'
import { and, eq } from 'drizzle-orm'
import { audited } from './audit'
import { db, type Db } from './db/client'
import { authAccounts, authSessions, authTwoFactors, authVerifications, users } from './db/schema'
import { authEnv } from './env'
import { mailerFor, type Mailer } from './mail'
import { originAllowed, originRefused } from './origin'
import { clientIp, hit, LIMITS, rateKey } from './rate-limit'
import { type DeployEnv, PREVIEW_PICK_PATH, previewPick, previewSignInEnabled } from './preview-sign-in'
import { consumeCode, ISSUER, normaliseCode, TOTP_DIGITS, TOTP_PERIOD_SECONDS, WRONG_CODE } from './totp'

export const AUTH_BASE_PATH = '/api/auth'
export const MIN_PASSWORD_LENGTH = 12
export const REMEMBER_SECONDS = 14 * 24 * 60 * 60
export const SHORT_SESSION_SECONDS = 8 * 60 * 60
export const RESET_LINK_SECONDS = 30 * 60

// The answers people see. One message for every failed sign-in, so nobody learns whether
// an account exists, is deactivated, or just had the wrong password (checklist item 9).
export const SIGN_IN_FAILED = 'Email or password is not right.'
export const TOO_MANY_ATTEMPTS = 'Too many attempts. Please wait 15 minutes and try again.'
// Ticket 05: the code step.
export const WRONG_BACKUP_CODE = "That backup code isn't right, or it was already used."
export const SIGN_IN_EXPIRED = 'Your sign-in has expired. Please enter your email and password again.'
export const TOO_MANY_WRONG_CODES = 'Too many wrong codes. Please enter your email and password again.'
/** How long the code step waits after a right password (Better Auth's two_factor cookie). */
export const CODE_STEP_SECONDS = 10 * 60

// The only Better Auth endpoints ABMS uses. Everything else it ships (update-user,
// change-password, revoke-sessions, list-accounts, ...) would change people or sessions
// without an audit event or a rate limit, so the handler answers 404 for it (review N2).
// A feature that needs one later gets its own audited, rate-limited path.
export const ALLOWED_AUTH_ENDPOINTS: ReadonlyArray<readonly [method: string, path: string]> = [
  ['POST', '/sign-in/email'],
  ['POST', '/sign-out'],
  ['GET', '/get-session'],
  ['POST', '/request-password-reset'],
  ['POST', '/reset-password'],
  // Ticket 05: the code step of sign-in. Setup, change and reset are ABMS server functions
  // (src/server/two-factor.ts), so the plugin's enable/disable/get-totp-uri stay off.
  ['POST', '/two-factor/verify-totp'],
  ['POST', '/two-factor/verify-backup-code'],
  // Ticket 05, decision 5: "Try as…" on the preview site. The endpoint itself answers 404
  // unless the deployment is a preview / local dev AND the database is marked development or
  // preview (src/server/preview-sign-in.ts).
  ['POST', PREVIEW_PICK_PATH],
]

/** The code step's endpoints, and how each one is named in audit events. */
const CODE_STEP_PATHS: Record<string, 'totp' | 'backup_code'> = {
  '/two-factor/verify-totp': 'totp',
  '/two-factor/verify-backup-code': 'backup_code',
}

// The same list, the other way round, for Better Auth's own switch (a second layer).
const DISABLED_AUTH_PATHS = [
  '/account-info', '/callback/:id', '/change-email', '/change-password', '/delete-user', '/delete-user/callback',
  '/get-access-token', '/link-social', '/list-accounts', '/list-sessions', '/refresh-token', '/reset-password/:token',
  '/revoke-other-sessions', '/revoke-session', '/revoke-sessions', '/send-verification-email', '/sign-in/social',
  '/sign-up/email', '/unlink-account', '/update-session', '/update-user', '/verify-email', '/verify-password',
  // Ticket 05: the twoFactor plugin's endpoints ABMS doesn't serve.
  '/two-factor/enable', '/two-factor/disable', '/two-factor/get-totp-uri', '/two-factor/generate-backup-codes',
  '/two-factor/send-otp', '/two-factor/verify-otp',
]

export type AuthOptions = {
  database: Db
  secret: string
  baseURL: string
  mailer: Mailer
  /** Where the deployment runs, for preview sign-in. Defaults to process.env; tests pass their own. */
  deployEnv?: () => DeployEnv
}

const processDeployEnv = (): DeployEnv => ({ VERCEL_ENV: process.env.VERCEL_ENV, NODE_ENV: process.env.NODE_ENV })

type Endpoint = { path?: string; body?: Record<string, unknown>; headers?: Headers; request?: Request } | null | undefined

function normaliseEmail(value: unknown) {
  return typeof value === 'string' ? value.trim().toLowerCase() : value
}

async function userByEmail(database: Db, email: unknown) {
  if (typeof email !== 'string') return undefined
  const [row] = await database.select({ id: users.id, active: users.active }).from(users).where(eq(users.email, email))
  return row
}

async function isActive(database: Db, userId: string) {
  const [row] = await database.select({ active: users.active }).from(users).where(eq(users.id, userId))
  return row?.active === true
}

async function personState(database: Db, userId: string) {
  const [row] = await database
    .select({ active: users.active, twoFactorEnabled: users.twoFactorEnabled })
    .from(users)
    .where(eq(users.id, userId))
  return row
}

/**
 * Active and has a password. Reset links are only for these: Better Auth would otherwise
 * create a password for someone who never accepted their invite, skipping it (ticket 04
 * review finding 4). Invited people get a new invite from an admin instead.
 */
async function canReset(database: Db, userId: string) {
  if (!(await isActive(database, userId))) return false
  const [account] = await database
    .select({ id: authAccounts.id })
    .from(authAccounts)
    .where(and(eq(authAccounts.userId, userId), eq(authAccounts.providerId, 'credential')))
  return Boolean(account)
}

function signInFailed() {
  return new APIError('UNAUTHORIZED', { code: 'INVALID_EMAIL_OR_PASSWORD', message: SIGN_IN_FAILED })
}

function tooMany() {
  return new APIError('TOO_MANY_REQUESTS', { code: 'TOO_MANY_ATTEMPTS', message: TOO_MANY_ATTEMPTS })
}

function signInExpired() {
  return new APIError('UNAUTHORIZED', { code: 'SIGN_IN_EXPIRED', message: SIGN_IN_EXPIRED })
}

type HookCtx = Parameters<Parameters<typeof createAuthMiddleware>[0]>[0]

/**
 * The person a code-step request is for: the one whose right password started this sign-in,
 * from Better Auth's signed `two_factor` cookie and the challenge it names. Null if there is
 * none or it has expired.
 */
async function codeStepUser(ctx: HookCtx): Promise<string | null> {
  const cookie = ctx.context.createAuthCookie('two_factor')
  const challenge = await ctx.getSignedCookie(cookie.name, ctx.context.secret)
  if (!challenge) return null
  const found = await ctx.context.internalAdapter.findVerificationValue(challenge)
  return found && new Date(found.expiresAt) > new Date() ? found.value : null
}

// The person found by the before hook, for the after hook (a failed challenge may be gone by then).
const codeStepUsers = new WeakMap<object, string>()

/** Better Auth's code-step errors, in ABMS's words. Anything else passes through unchanged. */
function friendlyCodeError(err: APIError, method: 'totp' | 'backup_code'): APIError {
  switch ((err.body as { code?: string } | undefined)?.code) {
    case 'INVALID_CODE':
      return new APIError('UNAUTHORIZED', { code: 'INVALID_CODE', message: WRONG_CODE })
    case 'INVALID_BACKUP_CODE':
    case 'BACKUP_CODES_NOT_ENABLED':
      return new APIError('UNAUTHORIZED', { code: 'INVALID_CODE', message: method === 'totp' ? WRONG_CODE : WRONG_BACKUP_CODE })
    case 'INVALID_TWO_FACTOR_COOKIE':
    case 'TOTP_NOT_ENABLED':
      return signInExpired()
    case 'TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE':
      return new APIError('BAD_REQUEST', { code: 'TOO_MANY_WRONG_CODES', message: TOO_MANY_WRONG_CODES })
    case 'ACCOUNT_TEMPORARILY_LOCKED':
      return tooMany()
    default:
      return err
  }
}

/** One audit event, on its own: sign-in events change no ABMS record but must be on the trail. */
function recordUserEvent(database: Db, actorId: string | null, userId: string, action: string, after: object) {
  return audited(database, actorId, async (_tx, record) => {
    record({ entityType: 'user', entityId: userId, action, after })
  })
}

export function createAuth({ database, secret, baseURL, mailer, deployEnv = processDeployEnv }: AuthOptions) {
  return betterAuth({
    appName: 'ABMS',
    secret,
    baseURL,
    basePath: AUTH_BASE_PATH,
    disabledPaths: DISABLED_AUTH_PATHS,
    // Only our own address may call the auth API from a browser (Origin check).
    trustedOrigins: [new URL(baseURL).origin],
    database: drizzleAdapter(database, {
      provider: 'pg',
      schema: { users, authAccounts, authSessions, authVerifications, authTwoFactors },
    }),
    plugins: [
      // Ticket 05. Only the sign-in code step is served (ALLOWED_AUTH_ENDPOINTS). No trusted
      // devices (decision 3): the endpoints' bodies are reduced to the code before they run.
      twoFactor({
        issuer: ISSUER,
        twoFactorTable: 'authTwoFactors',
        twoFactorCookieMaxAge: CODE_STEP_SECONDS,
        totpOptions: { digits: TOTP_DIGITS, period: TOTP_PERIOD_SECONDS },
        backupCodeOptions: { storeBackupCodes: 'encrypted' },
      }),
      previewPick(database, deployEnv),
    ],
    user: { modelName: 'users' },
    account: {
      modelName: 'authAccounts',
      // Only email + password for now; nothing may link a second account to a person.
      accountLinking: { enabled: false },
    },
    session: {
      modelName: 'authSessions',
      additionalFields: {
        // See schema.ts: the latest a "keep me signed in" off session may expire. Set here
        // at creation only; never accepted from a request.
        expiresCap: { type: 'date', required: false, input: false },
      },
      expiresIn: REMEMBER_SECONDS,
      updateAge: 24 * 60 * 60,
      // Read the session from the database on every request, so a sign-out elsewhere,
      // a reset or a deactivation takes effect at once.
      cookieCache: { enabled: false },
    },
    verification: {
      modelName: 'authVerifications',
      // A database leak must not hand out working reset links.
      storeIdentifier: 'hashed',
    },
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: MIN_PASSWORD_LENGTH,
      maxPasswordLength: 128,
      resetPasswordTokenExpiresIn: RESET_LINK_SECONDS,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, token }) => {
        // Deactivated or not yet set up (no password): nothing is sent, and the answer on
        // screen is the same as for anyone.
        if (!(await canReset(database, user.id))) return
        await recordUserEvent(database, null, user.id, 'password_reset_requested', { method: 'email_link' })
        const url = new URL('/reset-password', baseURL)
        url.searchParams.set('token', token)
        await mailer({
          to: user.email,
          subject: 'Reset your ABMS password',
          text:
            `Someone asked to reset the password for your ABMS account.\n\n` +
            `To choose a new password, open this link within 30 minutes. It works once:\n${url}\n\n` +
            `If this wasn't you, ignore this email. Your password stays the same.`,
        })
      },
      onPasswordReset: async ({ user }) => {
        await recordUserEvent(database, user.id, user.id, 'password_reset', { method: 'email_link', other_sessions: 'signed_out' })
      },
    },
    // Our own limits, in the database (below). Better Auth's are per server instance.
    rateLimit: { enabled: false },
    advanced: {
      // validateSchema: Better Auth's startup check wants `users` to have the columns it
      // would need to create people (email_verified, image) and nothing else required.
      // Sign-up is off, so it never inserts there; tests/auth.test.ts exercises every
      // auth table instead.
      database: { generateId: 'uuid', validateSchema: false },
      useSecureCookies: baseURL.startsWith('https://'),
      cookiePrefix: 'abms',
      defaultCookieAttributes: { httpOnly: true, sameSite: 'lax', path: '/' },
      ipAddress: { disableIpTracking: true },
    },
    databaseHooks: {
      session: {
        create: {
          before: async (session, ctx) => {
            const endpoint = ctx as Endpoint
            const person = await personState(database, session.userId)
            // Checked again on every request by requireUser(); this stops the session being made at all.
            if (!person?.active) throw signInFailed()
            const codeStep = endpoint?.path ? CODE_STEP_PATHS[endpoint.path] : undefined
            if (endpoint?.path === '/sign-in/email' && person.twoFactorEnabled) {
              // Right password, code still to come. Better Auth deletes this session again
              // straight after (twoFactor plugin) and asks for the code; it never reaches the
              // browser. Kept to one minute in case anything stopped that delete.
              const soon = new Date(Date.now() + 60 * 1000)
              await recordUserEvent(database, session.userId, session.userId, 'sign_in_code_asked', { method: 'password' })
              return { data: { ...session, expiresAt: soon, expiresCap: soon, ipAddress: '', userAgent: '' } }
            }
            // Long only when a sign-in explicitly asked for it; anything else is short (review N3).
            // At the code step, the password step's choice is in Better Auth's signed
            // dont_remember cookie (set when "keep me signed in" was off).
            const remember = codeStep
              ? !(await (ctx as HookCtx).getSignedCookie((ctx as HookCtx).context.authCookies.dontRememberToken.name, (ctx as HookCtx).context.secret))
              : endpoint?.path === '/sign-in/email' && endpoint?.body?.rememberMe === true
            const longest = new Date(Date.now() + (remember ? REMEMBER_SECONDS : SHORT_SESSION_SECONDS) * 1000)
            const expiresAt = session.expiresAt < longest ? session.expiresAt : longest
            // Without "keep me signed in", Better Auth only remembers "short" in a second cookie,
            // and refreshes a session sent without it to 14 days. The cap is kept in the
            // database instead, where a trigger holds expires_at under it (migration 0005).
            const expiresCap = remember ? null : expiresAt
            // Written before the session: if the audit insert fails, nobody is signed in.
            const preview = endpoint?.path === PREVIEW_PICK_PATH
            await recordUserEvent(database, session.userId, session.userId, 'sign_in', {
              method: preview ? 'preview_pick' : codeStep ? `password+${codeStep}` : 'password',
              remember_me: remember,
            })
            return { data: { ...session, expiresAt, expiresCap, ipAddress: '', userAgent: '' } }
          },
        },
        delete: {
          before: async (session, ctx) => {
            if ((ctx as Endpoint)?.path === '/sign-out') {
              await recordUserEvent(database, session.userId, session.userId, 'sign_out', { method: 'button' })
            }
          },
        },
      },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        const headers = ctx.headers ?? ctx.request?.headers ?? new Headers()
        const ip = clientIp(headers)
        if (ctx.path === '/sign-in/email') {
          const email = normaliseEmail(ctx.body?.email)
          const okEmail = await hit(database, rateKey(secret, 'sign-in-email', String(email)), LIMITS.signInEmail)
          const okIp = await hit(database, rateKey(secret, 'sign-in-ip', ip), LIMITS.signInIp)
          if (!okEmail || !okIp) throw tooMany()
          // Remembered only when asked for in so many words; Better Auth's default is to remember (review N3).
          return { context: { body: { ...ctx.body, email, rememberMe: ctx.body?.rememberMe === true } } }
        }
        if (ctx.path === PREVIEW_PICK_PATH) {
          // Off (production, unmarked database): 404 before anything is written, so the live site's
          // endpoint can't add rate_limits rows or spend anyone's sign-in budget (round 5 nit 3).
          if (!(await previewSignInEnabled(database, deployEnv()))) {
            throw new APIError('NOT_FOUND', { code: 'NOT_FOUND', message: 'Not found.' })
          }
          // The same limits as the password sign-in, under the same keys.
          const email = normaliseEmail(ctx.body?.email)
          const okEmail = await hit(database, rateKey(secret, 'sign-in-email', String(email)), LIMITS.signInEmail)
          const okIp = await hit(database, rateKey(secret, 'sign-in-ip', ip), LIMITS.signInIp)
          if (!okEmail || !okIp) throw tooMany()
          return { context: { body: { email } } }
        }
        if (ctx.path === '/request-password-reset') {
          const email = normaliseEmail(ctx.body?.email)
          const okEmail = await hit(database, rateKey(secret, 'reset-email', String(email)), LIMITS.resetRequestEmail)
          const okIp = await hit(database, rateKey(secret, 'reset-ip', ip), LIMITS.resetRequestIp)
          if (!okEmail || !okIp) throw tooMany()
          // The link is built by sendResetPassword above; nothing from the request goes in it.
          return { context: { body: { email } } }
        }
        const codeStep = CODE_STEP_PATHS[ctx.path]
        if (codeStep) {
          // The code step is only for finishing a sign-in. With a session, Better Auth would
          // treat it as a check of a signed-in person's code instead, and could switch two-step
          // on outside ABMS's own setup. Refused.
          if (await getSessionFromCtx(ctx)) {
            throw new APIError('BAD_REQUEST', { code: 'ALREADY_SIGNED_IN', message: 'You are already signed in.' })
          }
          if (!(await hit(database, rateKey(secret, 'two-factor-code-ip', ip), LIMITS.twoFactorCodeIp))) throw tooMany()
          const userId = await codeStepUser(ctx)
          if (!userId) throw signInExpired()
          codeStepUsers.set(ctx.context, userId)
          if (!(await hit(database, rateKey(secret, 'two-factor-code-user', userId), LIMITS.twoFactorCodeUser))) throw tooMany()
          // Deactivated since the password step: the challenge is no good.
          if (!(await isActive(database, userId))) throw signInExpired()
          if (codeStep === 'backup_code') {
            const code = typeof ctx.body?.code === 'string' ? ctx.body.code.trim() : ''
            // Only the code: no trusted device (decision 3), and always a session at the end.
            // Better Auth merges this into the body it received, so the other fields are
            // overridden by name, not just left out.
            return { context: { body: { code, trustDevice: false, disableSession: false } } }
          }
          const code = normaliseCode(ctx.body?.code)
          if (code) {
            // A code is accepted once (done when 3). A right code for a step already used is
            // refused here; a wrong one goes on to Better Auth, which counts it.
            const check = await consumeCode(database, ctx.context.secretConfig, userId, code)
            if (!check.ok && check.reason === 'used') {
              await recordUserEvent(database, null, userId, 'sign_in_code_failed', { method: codeStep, reason: 'code_reused' })
              throw new APIError('UNAUTHORIZED', { code: 'INVALID_CODE', message: WRONG_CODE })
            }
          }
          return { context: { body: { code: code ?? '', trustDevice: false } } }
        }
        if (ctx.path === '/reset-password') {
          if (!(await hit(database, rateKey(secret, 'reset-complete-ip', ip), LIMITS.resetCompleteIp))) throw tooMany()
          // A link sent before a deactivation must not bring the account back. Better Auth
          // looks the token up the same way (hashed) a moment later.
          const token = ctx.body?.token ?? ctx.query?.token
          if (typeof token === 'string') {
            const found = await ctx.context.internalAdapter.findVerificationValue(`reset-password:${token}`)
            if (found && !(await canReset(database, found.value))) {
              throw new APIError('BAD_REQUEST', { code: 'INVALID_TOKEN', message: 'This link has expired or was already used.' })
            }
          }
        }
      }),
      after: createAuthMiddleware(async (ctx) => {
        const codeStep = CODE_STEP_PATHS[ctx.path]
        if (codeStep) {
          const returned = ctx.context.returned
          if (!(returned instanceof APIError)) return
          const userId = codeStepUsers.get(ctx.context)
          if (userId && returned.statusCode !== 429) {
            await recordUserEvent(database, null, userId, 'sign_in_code_failed', { method: codeStep })
          }
          throw friendlyCodeError(returned, codeStep)
        }
        if (ctx.path !== '/sign-in/email') return
        const returned = ctx.context.returned
        if (!(returned instanceof APIError) || returned.statusCode !== 401) return
        // Known accounts only: an unknown email has no one to attach the event to.
        const user = await userByEmail(database, ctx.body?.email)
        if (user) await recordUserEvent(database, null, user.id, 'sign_in_failed', { method: 'password' })
        // Whatever the reason (wrong password, deactivated, no password set), the same answer.
        throw signInFailed()
      }),
    },
  })
}

export type Auth = ReturnType<typeof createAuth>

let instance: Auth | undefined

/** The app's auth, configured from the environment on first use. */
export function auth(): Auth {
  if (!instance) {
    const env = authEnv()
    instance = createAuth({
      database: db(),
      secret: env.BETTER_AUTH_SECRET,
      baseURL: env.BETTER_AUTH_URL,
      mailer: mailerFor(env.MAIL_TRANSPORT),
    })
  }
  return instance
}

// A known email costs a token insert and an email; an unknown one costs neither. Answering
// every reset request after the same minimum time stops that revealing who has an account.
export const RESET_REQUEST_MIN_MS = 800


/**
 * The /api/auth handler: Better Auth, behind our own Origin check (Better Auth checks Origin
 * only when a cookie is sent, so a cross-site sign-in would otherwise get through), with
 * session tokens taken out of response bodies, and a constant-time floor on reset requests.
 */
export async function handleAuthRequest(a: Auth, request: Request): Promise<Response> {
  if (!originAllowed(request, [new URL(a.options.baseURL as string).origin])) return originRefused()
  const path = new URL(request.url).pathname.slice(AUTH_BASE_PATH.length)
  if (!ALLOWED_AUTH_ENDPOINTS.some(([m, p]) => m === request.method.toUpperCase() && p === path)) {
    return Response.json({ error: 'Not found.' }, { status: 404 })
  }
  const started = Date.now()
  const response = await a.handler(request)
  if (request.method === 'POST' && path === '/request-password-reset') {
    const wait = RESET_REQUEST_MIN_MS - (Date.now() - started)
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait))
  }
  if (path === '/sign-in/email' || path === '/get-session' || path === PREVIEW_PICK_PATH || CODE_STEP_PATHS[path]) {
    return withoutTokens(response)
  }
  return response
}

/**
 * The session token lives in an HttpOnly cookie; page scripts have no use for it, so it is
 * removed from the JSON Better Auth returns (sign-in, get-session and the code step).
 */
async function withoutTokens(response: Response): Promise<Response> {
  if (!response.headers.get('content-type')?.includes('application/json')) return response
  const text = await response.text()
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    return new Response(text, response)
  }
  const strip = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(strip)
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).filter(([k]) => k !== 'token').map(([k, v]) => [k, strip(v)]))
    }
    return value
  }
  const headers = new Headers(response.headers)
  headers.delete('content-length')
  return new Response(JSON.stringify(strip(body)), { status: response.status, statusText: response.statusText, headers })
}
