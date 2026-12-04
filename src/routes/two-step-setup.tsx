import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { BackupCodes, failureText, ScanAndConfirm, type ShownSecret } from '../components/TwoStep'
import { Brand } from '../components/ui'
import { authClient } from '../lib/auth-client'
import { homeFor } from '../lib/navigation'
import { getTwoStepSetupFn, startSetupFn } from '../server/two-factor.functions'
import { getViewer } from '../server/viewer.functions'

// Ticket 05: setting up two-step sign-in. Everyone must have it (decision 1), so someone signed
// in without it is sent here from every other page, and arrives here straight after accepting an
// invite ("Step 2 of 2", AcceptInvite mockup). Signed out: the root guard sends them to sign in.
export const Route = createFileRoute('/two-step-setup')({
  validateSearch: (search: Record<string, unknown>): { from?: 'invite' } => ({
    from: search.from === 'invite' ? 'invite' : undefined,
  }),
  loader: () => getTwoStepSetupFn(),
  component: TwoStepSetup,
})

function TwoStepSetup() {
  const state = Route.useLoaderData()
  const { from } = Route.useSearch()
  return (
    <>
      <Brand />
      <div className="center">
        <div className="card narrow stack" style={{ padding: 32, gap: 18, maxWidth: 480 }}>
          {state.enabled ? <AlreadyOn /> : <Setup fromInvite={from === 'invite'} />}
        </div>
      </div>
    </>
  )
}

function AlreadyOn() {
  return (
    <>
      <h1 className="title">Two-step sign-in is on</h1>
      <p className="sub">To use a new phone, go to My profile.</p>
      <Link className="btn" to="/profile">My profile</Link>
    </>
  )
}

function Setup({ fromInvite }: { fromInvite: boolean }) {
  const router = useRouter()
  const [secret, setSecret] = useState<ShownSecret | null>(null)
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const started = useRef(false)

  async function start() {
    setError(null)
    const result = await startSetupFn()
    if (!result.ok) setError(failureText(result))
    else setSecret(result.secret)
  }

  // One new secret per visit (a POST: it writes, and is audited).
  useEffect(() => {
    if (started.current) return
    started.current = true
    void start()
  }, [])

  async function goHome() {
    const viewer = await getViewer()
    await router.invalidate()
    await router.navigate({ href: homeFor(viewer?.roles ?? []), replace: true })
  }

  return (
    <>
      <div>
        {fromInvite ? <div className="hint" style={{ fontWeight: 600, marginBottom: 6 }}>Step 2 of 2</div> : null}
        <h1 className="title">Set up two-step sign-in</h1>
        <p className="sub">
          {fromInvite
            ? 'Your password is set. One more step: ABMS asks for a code from your phone each time you sign in, so a password alone is never enough.'
            : 'ABMS now asks for a code from your phone each time you sign in, so a password alone is never enough. It takes a minute.'}
        </p>
      </div>
      {backupCodes ? (
        <BackupCodes codes={backupCodes} onContinue={() => void goHome()} continueLabel="Continue to ABMS" />
      ) : secret ? (
        <ScanAndConfirm secret={secret} finishLabel={fromInvite ? 'Finish and sign in' : 'Turn on two-step sign-in'} onDone={setBackupCodes} />
      ) : error ? (
        <>
          <div className="callout red" role="alert">{error}</div>
          <button type="button" className="btn2" onClick={() => void start()}>Try again</button>
        </>
      ) : (
        <p className="sub" aria-live="polite">Preparing your code…</p>
      )}
      {backupCodes ? null : (
      <p className="hint" style={{ margin: 0 }}>
        Not now?{' '}
        <button
          type="button"
          className="linkbtn"
          onClick={async () => {
            await authClient.signOut()
            await router.navigate({ to: '/sign-in', replace: true })
          }}
        >
          Sign out
        </button>
        . You'll be asked to set it up next time you sign in.
      </p>
      )}
    </>
  )
}
