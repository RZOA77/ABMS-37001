import { Link, createFileRoute, notFound, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { AppShell, PageHead } from '../../components/ui'
import { policies } from '../../data/sample'

export const Route = createFileRoute('/policies/$policyId')({
  loader: ({ params }) => {
    const policy = policies.find((p) => p.id === params.policyId)
    if (!policy) throw notFound()
    return policy
  },
  component: PolicyRead,
})

function PolicyRead() {
  const p = Route.useLoaderData()
  const [agreed, setAgreed] = useState(false)
  const navigate = useNavigate()
  const lines = [96, 92, 88, 60]
  return (
    <AppShell role="staff" active="policies">
      <PageHead
        back={<Link className="back" to="/policies">← Policies</Link>}
        title={p.title}
        sub={`Version ${p.version.replace('v', '')} · effective ${p.effective} · owner: Compliance`}
        action={<a className="btn2" href="#">Download PDF</a>}
      />
      <section className="card" style={{ background: '#eef4fa', borderColor: '#cfe0f0' }}>
        <h2 className="h2" style={{ fontSize: 15, marginBottom: 6 }}>What's changed</h2>
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>[Short summary of the changes, written by the compliance officer when the version is published.]</p>
      </section>
      <section className="card stack" style={{ height: 420, overflow: 'auto', padding: '32px 40px' }} tabIndex={0} aria-label="Policy document">
        <div className="m small" style={{ fontWeight: 600, letterSpacing: '.06em', textTransform: 'uppercase' }}>Policy document · page 1</div>
        {['1. Purpose and scope', '2. Zero tolerance for bribery', '3. Gifts, hospitality and donations'].map((h) => (
          <div key={h} className="stack" style={{ gap: 10 }}>
            <div style={{ fontSize: 18, fontWeight: 700, marginTop: 6 }}>{h}</div>
            {lines.map((w, i) => <div key={i} style={{ height: 10, borderRadius: 4, background: '#e6eaef', width: `${w}%` }} />)}
          </div>
        ))}
        <p className="hint">[The real policy PDF is shown here.]</p>
      </section>
      {p.acked ? (
        <section className="card"><strong>You acknowledged this version on {p.acked}.</strong></section>
      ) : (
        <form className="card stack decide" onSubmit={(e) => { e.preventDefault(); navigate({ to: '/policies' }) }}>
          <label className="check" style={{ fontSize: 15 }}>
            <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} style={{ width: 20, height: 20, marginTop: 2, flex: 'none' }} />
            <span>I have read and understood the {p.title} {p.version}, and I will comply with it.</span>
          </label>
          <div className="toolbar" style={{ gap: 16 }}>
            <button className="btn" type="submit" disabled={!agreed} style={{ opacity: agreed ? 1 : 0.55 }}>Acknowledge</button>
            <span className="m small">Recorded as: Aisyah Rahman · {p.version} · today's date and time</span>
          </div>
        </form>
      )}
    </AppShell>
  )
}
