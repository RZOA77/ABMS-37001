import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import { useState, type FormEvent } from 'react'
import { z } from 'zod'
import { AppShell, Bar, PageHead } from '../../components/ui'
import { formatDate } from '../../lib/roles'
import { getPolicyAdminFn } from '../../server/policies.functions'

// Compliance only: the loader is refused (404) for anyone else.
export const Route = createFileRoute('/policies/manage')({
  validateSearch: z.object({ policy: z.string().optional() }),
  loaderDeps: ({ search }) => ({ policy: search.policy }),
  loader: ({ deps }) => getPolicyAdminFn({ data: deps.policy ?? null }),
  component: PolicyManagement,
})

type Issue = { path: string; message: string }

function PolicyManagement() {
  const { rows, report } = Route.useLoaderData()
  const router = useRouter()
  const [choice, setChoice] = useState(rows[0]?.id ?? 'new')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ text: string; issues: Issue[] } | null>(null)
  const [published, setPublished] = useState<string | null>(null)
  const [formKey, setFormKey] = useState(0)
  const isNew = choice === 'new'

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    if (isNew) form.delete('policyId')
    setBusy(true)
    setError(null)
    setPublished(null)
    let result: { ok: boolean; error?: string; issues?: Issue[]; policyId?: string }
    try {
      const res = await fetch('/api/policies/publish', { method: 'POST', body: form })
      result = await res.json()
    } catch {
      result = { ok: false, error: 'The upload did not reach the server. Check your connection and try again.' }
    }
    setBusy(false)
    if (!result.ok) {
      setError({ text: result.error ?? 'Something went wrong.', issues: result.issues ?? [] })
      return
    }
    setPublished(`Version ${String(form.get('versionNo')).replace(/^v/i, '')} published.`)
    setFormKey((k) => k + 1)
    if (result.policyId) setChoice(result.policyId)
    await router.navigate({ to: '/policies/manage', search: { policy: result.policyId } })
    await router.invalidate()
  }

  return (
    <AppShell role="compliance" active="policyadmin">
      <PageHead title="Policy management" sub="Publish new versions and track who has acknowledged them. Old versions stay on record." />
      <div className="row">
        <section className="card stack" style={{ flex: '999 1 440px' }}>
          {report ? (
            <>
              <div className="head" style={{ alignItems: 'center' }}>
                <h2 className="h2">{report.policy.title} v{report.policy.versionNo} · acknowledgements</h2>
              </div>
              <div style={{ fontSize: 30, fontWeight: 700 }}>
                {report.done} <span className="m" style={{ fontSize: 16, fontWeight: 500 }}>of {report.total} people · {report.total ? Math.round((report.done / report.total) * 100) : 0}%</span>
              </div>
              {report.byDepartment.map((d) => <Bar key={d.department} label={d.department} pct={d.total ? (d.done / d.total) * 100 : 0} value={`${d.done} / ${d.total}`} />)}
              {report.outstanding && report.outstanding.length ? (
                <details>
                  <summary style={{ fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>Who hasn't acknowledged ({report.outstanding.length})</summary>
                  <ul style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: 14 }}>
                    {report.outstanding.map((p) => <li key={p.id}>{p.name} <span className="m">· {p.department}</span></li>)}
                  </ul>
                </details>
              ) : <p className="m small" style={{ margin: 0 }}>Everyone has acknowledged.</p>}
            </>
          ) : (
            <p className="m" style={{ margin: 0 }}>No policy has been published yet. Publish the first one with the form.</p>
          )}
        </section>
        <form key={formKey} className="card stack" style={{ flex: '1 1 320px' }} onSubmit={onSubmit}>
          <h2 className="h2">Publish a new version</h2>
          {published ? <div className="callout blue" role="status">{published}</div> : null}
          {error ? (
            <div className="callout red" role="alert">
              {error.text}
              {error.issues.length ? <ul style={{ margin: '6px 0 0' }}>{error.issues.map((i) => <li key={i.path + i.message}>{i.message}</li>)}</ul> : null}
            </div>
          ) : null}
          <label className="f">Policy
            <select className="i" name="policyId" value={choice} onChange={(e) => setChoice(e.target.value)}>
              {rows.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
              <option value="new">New policy…</option>
            </select>
          </label>
          {isNew ? (
            <>
              <label className="f">Title<input className="i" name="title" required maxLength={200} /></label>
              <label className="check"><input type="checkbox" name="coversDeclarations" style={{ marginTop: 3 }} /> This is the gifts, hospitality and donations procedure: its version in force is saved with each declaration</label>
            </>
          ) : null}
          <div className="grid2" style={{ gap: 12 }}>
            <label className="f">Version<input className="i" name="versionNo" required placeholder="e.g. 2.2" maxLength={12} /></label>
            <label className="f">Effective from<input className="i" type="date" name="effectiveFrom" required /></label>
          </div>
          <label className="f">Policy PDF <span className="hint">Up to 4 MB.</span><input className="i" type="file" name="file" accept="application/pdf" required /></label>
          <label className="f">What's changed<textarea className="i" name="summary" rows={3} required maxLength={2000} placeholder="Shown to staff before they read" /></label>
          <label className="check"><input type="checkbox" name="requiresAck" defaultChecked style={{ marginTop: 3 }} /> Everyone must acknowledge this version{isNew ? ' (always, for a first version)' : ''}</label>
          <button className="btn" type="submit" disabled={busy}>{busy ? 'Publishing…' : 'Publish version'}</button>
        </form>
      </div>
      <section className="card stack" style={{ gap: 0 }}>
        <h2 className="h2" style={{ marginBottom: 8 }}>All policies</h2>
        {rows.length === 0 ? <p className="m" style={{ margin: 0 }}>None yet.</p> : null}
        {rows.map((p) => (
          <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', padding: '10px 0', borderTop: '1px solid #eef1f4', fontSize: 14 }}>
            <span>
              <Link to="/policies/manage" search={{ policy: p.id }} style={{ fontWeight: 600 }}>{p.title}</Link>
              {p.versionNo ? ` · v${p.versionNo} · effective ${formatDate(p.effectiveFrom)}` : ' · no version yet'}
              {p.coversDeclarations ? ' · saved with declarations' : ''}
            </span>
            <span className="m">{p.total ? `${Math.round((p.done / p.total) * 100)}% acknowledged` : '—'}</span>
          </div>
        ))}
      </section>
    </AppShell>
  )
}
