import { createFileRoute } from '@tanstack/react-router'
import { AppShell, Bar, PageHead } from '../../components/ui'
import { policies } from '../../data/sample'

export const Route = createFileRoute('/policies/manage')({ component: PolicyManagement })

const depts = [
  { name: 'Finance', done: 15, total: 15 },
  { name: 'Procurement', done: 18, total: 22 },
  { name: 'Projects', done: 45, total: 70 },
  { name: 'Operations', done: 50, total: 98 },
  { name: 'Business dev.', done: 20, total: 35 },
]

function PolicyManagement() {
  const done = depts.reduce((s, d) => s + d.done, 0)
  const total = depts.reduce((s, d) => s + d.total, 0)
  return (
    <AppShell role="compliance" active="policyadmin">
      <PageHead title="Policy management" sub="Publish new versions and track who has acknowledged them. Old versions stay on record." />
      <div className="row">
        <section className="card stack" style={{ flex: '999 1 440px' }}>
          <div className="head" style={{ alignItems: 'center' }}>
            <h2 className="h2">ABC Policy v3.0 · acknowledgements</h2>
            <button className="btn2" type="button">Remind {total - done} people</button>
          </div>
          <div style={{ fontSize: 30, fontWeight: 700 }}>{done} <span className="m" style={{ fontSize: 16, fontWeight: 500 }}>of {total} staff · {Math.round((done / total) * 100)}%</span></div>
          {depts.map((d) => <Bar key={d.name} label={d.name} pct={(d.done / d.total) * 100} value={`${d.done} / ${d.total}`} />)}
          <a href="#" style={{ fontSize: 14, fontWeight: 600 }}>See who hasn't acknowledged</a>
        </section>
        <form className="card stack" style={{ flex: '1 1 320px' }} onSubmit={(e) => e.preventDefault()}>
          <h2 className="h2">Publish a new version</h2>
          <label className="f">Policy<select className="i">{policies.map((p) => <option key={p.id}>{p.title}</option>)}</select></label>
          <div className="grid2" style={{ gap: 12 }}>
            <label className="f">Version<input className="i" defaultValue="v2.2" /></label>
            <label className="f">Effective from<input className="i" type="date" defaultValue="2027-01-01" /></label>
          </div>
          <label className="f">Policy PDF<input className="i" type="file" accept="application/pdf" /></label>
          <label className="f">What's changed<textarea className="i" rows={3} placeholder="Shown to staff before they read" /></label>
          <label className="check"><input type="checkbox" defaultChecked style={{ marginTop: 3 }} /> Everyone must acknowledge this version</label>
          <button className="btn" type="submit">Publish version</button>
        </form>
      </div>
      <section className="card stack" style={{ gap: 0 }}>
        <h2 className="h2" style={{ marginBottom: 8 }}>All policies</h2>
        {policies.map((p) => (
          <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', padding: '10px 0', borderTop: '1px solid #eef1f4', fontSize: 14 }}>
            <span><strong>{p.title}</strong> · {p.version} · {p.effective}</span>
            <span className="m">{p.rate}% acknowledged</span>
          </div>
        ))}
      </section>
    </AppShell>
  )
}
