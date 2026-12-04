import { createFileRoute } from '@tanstack/react-router'
import { useState, type FormEvent } from 'react'
import { BackupCodes, CodeInput, failureText, ScanAndConfirm, type ShownSecret } from '../components/TwoStep'
import { AppShell, Badge, PageHead } from '../components/ui'
import { roleLabel } from '../lib/roles'
import { startChangeFn } from '../server/two-factor.functions'
import { getMyProfileFn } from '../server/users.functions'

// The signed-in person's own record (roles grid: everyone reads their own profile).
// Ticket 05: the Security card's two-step sign-in part. Change password and "where you're
// signed in" are still mockup-only (MyProfile mockup); email preferences come with notifications.
export const Route = createFileRoute('/profile')({
  loader: () => getMyProfileFn(),
  component: Profile,
})

function Profile() {
  const me = Route.useLoaderData()
  return (
    <AppShell role="staff" active="profile">
      <PageHead title="My profile" sub="Your name, department and manager are kept by your administrator. Ask them if something is wrong." />
      <div className="stack" style={{ maxWidth: 720 }}>
        <section className="card" style={{ padding: 28 }}>
          <dl className="dl">
            <dt>Name</dt><dd>{me.name}</dd>
            <dt>Work email</dt><dd>{me.email}</dd>
            <dt>Department</dt><dd>{me.department}</dd>
            <dt>Line manager</dt><dd>{me.managerName ?? 'None (your declarations go to compliance)'}</dd>
            <dt>Roles</dt><dd>{me.roles.map((r) => <span key={r.id} style={{ marginRight: 4 }}><Badge tone="gray">{roleLabel(r.role)}</Badge></span>)}</dd>
          </dl>
        </section>
        <TwoStepCard />
      </div>
    </AppShell>
  )
}

/** Only reachable with two-step on (everyone else is sent to set it up), so it always says On. */
function TwoStepCard() {
  const [stage, setStage] = useState<'idle' | 'prove' | 'scan' | 'codes'>('idle')
  const [secret, setSecret] = useState<ShownSecret | null>(null)
  const [codes, setCodes] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function onProve(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    setBusy(true)
    setError(null)
    const result = await startChangeFn({ data: { password: String(form.get('password') ?? ''), code: String(form.get('code') ?? '') } })
    setBusy(false)
    if (!result.ok) {
      setError(failureText(result))
      return
    }
    setSecret(result.secret)
    setStage('scan')
  }

  return (
    <section className="card stack" style={{ padding: 28 }} aria-labelledby="two-step-heading">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <h2 id="two-step-heading" style={{ fontSize: 18, margin: 0 }}>Two-step sign-in</h2>
        <Badge tone="ok">On</Badge>
      </div>
      {stage === 'idle' ? (
        <>
          <p className="sub" style={{ margin: 0 }}>Authenticator app. ABMS asks for a code from it each time you sign in.</p>
          <div><button type="button" className="btn2" onClick={() => setStage('prove')}>Use a new phone</button></div>
        </>
      ) : stage === 'prove' ? (
        <form className="stack" onSubmit={onProve} noValidate>
          <p className="sub" style={{ margin: 0 }}>
            First, your password and a code from the app you use now. Your current app keeps working until the new one is set up.
            Lost your phone? Ask your administrator to reset two-step sign-in instead.
          </p>
          {error ? <div className="callout red" role="alert">{error}</div> : null}
          <label className="f">Password<input className="i" name="password" type="password" autoComplete="current-password" required /></label>
          <label className="f">6-digit code from your current app<CodeInput /></label>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <button className="btn" type="submit" disabled={busy}>{busy ? 'Checking…' : 'Continue'}</button>
            <button type="button" className="btn2" onClick={() => { setError(null); setStage('idle') }}>Cancel</button>
          </div>
        </form>
      ) : stage === 'scan' && secret ? (
        <ScanAndConfirm secret={secret} finishLabel="Switch to this phone" onDone={(c) => { setCodes(c); setStage('codes') }} />
      ) : (
        <BackupCodes codes={codes} continueLabel="Done" onContinue={() => { setCodes([]); setStage('idle') }} />
      )}
    </section>
  )
}
