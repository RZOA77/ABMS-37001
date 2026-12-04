// POST /api/declarations/submit: a staff member declares a gift, hospitality or donation, with an
// optional receipt (ticket 06). Multipart, so a server route. Signed-in only; the Origin check in
// src/start.ts runs first.
import { createFileRoute } from '@tanstack/react-router'
import { submitFromRequest } from '../../../server/declarations'
import { db } from '../../../server/db/client'
import { authEnv } from '../../../server/env'
import { toErrorResponse } from '../../../server/errors'
import { fileStore } from '../../../server/files'
import { mailerFor } from '../../../server/mail'
import { requireViewer } from '../../../server/viewer'

export const Route = createFileRoute('/api/declarations/submit')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const env = authEnv()
          const result = await submitFromRequest(db(), await requireViewer(), request, {
            store: fileStore(),
            secret: env.BETTER_AUTH_SECRET,
            mailer: mailerFor(env.MAIL_TRANSPORT),
            baseURL: env.BETTER_AUTH_URL,
          })
          return Response.json({ ok: true, ...result }, { headers: { 'Cache-Control': 'no-store' } })
        } catch (err) {
          const { status, body } = toErrorResponse(err, 'declarations')
          return Response.json({ ok: false, ...body }, { status, headers: { 'Cache-Control': 'no-store' } })
        }
      },
    },
  },
})
