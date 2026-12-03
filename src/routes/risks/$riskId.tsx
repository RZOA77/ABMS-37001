import { Link, createFileRoute, notFound, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { AppShell, Badge, PageHead } from '../../components/ui'
import { ratingOf, ratingTone, risks } from '../../data/sample'

export const Route = createFileRoute('/risks/$riskId')({
  loader: ({ params }) => {
    const r = risks.find((x) => x.id === params.riskId)
    if (!r) throw notFound()
    return r
  },
  component: RiskDetail,
})

const controls = [
  { c: 'Three quotes needed above RM 50,000', owner: 'Aisyah Rahman', eff: 'Effective', tested: '2 Sep 2026' },
  { c: 'Conflict-of-interest declaration by tender panel', owner: 'Priya Nair', eff: 'Effective', tested: '2 Sep 2026' },
  { c: 'Due diligence before a new supplier is approved', owner: 'Priya Nair', eff: 'Partly effective', tested: '15 Jul 2026' },
  { c: 'Finance checks invoice against purchase order', owner: 'Jason Wong', eff: 'Effective', tested: '1 Aug 2026' },
]
const LABELS = ['', 'Rare', 'Unlikely', 'Possible', 'Likely', 'Almost certain']
const IMPACT = ['', 'Minor', 'Moderate', 'Significant', 'Major', 'Severe']

function RiskDetail() {
  const r = Route.useLoaderData()
  const navigate = useNavigate()
  const [likelihood, setLikelihood] = useState(r.likelihood)
  const [impact, setImpact] = useState(r.impact)
  const rating = ratingOf(likelihood, impact)
  const color = rating === 'High' ? '#8b1a1a' : rating === 'Medium' ? '#8a3b0b' : '#14532d'
  return (
    <AppShell role="compliance" active="risks">
      <PageHead
        back={<Link className="back" to="/risks">← Risk register</Link>}
        title={<span style={{ display: 'inline-flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}><span className="m" style={{ fontSize: 18 }}>{r.id}</span>{r.title}<Badge tone={ratingTone[rating]}>{rating}</Badge></span>}
      />
      <div className="row">
        <form className="card stack" style={{ flex: '999 1 460px', padding: 28, gap: 16 }} onSubmit={(e) => { e.preventDefault(); navigate({ to: '/risks' }) }}>
          <label className="f">Description<textarea className="i" rows={3} defaultValue="Staff involved in choosing suppliers are offered payments or favours in return for awarding contracts or approving inflated invoices." /></label>
          <div className="grid2">
            <label className="f">Area<input className="i" defaultValue={r.area} /></label>
            <label className="f">Owner<input className="i" defaultValue={r.owner} /></label>
            <label className="f">Likelihood (1–5)
              <select className="i" value={likelihood} onChange={(e) => setLikelihood(Number(e.target.value))}>
                {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} · {LABELS[n]}</option>)}
              </select>
            </label>
            <label className="f">Impact (1–5)
              <select className="i" value={impact} onChange={(e) => setImpact(Number(e.target.value))}>
                {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} · {IMPACT[n]}</option>)}
              </select>
            </label>
            <label className="f">Next review<input className="i" defaultValue={r.review} /></label>
            <label className="f">Status<select className="i"><option>Open</option><option>Accepted</option><option>Retired</option></select></label>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}><button className="btn" type="submit">Save changes</button></div>
        </form>
        <aside className="card stack" style={{ flex: '1 1 240px', gap: 10 }} aria-live="polite">
          <h2 className="h2" style={{ fontSize: 15 }}>Rating</h2>
          <div style={{ fontSize: 14 }}>Likelihood {likelihood} × impact {impact}</div>
          <div style={{ fontSize: 34, fontWeight: 700, color }}>{likelihood * impact} · {rating}</div>
          <div className="m small" style={{ lineHeight: 1.45 }}>High is 12 or more, medium 6–11, low 5 or less. Worked out by the system, not typed in.</div>
          {r.overdue ? <div style={{ marginTop: 6, padding: '10px 12px', borderRadius: 8, background: '#fee2e2', color: '#8b1a1a', fontSize: 13, fontWeight: 600 }}>Review overdue since {r.review}</div> : null}
        </aside>
      </div>
      <section className="card flush" style={{ paddingTop: 14 }}>
        <div className="head" style={{ alignItems: 'center', padding: '0 12px 6px' }}><h2 className="h2">Controls</h2><button className="btn2" type="button">Add control</button></div>
        <div className="scroll">
          <table className="t" style={{ minWidth: 640 }}>
            <thead><tr><th>Control</th><th>Owner</th><th>Effectiveness</th><th>Last tested</th></tr></thead>
            <tbody>
              {controls.map((c) => (
                <tr key={c.c}><td>{c.c}</td><td>{c.owner}</td><td><Badge tone={c.eff === 'Effective' ? 'ok' : 'pending'}>{c.eff}</Badge></td><td>{c.tested}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </AppShell>
  )
}
