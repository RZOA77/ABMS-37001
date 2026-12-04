import { Link, createFileRoute, redirect, useRouter } from '@tanstack/react-router'
import { useState, type FormEvent } from 'react'
import { Brand } from '../components/ui'
import { authClient, authErrorMessage } from '../lib/auth-client'
import { homeFor, safeReturnPath } from '../lib/navigation'
import { getViewer } from '../server/viewer.functions'

export const Route = createFileRoute('/sign-in')({
  validateSearch: (search: Record<string, unknown>): { redirect?: string; reset?: 'done'; account?: 'ready' } => ({
    redirect: typeof search.redirect === 'string' ? search.redirect : undefined,
    reset: search.reset === 'done' ? 'done' : undefined,
    account: search.account === 'ready' ? 'ready' : undefined,
  }),
  // Already signed in: straight to where they were going, or their home.
  beforeLoad: ({ context, search }) => {
    if (context.viewer) throw redirect({ href: safeReturnPath(search.redirect) ?? homeFor(context.viewer.roles) })
  },
  component: SignIn,
})

function SignIn() {
  const { redirect: returnTo, reset, account } = Route.useSearch()
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    setBusy(true)
    setError(null)
    const { error: failed } = await authClient.signIn.email({
      email: String(form.get('email') ?? ''),
      password: String(form.get('password') ?? ''),
      rememberMe: form.get('remember') === 'on',
    })
    if (failed) {
      setBusy(false)
      setError(authErrorMessage(failed))
      return
    }
    const viewer = await getViewer()
    await router.invalidate()
    await router.navigate({ href: safeReturnPath(returnTo) ?? homeFor(viewer?.roles ?? []), replace: true })
  }

  return (
    <>
      <Brand />
      <div className="center">
        <form className="card narrow stack" style={{ padding: 32, gap: 18 }} onSubmit={onSubmit} noValidate>
          <div>
            <h1 className="title">Sign in</h1>
            <p className="sub">Use your work email.</p>
          </div>
          {reset === 'done' ? (
            <div className="callout green" role="status">Your password was changed. Sign in with the new one.</div>
          ) : null}
          {account === 'ready' ? (
            <div className="callout green" role="status">Your account is ready. Sign in with your new password.</div>
          ) : null}
          {error ? (
            <div className="callout red" role="alert">{error}</div>
          ) : null}
          <label className="f">Work email<input className="i" name="email" type="email" autoComplete="email" placeholder="name@company.com.my" required /></label>
          <label className="f">Password<input className="i" name="password" type="password" autoComplete="current-password" required /></label>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 14, gap: 12, flexWrap: 'wrap' }}>
            <label className="check" style={{ alignItems: 'center' }}><input type="checkbox" name="remember" /> Keep me signed in</label>
            <Link to="/reset-password">Forgot password?</Link>
          </div>
          <button className="btn" type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
          <p className="hint" style={{ margin: 0 }}>On a shared computer, leave "Keep me signed in" unticked. You'll be signed out when you close the browser, or after 8 hours.</p>
        </form>
        <div className="card narrow" style={{ display: 'flex', gap: 12, alignItems: 'center', justifyContent: 'space-between', background: '#fff8e8', borderColor: '#f0d9a8' }}>
          <div style={{ fontSize: 14, lineHeight: 1.45 }}>
            <strong>Need to raise a concern?</strong>
            <br />
            <span className="m">No account needed. You can stay anonymous.</span>
          </div>
          <Link className="btn2" to="/speak-up">Speak up</Link>
        </div>
      </div>
    </>
  )
}
