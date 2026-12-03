// Server environment, checked once on first use. Never import this from browser code:
// nothing here may be exposed with a VITE_ prefix (security checklist item 6).
import '@tanstack/react-start/server-only'
import { z } from 'zod'

const schema = z.object({
  DATABASE_URL: z
    .string({ required_error: 'DATABASE_URL is not set. Copy .env.example to .env and fill it in.' })
    .regex(/^postgres(ql)?:\/\//, 'DATABASE_URL must be a postgres:// connection string'),
})

export type ServerEnv = z.infer<typeof schema>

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
