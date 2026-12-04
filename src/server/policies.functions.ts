// Server functions for the policy screens (ticket 05). Each starts with requireViewer(); the
// access rules and validation live in src/server/policies.ts, where the tests exercise them.
// Publishing a version carries a PDF, so it is a server route (src/routes/api/policies/publish.ts).
import { createServerFn } from '@tanstack/react-start'
import { act, load, passThrough } from './actions'
import { db } from './db/client'
import * as policies from './policies'
import { requireViewer } from './viewer'

export const listPoliciesFn = createServerFn({ method: 'GET' }).handler(() =>
  load('policies', async () => policies.listPolicies(db(), await requireViewer())),
)

export const getPolicyFn = createServerFn({ method: 'GET' })
  .validator(passThrough)
  .handler(({ data }) => load('policies', async () => policies.getPolicy(db(), await requireViewer(), data)))

export const acknowledgePolicyFn = createServerFn({ method: 'POST' })
  .validator(passThrough)
  .handler(({ data }) => act('policies', async () => policies.acknowledgePolicy(db(), await requireViewer(), data)))

/** Policy management page: every policy with its counts, and the report for one of them. */
export const getPolicyAdminFn = createServerFn({ method: 'GET' })
  .validator(passThrough)
  .handler(({ data }) =>
    load('policies', async () => {
      const viewer = await requireViewer()
      const rows = await policies.listPolicyAdmin(db(), viewer)
      const wanted = typeof data === 'string' && rows.some((r) => r.id === data) ? data : rows.find((r) => r.versionNo)?.id
      const report = wanted ? await policies.getAckReport(db(), viewer, wanted) : null
      return { rows, report }
    }),
  )
