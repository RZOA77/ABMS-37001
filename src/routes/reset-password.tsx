import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { useState, type FormEvent } from 'react'
import { Brand } from '../components/ui'
import { authClient, authErrorMessage } from '../lib/auth-client'

// Step 1 asks for a link. Step 2 is opened from the email (?token=...) and sets the password.
export const Route = createFileRoute('/reset-password')({
  validateSearch: (search: Record<string, unknown>): { token?: string } => ({
    token: typeof search.token === 'string' && /^[A-Za-z0-9_-]{8,200}$/.test(search.token) ? search.token : undefined,
  }),
  // Keep the token out of the Referer header of anything this page loads.
  head: () => ({ meta: [{ name: 'referrer', content: 'no-referrer' }] }),
  component: ResetPassword,
})

const stepLabel = { fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase', color: '#8a5a00' } as const

function ResetPassword() {
  const { token } = Route.useSearch()
  return (
    <>
      <Brand />
      <div className="center">{token ? <SetPassword token={token} /> : <RequestLink />}</div>
    </>
  )
}

function RequestLink() {
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const email = String(new FormData(e.currentTarget).get('email') ?? '')
    setBusy(true)
    setError(null)
    const { error: failed } = await authClient.requestPasswordReset({ email })
    setBusy(false)
    // The server answers the same whether or not the account exists (security checklist
    // item 9); an error here is a malformed email or the rate limit, never "no such account".
    if (failed) setError(authErrorMessage(failed))
    else setSent(true)
  }

  return (
    <form className="card narrow stack" style={{ padding: 32, gap: 18 }} onSubmit={onSubmit}>
      <div className="small" style={stepLabel}>Step 1</div>
      <div>
        <h1 className="title" style={{ fontSize: 22 }}>Forgot your password?</h1>
        <p className="sub">Enter your work email and we'll send a reset link. It expires in 30 minutes.</p>
      </div>
      {error ? <div className="callout red" role="alert">{error}</div> : null}
      <label className="f">Work email<input className="i" name="email" type="email" autoComplete="email" placeholder="name@company.com.my" required /></label>
      <button className="btn" type="submit" disabled={busy}>{busy ? 'Sending…' : 'Send reset link'}</button>
      {sent ? (
        <div className="callout blue" role="status">If an account exists for that email, a reset link is on its way. Check your inbox and spam folder.</div>
      ) : null}
      <Link to="/sign-in" style={{ fontSize: 14 }}>Back to sign in</Link>
    </form>
  )
}

function SetPassword({ token }: { token: string }) {
  const navigate = useNavigate()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const newPassword = String(form.get('password') ?? '')
    if (newPassword.length < 12) return setError('Use at least 12 characters.')
    if (newPassword !== String(form.get('confirm') ?? '')) return setError("The two passwords don't match.")
    setBusy(true)
    setError(null)
    const { error: failed } = await authClient.resetPassword({ newPassword, token })
    if (failed) {
      setBusy(false)
      setError(
        failed.status === 400 && /token/i.test(failed.message ?? '')
          ? 'This link has expired or was already used. Ask for a new one.'
          : authErrorMessage(failed),
      )
      return
    }
    await navigate({ to: '/sign-in', search: { reset: 'done' }, replace: true })
  }

  return (
    <form className="card narrow stack" style={{ padding: 32, gap: 18 }} onSubmit={onSubmit}>
      <div className="small" style={stepLabel}>Step 2 · from the email link</div>
      <div>
        <h1 className="title" style={{ fontSize: 22 }}>Set a new password</h1>
        <p className="sub">At least 12 characters. A short phrase is easier to remember.</p>
      </div>
      {error ? (
        <div className="callout red" role="alert">
          {error} {/expired/.test(error) ? <Link to="/reset-password">Request a new link</Link> : null}
        </div>
      ) : null}
      <label className="f">New password<input className="i" name="password" type="password" autoComplete="new-password" minLength={12} required /></label>
      <label className="f">Confirm new password<input className="i" name="confirm" type="password" autoComplete="new-password" minLength={12} required /></label>
      <button className="btn" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save new password'}</button>
      <p className="hint" style={{ margin: 0 }}>You'll be signed out of other devices.</p>
    </form>
  )
}
