// POST /api/policies/publish: compliance publishes a policy version with its PDF (ticket 05).
// A server route rather than a server function because the body is multipart form data.
// Signed-in only (not in PUBLIC_PREFIXES); the Origin check in src/start.ts runs first, and
// publishFromRequest checks the role before reading the body.
import { createFileRoute } from '@tanstack/react-router'
import { db } from '../../../server/db/client'
import { authEnv } from '../../../server/env'
import { toErrorResponse } from '../../../server/errors'
import { fileStore } from '../../../server/files'
import { publishFromRequest } from '../../../server/policies'
import { requireViewer } from '../../../server/viewer'

export const Route = createFileRoute('/api/policies/publish')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const result = await publishFromRequest(db(), await requireViewer(), request, {
            store: fileStore(),
            secret: authEnv().BETTER_AUTH_SECRET,
          })
          return Response.json({ ok: true, ...result }, { headers: { 'Cache-Control': 'no-store' } })
        } catch (err) {
          const { status, body } = toErrorResponse(err, 'policies')
          return Response.json({ ok: false, ...body }, { status, headers: { 'Cache-Control': 'no-store' } })
        }
      },
    },
  },
})
