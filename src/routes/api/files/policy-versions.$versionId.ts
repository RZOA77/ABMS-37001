// GET /api/files/policy-versions/:versionId: the PDF of a published policy version (ticket 05).
// Everyone signed in may read every policy (roles grid). The file comes from storage through
// this route after the access check; the browser never gets a storage URL.
import { createFileRoute } from '@tanstack/react-router'
import { db } from '../../../server/db/client'
import { toErrorResponse } from '../../../server/errors'
import { downloadHeaders, fileStore } from '../../../server/files'
import { openVersionFile } from '../../../server/policies'
import { requireViewer } from '../../../server/viewer'

export const Route = createFileRoute('/api/files/policy-versions/$versionId')({
  server: {
    handlers: {
      GET: async ({ params }) => {
        try {
          const file = await openVersionFile(db(), await requireViewer(), params.versionId, fileStore())
          return new Response(Buffer.from(file.bytes), { headers: downloadHeaders(file.contentType, file.filename, file.bytes.byteLength) })
        } catch (err) {
          const { status, body } = toErrorResponse(err, 'files')
          return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
        }
      },
    },
  },
})
