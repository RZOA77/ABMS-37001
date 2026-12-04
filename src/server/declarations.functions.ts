// Server functions for the declaration screens (ticket 06). Each starts with requireViewer(); the
// rules live in src/server/declarations.ts. Submitting carries a receipt, so it is a server route
// (src/routes/api/declarations/submit.ts).
import { createServerFn } from '@tanstack/react-start'
import { act, load, passThrough } from './actions'
import { db } from './db/client'
import * as decl from './declarations'
import { requireViewer } from './viewer'

export const getDeclarationFormFn = createServerFn({ method: 'GET' }).handler(() =>
  load('declarations', async () => decl.getDeclarationForm(db(), await requireViewer())),
)

export const getLimitsPageFn = createServerFn({ method: 'GET' }).handler(() =>
  load('declarations', async () => decl.getLimitsPage(db(), await requireViewer())),
)

export const setLimitsFn = createServerFn({ method: 'POST' })
  .validator(passThrough)
  .handler(({ data }) => act('declarations', async () => decl.setLimits(db(), await requireViewer(), data)))
