// Server environment, checked once on first use. Never import this from browser code:
// nothing here may be exposed with a VITE_ prefix (security checklist item 6).
import '@tanstack/react-start/server-only'
import { z } from 'zod'

const schema = z.object({
  DATABASE_URL: z
    .string({ error: (issue) => (issue.input === undefined ? 'DATABASE_URL is not set. Copy .env.example to .env and fill it in.' : undefined) })
    .regex(/^postgres(ql)?:\/\//, 'DATABASE_URL must be a postgres:// connection string'),
})

export type ServerEnv = z.infer<typeof schema>

// Sign-in (ticket 03). Separate from serverEnv() so the health check and scripts don't need it.
const authSchema = z
  .object({
    BETTER_AUTH_SECRET: z
      .string({ error: (issue) => (issue.input === undefined ? 'BETTER_AUTH_SECRET is not set. Generate one with: openssl rand -base64 32' : undefined) })
      .min(32, 'BETTER_AUTH_SECRET must be at least 32 characters'),
    // The app's public address: reset links point here, and cookies are Secure when it is https.
    BETTER_AUTH_URL: z.url({
      error: (issue) =>
        issue.input === undefined
          ? 'BETTER_AUTH_URL is not set (for example http://localhost:3000).'
          : 'BETTER_AUTH_URL must be a full URL such as https://abms.example.com.my',
    }),
    MAIL_TRANSPORT: z.enum(['console', 'none']).default('none'),
    NODE_ENV: z.string().optional(),
    VERCEL_ENV: z.string().optional(),
  })
  .refine(
    (e) => !(e.MAIL_TRANSPORT === 'console' && (e.NODE_ENV === 'production' || e.VERCEL_ENV)),
    'MAIL_TRANSPORT=console prints reset links to the log; it is for local development only',
  )

export type AuthEnv = z.infer<typeof authSchema>

let cachedAuth: AuthEnv | undefined

export function authEnv(): AuthEnv {
  if (!cachedAuth) {
    const parsed = authSchema.safeParse(process.env)
    if (!parsed.success) {
      throw new Error(`Server configuration error: ${parsed.error.issues.map((i) => i.message).join('; ')}`)
    }
    cachedAuth = parsed.data
  }
  return cachedAuth
}

let cached: ServerEnv | undefined

export function serverEnv(): ServerEnv {
  if (!cached) {
    const parsed = schema.safeParse(process.env)
    if (!parsed.success) {
      // Name the variable, never print its value.
      throw new Error(`Server configuration error: ${parsed.error.issues.map((i) => i.message).join('; ')}`)
    }
    cached = parsed.data
  }
  return cached
}
