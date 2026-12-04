// GET /api/files/attachments/:attachmentId: a receipt, for whoever may read its declaration
// (src/server/declarations.ts, canReadDeclaration). Anyone else: 404.
import { createFileRoute } from '@tanstack/react-router'
import { openAttachment } from '../../../server/declarations'
import { db } from '../../../server/db/client'
import { toErrorResponse } from '../../../server/errors'
import { downloadHeaders, fileStore } from '../../../server/files'
import { requireViewer } from '../../../server/viewer'

export const Route = createFileRoute('/api/files/attachments/$attachmentId')({
  server: {
    handlers: {
      GET: async ({ params }) => {
        try {
          const file = await openAttachment(db(), await requireViewer(), params.attachmentId, fileStore())
          return new Response(Buffer.from(file.bytes), { headers: downloadHeaders(file.contentType, file.filename, file.bytes.byteLength) })
        } catch (err) {
          const { status, body } = toErrorResponse(err, 'files')
          return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
        }
      },
    },
  },
})
