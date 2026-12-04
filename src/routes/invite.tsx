import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { useState, type FormEvent } from 'react'
import { Brand } from '../components/ui'
import { formatDate } from '../lib/roles'
import { acceptInviteFn, getInviteFn } from '../server/users.functions'

// Signed out: someone accepting an invite has no account yet. Opened from the invite email.
export const Route = createFileRoute('/invite')({
  validateSearch: (search: Record<string, unknown>): { token?: string } => ({
    token: typeof search.token === 'string' && /^[A-Za-z0-9_-]{20,100}$/.test(search.token) ? search.token : undefined,
  }),
  // Keep the token out of the Referer header of anything this page loads.
  head: () => ({ meta: [{ name: 'referrer', content: 'no-referrer' }] }),
  loaderDeps: ({ search }) => ({ token: search.token }),
  loader: async ({ deps }) => (deps.token ? getInviteFn({ data: deps.token }) : null),
  component: AcceptInvite,
})

function AcceptInvite() {
  const result = Route.useLoaderData()
  const { token } = Route.useSearch()
  const invite = result?.ok ? result.invite : null
  return (
    <>
      <Brand />
      <div className="center">
        {invite && token ? (
          <SetPassword token={token} invite={invite} />
        ) : (
          <div className="card narrow stack" style={{ padding: 32, gap: 18 }}>
            <h1 className="title">This link doesn't work</h1>
            <p className="sub">{result && !result.ok ? result.error : 'This link has expired or was already used. Ask your administrator to send a new one.'}</p>
            <Link className="btn2" to="/sign-in">Go to sign in</Link>
          </div>
        )}
      </div>
    </>
  )
}

function SetPassword({ token, invite }: { token: string; invite: { email: string; inviter: string; expiresAt: Date | string } }) {
  const navigate = useNavigate()
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const long = pw.length >= 12
  const match = pw === pw2 && pw2.length > 0

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!long || !match) return
    setBusy(true)
    setError(null)
    const result = await acceptInviteFn({ data: { token, password: pw } })
    if (!result.ok) {
      setBusy(false)
      setError('issues' in result && result.issues?.length ? result.issues.map((i) => i.message).join(' ') : result.error)
      return
    }
    // Ticket 05: straight on to setting up the authenticator (Step 2 of 2), signed in already.
    // If signing in was refused (rate limit), the account is made: sign in, then the same setup.
    if (result.signedIn) await navigate({ to: '/two-step-setup', search: { from: 'invite' }, replace: true })
    else await navigate({ to: '/sign-in', search: { account: 'ready' }, replace: true })
  }

  return (
    <form className="card narrow stack" style={{ padding: 32, gap: 18 }} onSubmit={onSubmit}>
      <div>
        <div className="hint" style={{ fontWeight: 600, marginBottom: 6 }}>Step 1 of 2</div>
        <h1 className="title">Set up your account</h1>
        <p className="sub">{invite.inviter} invited you to ABMS.</p>
      </div>
      {error ? <div className="callout red" role="alert">{error}</div> : null}
      <label className="f">Work email<input className="i" type="email" value={invite.email} readOnly autoComplete="username" /></label>
      <label className="f">Password <span className="hint">At least 12 characters.</span><input className="i" type="password" autoComplete="new-password" maxLength={128} value={pw} onChange={(e) => setPw(e.target.value)} /></label>
      <label className="f">Type it again<input className="i" type="password" autoComplete="new-password" maxLength={128} value={pw2} onChange={(e) => setPw2(e.target.value)} /></label>
      <p className="hint" style={{ margin: 0 }} aria-live="polite">{!pw ? '' : !long ? 'Too short.' : pw2 && !match ? "The passwords don't match." : match ? 'Looks good.' : ''}</p>
      <button className="btn" type="submit" disabled={!long || !match || busy}>{busy ? 'Creating…' : 'Continue'}</button>
      <p className="hint" style={{ margin: 0 }}>This link works once and expires on {formatDate(invite.expiresAt)}. If it has expired, ask your administrator to send a new one.</p>
    </form>
  )
}
