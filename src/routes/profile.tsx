import { createFileRoute, useRouter } from '@tanstack/react-router'
import { useState, type FormEvent } from 'react'
import { BackupCodes, CodeInput, failureText, ScanAndConfirm, type ShownSecret } from '../components/TwoStep'
import { AppShell, Badge, PageHead } from '../components/ui'
import { roleLabel } from '../lib/roles'
import { startChangeFn, startSetupFn, turnOffTwoFactorFn } from '../server/two-factor.functions'
import { getMyProfileFn } from '../server/users.functions'

// The signed-in person's own record (roles grid: everyone reads their own profile).
// Ticket 05: the Security card's two-step sign-in part (optional: turn on, new phone, turn off). Change password and "where you're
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
        <TwoStepCard enabled={me.twoFactorEnabled} />
      </div>
    </AppShell>
  )
}

type Stage = 'idle' | 'start' | 'scan' | 'codes' | 'change' | 'off'

/** Ticket 05: two-step sign-in is optional. Off: turn it on. On: use a new phone, or turn it off. */
function TwoStepCard({ enabled }: { enabled: boolean }) {
  const router = useRouter()
  const [stage, setStage] = useState<Stage>('idle')
  const [secret, setSecret] = useState<ShownSecret | null>(null)
  const [codes, setCodes] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  function go(next: Stage) {
    setError(null)
    setNotice(null)
    setStage(next)
  }

  /** Each form: send it, show the server's answer, or move on. */
  async function submit<T extends { ok: boolean }>(e: FormEvent<HTMLFormElement>, send: (form: FormData) => Promise<T>, onOk: (result: Extract<T, { ok: true }>) => void | Promise<void>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    setBusy(true)
    setError(null)
    const result = await send(form)
    setBusy(false)
    if (!result.ok) {
      setError(failureText(result as unknown as Parameters<typeof failureText>[0]))
      return
    }
    await onOk(result as Extract<T, { ok: true }>)
  }

  const field = (form: FormData, name: string) => String(form.get(name) ?? '')
  const cancel = <button type="button" className="btn2" onClick={() => go('idle')}>Cancel</button>
  const errorBox = error ? <div className="callout red" role="alert">{error}</div> : null

  return (
    <section className="card stack" style={{ padding: 28 }} aria-labelledby="two-step-heading">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <h2 id="two-step-heading" style={{ fontSize: 18, margin: 0 }}>Two-step sign-in</h2>
        <Badge tone={enabled ? 'ok' : 'gray'}>{enabled ? 'On' : 'Off'}</Badge>
      </div>
      {notice ? <div className="callout green" role="status">{notice}</div> : null}

      {stage === 'idle' && !enabled ? (
        <>
          <p className="sub" style={{ margin: 0 }}>
            Optional. For extra safety, ABMS can also ask for a code from an authenticator app on your phone each time you sign in.
          </p>
          <div><button type="button" className="btn2" onClick={() => go('start')}>Turn on two-step sign-in</button></div>
        </>
      ) : null}

      {stage === 'idle' && enabled ? (
        <>
          <p className="sub" style={{ margin: 0 }}>Authenticator app. ABMS asks for a code from it each time you sign in.</p>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <button type="button" className="btn2" onClick={() => go('change')}>Use a new phone</button>
            <button type="button" className="btn2" onClick={() => go('off')}>Turn off</button>
          </div>
        </>
      ) : null}

      {stage === 'start' ? (
        <form className="stack" noValidate onSubmit={(e) => submit(e, (f) => startSetupFn({ data: { password: field(f, 'password') } }), (r) => { setSecret(r.secret); setStage('scan') })}>
          <p className="sub" style={{ margin: 0 }}>First, your password. Once it's on, you're signed out on your other devices.</p>
          {errorBox}
          <label className="f">Password<input className="i" name="password" type="password" autoComplete="current-password" required autoFocus /></label>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <button className="btn" type="submit" disabled={busy}>{busy ? 'Checking…' : 'Continue'}</button>
            {cancel}
          </div>
        </form>
      ) : null}

      {stage === 'change' ? (
        <form className="stack" noValidate onSubmit={(e) => submit(e, (f) => startChangeFn({ data: { password: field(f, 'password'), code: field(f, 'code') } }), (r) => { setSecret(r.secret); setStage('scan') })}>
          <p className="sub" style={{ margin: 0 }}>
            Your password and a code from the app you use now. Your current app keeps working until the new one is set up;
            then you're signed out on your other devices.
            Lost your phone? Ask your administrator to reset two-step sign-in instead.
          </p>
          {errorBox}
          <label className="f">Password<input className="i" name="password" type="password" autoComplete="current-password" required /></label>
          <label className="f">6-digit code from your current app<CodeInput /></label>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <button className="btn" type="submit" disabled={busy}>{busy ? 'Checking…' : 'Continue'}</button>
            {cancel}
          </div>
        </form>
      ) : null}

      {stage === 'off' ? (
        <form className="stack" noValidate onSubmit={(e) => submit(e, (f) => turnOffTwoFactorFn({ data: { password: field(f, 'password'), code: field(f, 'code') } }), async () => { setStage('idle'); setNotice('Two-step sign-in is off. Your other devices were signed out.'); await router.invalidate() })}>
          <p className="sub" style={{ margin: 0 }}>
            After this, your password alone signs you in. Your backup codes stop working, and you're signed out on your other devices.
          </p>
          {errorBox}
          <label className="f">Password<input className="i" name="password" type="password" autoComplete="current-password" required /></label>
          <label className="f">6-digit code from your app<CodeInput /></label>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <button className="btnr" type="submit" disabled={busy}>{busy ? 'Checking…' : 'Turn off two-step sign-in'}</button>
            {cancel}
          </div>
        </form>
      ) : null}

      {stage === 'scan' && secret ? (
        <ScanAndConfirm secret={secret} finishLabel={enabled ? 'Switch to this phone' : 'Turn on two-step sign-in'} onDone={(c) => { setCodes(c); setStage('codes') }} />
      ) : null}

      {stage === 'codes' ? (
        <BackupCodes codes={codes} continueLabel="Done" onContinue={async () => { setCodes([]); setSecret(null); setStage('idle'); await router.invalidate() }} />
      ) : null}
    </section>
  )
}
