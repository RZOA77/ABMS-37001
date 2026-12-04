import { Link, createFileRoute, redirect, useRouter } from '@tanstack/react-router'
import { useState, type FormEvent } from 'react'
import { CodeInput } from '../components/TwoStep'
import { Brand } from '../components/ui'
import { authClient, authErrorMessage } from '../lib/auth-client'
import { homeFor, safeReturnPath } from '../lib/navigation'
import { roleLabel } from '../lib/roles'
import { getPreviewPeopleFn } from '../server/preview-sign-in.functions'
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
  // Ticket 05, decision 5: the sample people, on the preview site only (null elsewhere).
  loader: () => getPreviewPeopleFn(),
  component: SignIn,
})

function SignIn() {
  const { redirect: returnTo, reset, account } = Route.useSearch()
  const router = useRouter()
  const previewPeople = Route.useLoaderData()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // Ticket 05: after a right password, the code from the authenticator app (or a backup code).
  const [codeStep, setCodeStep] = useState<null | 'totp' | 'backup_code'>(null)

  async function finish() {
    const viewer = await getViewer()
    await router.invalidate()
    // Two-step not set up yet: the root guard sends them to the setup page from anywhere.
    await router.navigate({ href: safeReturnPath(returnTo) ?? homeFor(viewer?.roles ?? []), replace: true })
  }

  async function onCode(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const code = String(new FormData(e.currentTarget).get('code') ?? '')
    setBusy(true)
    setError(null)
    const path = codeStep === 'backup_code' ? 'verify-backup-code' : 'verify-totp'
    const res = await fetch(`/api/auth/two-factor/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ code }),
    })
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { message?: string; code?: string } | null
      setBusy(false)
      setError(authErrorMessage({ status: res.status, message: body?.message }))
      // The challenge is over (expired, too many wrong codes): back to email and password.
      if (body?.code === 'SIGN_IN_EXPIRED' || body?.code === 'TOO_MANY_WRONG_CODES') setCodeStep(null)
      return
    }
    await finish()
  }

  async function tryAs(email: string) {
    setBusy(true)
    setError(null)
    const res = await fetch('/api/auth/sign-in/preview-pick', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ email }),
    })
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { message?: string } | null
      setBusy(false)
      setError(authErrorMessage({ status: res.status, message: body?.message }))
      return
    }
    await finish()
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    setBusy(true)
    setError(null)
    const { data, error: failed } = await authClient.signIn.email({
      email: String(form.get('email') ?? ''),
      password: String(form.get('password') ?? ''),
      rememberMe: form.get('remember') === 'on',
    })
    if (failed) {
      setBusy(false)
      setError(authErrorMessage(failed))
      return
    }
    if (data && 'twoFactorRedirect' in data && data.twoFactorRedirect) {
      setBusy(false)
      setCodeStep('totp')
      return
    }
    await finish()
  }

  if (codeStep) {
    return (
      <>
        <Brand />
        <div className="center">
          <form key={codeStep} className="card narrow stack" style={{ padding: 32, gap: 18 }} onSubmit={onCode} noValidate>
            <div>
              <h1 className="title">Two-step sign-in</h1>
              <p className="sub">
                {codeStep === 'totp'
                  ? 'Open the authenticator app on your phone and type the 6-digit code for ABMS.'
                  : 'Type one of the backup codes you saved when you set up two-step sign-in. Each works once.'}
              </p>
            </div>
            {error ? <div className="callout red" role="alert">{error}</div> : null}
            {codeStep === 'totp' ? (
              <label className="f">6-digit code<CodeInput autoFocus /></label>
            ) : (
              <label className="f">Backup code<input className="i" name="code" autoComplete="off" spellCheck={false} placeholder="abcde-12345" maxLength={20} required autoFocus /></label>
            )}
            <button className="btn" type="submit" disabled={busy}>{busy ? 'Checking…' : 'Sign in'}</button>
            <p className="hint" style={{ margin: 0 }}>
              {codeStep === 'totp' ? (
                <>Lost your phone? <button type="button" className="linkbtn" onClick={() => { setError(null); setCodeStep('backup_code') }}>Use a backup code</button>, or ask your administrator to reset two-step sign-in.</>
              ) : (
                <button type="button" className="linkbtn" onClick={() => { setError(null); setCodeStep('totp') }}>Use a code from my phone instead</button>
              )}
            </p>
          </form>
        </div>
      </>
    )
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
        {previewPeople?.length ? (
          <section className="card narrow stack" style={{ padding: 24, gap: 12 }} aria-labelledby="try-as">
            <div>
              <h2 id="try-as" style={{ fontSize: 17, margin: 0 }}>Try as…</h2>
              <p className="sub">Test site only, sample people: pick one to go straight in, no password.</p>
            </div>
            <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 8 }}>
              {previewPeople.map((p) => (
                <li key={p.email}>
                  <button type="button" className="btn2" style={{ width: '100%', justifyContent: 'space-between', gap: 12 }} disabled={busy} onClick={() => void tryAs(p.email)}>
                    <span>{p.name}</span>
                    <span className="hint">{p.roles.filter((r) => r !== 'staff').map(roleLabel).join(', ') || roleLabel('staff')}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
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
