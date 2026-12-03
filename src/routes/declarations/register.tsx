import { Link, createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { AppShell, Badge, PageHead } from '../../components/ui'
import { declarations, declTone, rm } from '../../data/sample'

export const Route = createFileRoute('/declarations/register')({ component: Register })

function Register() {
  const [q, setQ] = useState('')
  const [type, setType] = useState('All')
  const [status, setStatus] = useState('All')
  const [officialOnly, setOfficialOnly] = useState(false)
  const rows = declarations.filter((d) =>
    (d.declarant + ' ' + d.counterparty).toLowerCase().includes(q.toLowerCase()) &&
    (type === 'All' || d.kind.startsWith(type)) &&
    (status === 'All' || d.status === status) &&
    (!officialOnly || d.official),
  )
  return (
    <AppShell role="compliance" active="register">
      <PageHead
        title="Declarations register"
        sub="Every gift, hospitality and donation declared across the organisation."
        action={<button className="btn2" type="button">Export CSV</button>}
      />
      <div className="toolbar">
        <input className="i" type="search" placeholder="Search declarant or counterparty" aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: '1 1 260px' }} />
        <select className="i auto" aria-label="Type" value={type} onChange={(e) => setType(e.target.value)}>
          <option value="All">All types</option><option>Gift</option><option>Hospitality</option><option>Donation</option>
        </select>
        <select className="i auto" aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="All">All statuses</option><option>Pending</option><option>Approved</option><option>Rejected</option><option>Noted</option>
        </select>
        <label className="check" style={{ alignItems: 'center' }}><input type="checkbox" checked={officialOnly} onChange={(e) => setOfficialOnly(e.target.checked)} /> Public official only</label>
      </div>
      <section className="card flush">
        <div className="scroll">
          <table className="t">
            <thead><tr><th>Declarant</th><th>What</th><th>Counterparty</th><th>Value</th><th>Date</th><th>Status</th><th>Flags</th></tr></thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.id}>
                  <td>{d.declarant}<div className="m small">{d.dept}</div></td>
                  <td><Link to="/declarations/$declarationId" params={{ declarationId: d.id }} style={{ fontWeight: 600 }}>{d.title}</Link><div className="m small">{d.kind}</div></td>
                  <td>{d.counterparty}</td>
                  <td>{rm(d.valueSen)}</td>
                  <td>{d.date}</td>
                  <td><Badge tone={declTone[d.status]}>{d.status}</Badge></td>
                  <td>{d.official ? <Badge tone="flag">Public official</Badge> : null}</td>
                </tr>
              ))}
              {rows.length === 0 ? <tr><td colSpan={7} className="m">No declarations match.</td></tr> : null}
            </tbody>
          </table>
        </div>
        <div className="m small" style={{ padding: 12 }}>Showing {rows.length} of {declarations.length} sample declarations</div>
      </section>
    </AppShell>
  )
}
