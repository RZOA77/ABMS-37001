// GET /api/health: is the app up and can it reach the database?
// Public on purpose (uptime checks, deploy smoke test), so it says nothing else:
// no versions, hostnames, table names or error text (security checklist item 8).
import { createFileRoute } from '@tanstack/react-router'
import { checkDatabase } from '../../server/health'

export const Route = createFileRoute('/api/health')({
  server: {
    handlers: {
      GET: async () => {
        const result = await checkDatabase()
        return Response.json(result.body, {
          status: result.status,
          headers: { 'Cache-Control': 'no-store' },
        })
      },
    },
  },
})
