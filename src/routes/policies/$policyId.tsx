import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import { useState } from 'react'
import { AppShell, PageHead } from '../../components/ui'
import { formatDate, formatDateTime, shellRoleFor } from '../../lib/roles'
import { acknowledgePolicyFn, getPolicyFn } from '../../server/policies.functions'

export const Route = createFileRoute('/policies/$policyId')({
  loader: ({ params }) => getPolicyFn({ data: params.policyId }),
  component: PolicyRead,
})

function PolicyRead() {
  const p = Route.useLoaderData()
  const { viewer } = Route.useRouteContext()
  const router = useRouter()
  const [agreed, setAgreed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const fileUrl = `/api/files/policy-versions/${p.versionId}`

  async function acknowledge() {
    setBusy(true)
    setError(null)
    const result = await acknowledgePolicyFn({ data: { versionId: p.versionId } })
    setBusy(false)
    if (!result.ok) {
      setError(result.error)
      return
    }
    await router.invalidate()
  }

  return (
    <AppShell role={shellRoleFor(viewer?.roles)} active="policies">
      <PageHead
        back={<Link className="back" to="/policies">← Policies</Link>}
        title={p.title}
        sub={`Version ${p.versionNo} · effective ${formatDate(p.effectiveFrom)} · published ${formatDate(p.publishedAt)}`}
        action={<a className="btn2" href={fileUrl} target="_blank" rel="noopener">Open PDF</a>}
      />
      <section className="card" style={{ background: '#eef4fa', borderColor: '#cfe0f0' }}>
        <h2 className="h2" style={{ fontSize: 15, marginBottom: 6 }}>What's changed</h2>
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>{p.summary}</p>
        {!p.requiresAck ? <p className="m small" style={{ margin: '8px 0 0' }}>A minor update: an acknowledgement of an earlier version still counts.</p> : null}
      </section>
      <section className="card" style={{ padding: 0, overflow: 'hidden' }}>
        {/* The PDF comes from our own route, after the access check. */}
        <iframe title={`${p.title} v${p.versionNo}`} src={fileUrl} style={{ width: '100%', height: 560, border: 0, display: 'block' }} />
      </section>
      {error ? <div className="callout red" role="alert">{error}</div> : null}
      {p.acknowledgedAt ? (
        <section className="card"><strong>You acknowledged this policy on {formatDateTime(p.acknowledgedAt)}.</strong></section>
      ) : (
        <form className="card stack decide" onSubmit={(e) => { e.preventDefault(); void acknowledge() }}>
          <label className="check" style={{ fontSize: 15 }}>
            <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} style={{ width: 20, height: 20, marginTop: 2, flex: 'none' }} />
            <span>I have read and understood the {p.title} v{p.versionNo}, and I will comply with it.</span>
          </label>
          <div className="toolbar" style={{ gap: 16 }}>
            <button className="btn" type="submit" disabled={!agreed || busy} style={{ opacity: agreed ? 1 : 0.55 }}>{busy ? 'Saving…' : 'Acknowledge'}</button>
            <span className="m small">Recorded as: {viewer?.name} · v{p.versionNo} · the date and time you confirm</span>
          </div>
        </form>
      )}
      {p.history.length ? (
        <section className="card stack" style={{ gap: 0 }}>
          <h2 className="h2" style={{ marginBottom: 8 }}>Earlier versions</h2>
          {p.history.map((v) => (
            <div key={v.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', padding: '10px 0', borderTop: '1px solid #eef1f4', fontSize: 14 }}>
              <span>v{v.versionNo} · effective {formatDate(v.effectiveFrom)}</span>
              <a href={`/api/files/policy-versions/${v.id}`} target="_blank" rel="noopener">Open PDF</a>
            </div>
          ))}
        </section>
      ) : null}
    </AppShell>
  )
}
