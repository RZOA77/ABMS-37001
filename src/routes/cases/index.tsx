import { Link, createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { AppShell, Badge, LockIcon, PageHead } from '../../components/ui'
import { caseTone, cases } from '../../data/sample'

export const Route = createFileRoute('/cases/')({ component: CaseList })

function CaseList() {
  const [assigned, setAssigned] = useState<Record<string, string>>({})
  const [filter, setFilter] = useState('open')
  const rows = cases.filter((c) => (filter === 'open' ? c.status !== 'Closed' : filter === 'all' ? true : c.status === filter))
  return (
    <AppShell role="compliance" active="cases">
      <PageHead title="Cases" sub="Concerns raised through Speak up. Assign each new case to an investigator." />
      <div className="callout blue" style={{ alignItems: 'center' }}>
        <LockIcon />
        <span>Reporter identity and case files are never shown to compliance. You assign cases and approve outcomes; only the assigned investigator opens the case.</span>
      </div>
      <div className="toolbar">
        <select className="i auto" aria-label="Status" value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="open">Open cases</option><option>New</option><option>Under investigation</option><option>Awaiting outcome approval</option><option>Closed</option><option value="all">All</option>
        </select>
      </div>
      <section className="card flush">
        <div className="scroll">
          <table className="t">
            <thead><tr><th>Reference</th><th>Received</th><th>Category</th><th>Reporter</th><th>Status</th><th>Investigator</th></tr></thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id}>
                  <td>{c.status === 'Awaiting outcome approval' ? <Link className="mono" to="/cases/approve/$caseId" params={{ caseId: c.id }}>{c.id}</Link> : <span className="mono">{c.id}</span>}</td>
                  <td>{c.received}</td>
                  <td>{c.category}</td>
                  <td>{c.reporter}</td>
                  <td><Badge tone={caseTone[c.status]}>{assigned[c.id] ? 'Under investigation' : c.status}</Badge></td>
                  <td>
                    {c.investigator || assigned[c.id] ? (c.investigator || assigned[c.id]) : (
                      <select className="i auto" aria-label={`Assign investigator to ${c.id}`} defaultValue="" onChange={(e) => setAssigned({ ...assigned, [c.id]: e.target.value })} style={{ minWidth: 180 }}>
                        <option value="" disabled>Assign…</option><option>Hafiz Ismail</option><option>Mei Ling Ong</option>
                      </select>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </AppShell>
  )
}
