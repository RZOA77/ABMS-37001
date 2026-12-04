// The sign-in page's "Try as…" list (ticket 05, decision 5). Null everywhere but a preview or
// local dev with a database marked development or preview; see src/server/preview-sign-in.ts.
import { createServerFn } from '@tanstack/react-start'
import { db } from './db/client'
import { listPreviewPeople } from './preview-sign-in'

export const getPreviewPeopleFn = createServerFn({ method: 'GET' }).handler(() =>
  listPreviewPeople(db(), { VERCEL_ENV: process.env.VERCEL_ENV, NODE_ENV: process.env.NODE_ENV }),
)
