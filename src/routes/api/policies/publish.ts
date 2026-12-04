// POST /api/policies/publish: compliance publishes a policy version with its PDF (ticket 05).
// A server route rather than a server function because the body is multipart form data.
// Signed-in only (not in PUBLIC_PREFIXES); the Origin check in src/start.ts runs first.
import { createFileRoute } from '@tanstack/react-router'
import { db } from '../../../server/db/client'
import { authEnv } from '../../../server/env'
import { toErrorResponse, UserError } from '../../../server/errors'
import { fileStore, MAX_PDF_BYTES, readPdfUpload } from '../../../server/files'
import { publishVersion } from '../../../server/policies'
import { requireViewer } from '../../../server/viewer'

export const Route = createFileRoute('/api/policies/publish')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const viewer = await requireViewer()
          // Refuse an oversized body before reading it all (the header can lie; readPdfUpload checks again).
          const length = Number(request.headers.get('content-length') ?? '0')
          if (length > MAX_PDF_BYTES + 64 * 1024) throw new UserError('The PDF is too large. The limit is 4 MB.')
          let form: FormData
          try {
            form = await request.formData()
          } catch {
            throw new UserError('Send the form with its PDF attached.')
          }
          const field = (name: string) => {
            const v = form.get(name)
            return typeof v === 'string' ? v : undefined
          }
          const policyId = field('policyId')
          const input = {
            policyId: policyId ? policyId : null,
            title: field('title'),
            coversDeclarations: field('coversDeclarations') === 'on',
            versionNo: field('versionNo'),
            effectiveFrom: field('effectiveFrom'),
            summary: field('summary'),
            requiresAck: field('requiresAck') === 'on',
          }
          const pdf = await readPdfUpload(form.get('file'))
          const result = await publishVersion(db(), viewer, input, pdf, { store: fileStore(), secret: authEnv().BETTER_AUTH_SECRET })
          return Response.json({ ok: true, ...result }, { headers: { 'Cache-Control': 'no-store' } })
        } catch (err) {
          const { status, body } = toErrorResponse(err, 'policies')
          return Response.json({ ok: false, ...body }, { status, headers: { 'Cache-Control': 'no-store' } })
        }
      },
    },
  },
})
