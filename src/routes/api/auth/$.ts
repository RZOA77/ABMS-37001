// /api/auth/*: Better Auth's endpoints (sign in, sign out, session, reset password).
// The Origin check in src/start.ts runs first; Better Auth checks Origin again itself.
import { createFileRoute } from '@tanstack/react-router'
import { auth, handleAuthRequest } from '../../../server/auth'

export const Route = createFileRoute('/api/auth/$')({
  server: {
    handlers: {
      GET: ({ request }) => handleAuthRequest(auth(), request),
      POST: ({ request }) => handleAuthRequest(auth(), request),
    },
  },
})
