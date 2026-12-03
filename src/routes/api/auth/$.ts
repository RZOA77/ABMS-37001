// /api/auth/*: Better Auth's endpoints (sign in, sign out, session, reset password).
// The Origin check in src/start.ts runs first; Better Auth checks Origin again itself.
import { createFileRoute } from '@tanstack/react-router'
import { auth, handleAuthRequest } from '../../../server/auth'

export const Route = createFileRoute('/api/auth/$')({
  server: {
    handlers: {
      GET: ({ request }) => handleAuthRequest(auth(), request),
      POST: ({ request }) => handleAuthRequest(auth(), request),
      // Not used, but answered here (404 from the allow-list) rather than falling through
      // to the page renderer (review nit N4).
      PUT: ({ request }) => handleAuthRequest(auth(), request),
      PATCH: ({ request }) => handleAuthRequest(auth(), request),
      DELETE: ({ request }) => handleAuthRequest(auth(), request),
      OPTIONS: ({ request }) => handleAuthRequest(auth(), request),
    },
  },
})
