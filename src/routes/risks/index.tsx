import { Link, createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { AppShell, Badge, PageHead, Stat } from '../../components/ui'
import { ratingOf, ratingTone, risks } from '../../data/sample'

export const Route = createFileRoute('/risks/')({ component: RiskRegister })

function RiskRegister() {
  const [q, setQ] = useState('')
  const [rating, setRating] = useState('All')
  const withRating = risks.map((r) => ({ ...r, rating: ratingOf(r.likelihood, r.impact) }))
  const rows = withRating.filter((r) => r.title.toLowerCase().includes(q.toLowerCase()) && (rating === 'All' || r.rating === rating))
  const count = (x: string) => withRating.filter((r) => r.rating === x).length
  return (
    <AppShell role="compliance" active="risks">
      <PageHead
        title="Bribery risk register"
        sub="Each risk has an owner, a rating and the controls that reduce it. ISO 37001 clause 4.5."
        action={<Link className="btn" to="/risks/$riskId" params={{ riskId: 'R-01' }}>Add risk</Link>}
      />
      <div className="grid4">
        <Stat label="High" value={count('High')} color="#8b1a1a" />
        <Stat label="Medium" value={count('Medium')} color="#8a3b0b" />
        <Stat label="Low" value={count('Low')} color="#14532d" />
        <Stat label="Review overdue" value={withRating.filter((r) => r.overdue).length} />
      </div>
      <div className="toolbar">
        <input className="i" type="search" placeholder="Search risks" aria-label="Search risks" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: '1 1 260px' }} />
        <select className="i auto" aria-label="Rating" value={rating} onChange={(e) => setRating(e.target.value)}>
          <option value="All">All ratings</option><option>High</option><option>Medium</option><option>Low</option>
        </select>
      </div>
      <section className="card flush">
        <div className="scroll">
          <table className="t">
            <thead><tr><th>ID</th><th>Risk</th><th>Area</th><th>Owner</th><th>Rating</th><th>Controls</th><th>Next review</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="m">{r.id}</td>
                  <td><Link to="/risks/$riskId" params={{ riskId: r.id }} style={{ fontWeight: 600 }}>{r.title}</Link></td>
                  <td>{r.area}</td>
                  <td>{r.owner}</td>
                  <td><Badge tone={ratingTone[r.rating]}>{r.rating}</Badge></td>
                  <td>{r.controls}</td>
                  <td style={r.overdue ? { color: '#8b1a1a', fontWeight: 600 } : undefined}>{r.review}{r.overdue ? ' · overdue' : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </AppShell>
  )
}
