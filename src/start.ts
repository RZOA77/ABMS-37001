// App-wide server setup. Every request passes the Origin check before anything runs
// (security checklist item 5): server functions, the auth API and any future POST route.
import { createMiddleware, createStart } from '@tanstack/react-start'
import { authEnv } from './server/env'
import { originAllowed, originRefused } from './server/origin'

const originCheck = createMiddleware().server(async ({ request, next }) => {
  if (!originAllowed(request, [new URL(authEnv().BETTER_AUTH_URL).origin])) return originRefused()
  return next()
})

export const startInstance = createStart(() => ({
  requestMiddleware: [originCheck],
}))
