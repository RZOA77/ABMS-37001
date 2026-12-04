import { createFileRoute, useRouter } from '@tanstack/react-router'
import { useState, type FormEvent } from 'react'
import { AppShell, PageHead } from '../../components/ui'
import { formatRinggit, senToInput } from '../../lib/money'
import { formatDate } from '../../lib/roles'
import { getLimitsPageFn, setLimitsFn } from '../../server/declarations.functions'

// Compliance only: the loader is refused (404) for anyone else.
export const Route = createFileRoute('/settings/limits')({
  loader: () => getLimitsPageFn(),
  component: Limits,
})

type Issue = { path: string; message: string }

function Limits() {
  const { current, history } = Route.useLoaderData()
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<{ text: string; issues: Issue[] } | null>(null)

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    setBusy(true)
    setError(null)
    setSaved(false)
    const result = await setLimitsFn({
      data: { hospitality: String(f.get('hospitality') ?? ''), gift: String(f.get('gift') ?? ''), secondApproval: String(f.get('secondApproval') ?? ''), reason: String(f.get('reason') ?? '') },
    })
    setBusy(false)
    if (!result.ok) {
      setError({ text: result.error, issues: 'issues' in result && result.issues ? result.issues : [] })
      return
    }
    setSaved(true)
    await router.invalidate()
  }

  return (
    <AppShell role="compliance" active="limits">
      <PageHead title="Gift limits" sub="Declarations above a limit need approval. Changes apply to new declarations only; past ones keep the limit they were made under." />
      {saved ? <div className="callout blue" role="status">Saved. New limits apply from now. The change is in the audit log.</div> : null}
      {error ? (
        <div className="callout red" role="alert">
          <div>{error.text}{error.issues.length ? <ul style={{ margin: '6px 0 0' }}>{error.issues.map((i) => <li key={i.path + i.message}>{i.message}</li>)}</ul> : null}</div>
        </div>
      ) : null}
      {/* Keyed on the limits in force, so the fields show the new amounts once saved. */}
      <form key={String(current.setAt)} className="card stack" style={{ padding: 28, maxWidth: 720 }} onSubmit={onSubmit}>
        <div className="grid2">
          <label className="f">Hospitality limit (RM) <span className="hint">Per person, per occasion.</span><input className="i" name="hospitality" inputMode="decimal" required defaultValue={senToInput(current.hospitalitySen)} /></label>
          <label className="f">Gift limit (RM) <span className="hint">Per gift.</span><input className="i" name="gift" inputMode="decimal" required defaultValue={senToInput(current.giftSen)} /></label>
        </div>
        <label className="f">Second approval above (RM) <span className="hint">Above this, top management approves after the line manager.</span><input className="i" name="secondApproval" inputMode="decimal" required defaultValue={senToInput(current.secondApprovalSen)} /></label>
        <div className="callout amber">Public officials: always reviewed by compliance, whatever the value. Donations and sponsorships: always compliance, then top management. These can't be turned off.</div>
        <label className="f">Reason for change <span className="hint">Required. Saved in the audit log.</span><textarea className="i" name="reason" rows={2} required maxLength={500} /></label>
        <div className="toolbar"><button className="btn" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save limits'}</button></div>
      </form>
      <section className="card">
        <h2 className="h2" style={{ marginBottom: 12 }}>History</h2>
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 10, fontSize: 14 }}>
          {history.map((h) => (
            <li key={h.id}>
              <span className="m">{formatDate(h.setAt)}</span> · {h.setBy ?? 'Set up'}: hospitality {formatRinggit(h.hospitalitySen)}, gift {formatRinggit(h.giftSen)}, second approval {formatRinggit(h.secondApprovalSen)} · "{h.reason}"
            </li>
          ))}
        </ul>
      </section>
    </AppShell>
  )
}
