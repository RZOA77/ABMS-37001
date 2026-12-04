/// <reference types="vite/client" />
import { HeadContent, Scripts, createRootRoute, redirect } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { isPublicPath, SETUP_PATH } from '../lib/navigation'
import { getViewer } from '../server/viewer.functions'
import appCss from '../styles.css?url'

export const Route = createRootRoute({
  // Route guard: every page but the public ones needs a session. This only decides what to
  // show; each server function checks the viewer again on its own (brief rule 4).
  beforeLoad: async ({ location }) => {
    const viewer = await getViewer()
    if (!viewer && !isPublicPath(location.pathname)) {
      throw redirect({ to: '/sign-in', search: { redirect: location.href } })
    }
    // Ticket 05: signed in without two-step sign-in set up. Everyone must have it, so this
    // session can only open the setup page (its server functions refuse everything else too).
    if (viewer?.setupRequired && location.pathname !== SETUP_PATH && !isPublicPath(location.pathname)) {
      throw redirect({ to: SETUP_PATH })
    }
    return { viewer }
  },
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'ABMS · Anti-bribery management' },
      { name: 'robots', content: 'noindex' },
    ],
    links: [
      { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
      {
        rel: 'stylesheet',
        href: 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap',
      },
      { rel: 'stylesheet', href: appCss },
    ],
  }),
  shellComponent: RootDocument,
})

function RootDocument({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        <div className="proto">Prototype · screens show sample data · sign-in and passwords are real</div>
        {children}
        <Scripts />
      </body>
    </html>
  )
}
