// Two-step sign-in screens shared by the setup page (first setup, and step 2 of an invite) and
// My profile (moving to a new phone). Ticket 05. The server checks everything; this only shows it.
import { useState, type FormEvent } from 'react'
import { finishSetupFn } from '../server/two-factor.functions'

export type ShownSecret = { qrDataUrl: string; manualKey: string; manualKeyGrouped: string }

type Failed = { ok: false; error: string; issues?: Array<{ message: string }> }
export function failureText(result: Failed) {
  return result.issues?.length ? result.issues.map((i) => i.message).join(' ') : result.error
}

/** 6 digits, as typed on a phone keypad. */
export function CodeInput({ name = 'code', autoFocus }: { name?: string; autoFocus?: boolean }) {
  return (
    <input
      className="i"
      name={name}
      inputMode="numeric"
      autoComplete="one-time-code"
      pattern="[0-9 ]{6,7}"
      maxLength={7}
      placeholder="123456"
      required
      autoFocus={autoFocus}
      style={{ fontSize: 20, letterSpacing: '0.2em', maxWidth: 180 }}
    />
  )
}

/** Scan the code, type the first 6 digits. Calls `onDone` with the backup codes once it is on. */
export function ScanAndConfirm({
  secret,
  finishLabel,
  onDone,
}: {
  secret: ShownSecret
  finishLabel: string
  onDone: (backupCodes: string[]) => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [showKey, setShowKey] = useState(false)

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const code = String(new FormData(e.currentTarget).get('code') ?? '')
    setBusy(true)
    setError(null)
    const result = await finishSetupFn({ data: { code } })
    setBusy(false)
    if (!result.ok) {
      setError(failureText(result))
      return
    }
    onDone(result.backupCodes)
  }

  return (
    <form className="stack" onSubmit={onSubmit} noValidate>
      <p className="sub" style={{ margin: 0 }}>
        Open an authenticator app on your phone (for example Microsoft Authenticator or Google Authenticator), add an
        account, and scan this code. Then type the 6-digit code it shows.
      </p>
      <img src={secret.qrDataUrl} alt="QR code to scan with your authenticator app" width={200} height={200} style={{ alignSelf: 'center', border: '1px solid #dde3ea', borderRadius: 8 }} />
      {showKey ? (
        <div className="callout blue" style={{ flexDirection: 'column', gap: 4 }}>
          <span>Can't scan? Type this key into the app instead (time-based, 6 digits):</span>
          <code style={{ fontSize: 15, wordBreak: 'break-all' }}>{secret.manualKeyGrouped}</code>
        </div>
      ) : (
        <button type="button" className="linkbtn" style={{ alignSelf: 'flex-start' }} onClick={() => setShowKey(true)}>
          Can't scan the code?
        </button>
      )}
      {error ? <div className="callout red" role="alert">{error}</div> : null}
      <label className="f">6-digit code<CodeInput autoFocus /></label>
      <button className="btn" type="submit" disabled={busy}>{busy ? 'Checking…' : finishLabel}</button>
    </form>
  )
}

/** The backup codes, shown once. */
export function BackupCodes({ codes, onContinue, continueLabel }: { codes: string[]; onContinue: () => void; continueLabel: string }) {
  const [saved, setSaved] = useState(false)
  const text = `ABMS backup codes. Each works once, instead of a code from your phone.\n\n${codes.join('\n')}\n`

  function download() {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'abms-backup-codes.txt'
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="stack">
      <div className="callout green" role="status">Two-step sign-in is on.</div>
      <div>
        <h2 style={{ fontSize: 18, margin: 0 }}>Save your backup codes</h2>
        <p className="sub">
          If you lose your phone, each of these works once instead of a code. Keep them somewhere safe, away from your
          phone. They won't be shown again.
        </p>
      </div>
      <ol style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '6px 24px', margin: 0, paddingLeft: 24, fontFamily: 'ui-monospace, monospace', fontSize: 15 }}>
        {codes.map((c) => <li key={c}>{c}</li>)}
      </ol>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        <button type="button" className="btn2" onClick={download}>Download as text</button>
        <button type="button" className="btn2" onClick={() => void navigator.clipboard?.writeText(text)}>Copy</button>
      </div>
      <label className="check" style={{ alignItems: 'center' }}>
        <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} /> I've saved my backup codes
      </label>
      <button type="button" className="btn" disabled={!saved} onClick={onContinue}>{continueLabel}</button>
    </div>
  )
}
