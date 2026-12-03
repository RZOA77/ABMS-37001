import { Link, createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { AppShell, Badge, PageHead } from '../../components/ui'
import { ratingTone, thirdParties } from '../../data/sample'

export const Route = createFileRoute('/third-parties/')({ component: ThirdParties })

function ThirdParties() {
  const [q, setQ] = useState('')
  const [type, setType] = useState('All')
  const [status, setStatus] = useState('All')
  const rows = thirdParties.filter((t) =>
    (t.name + ' ' + t.reg).toLowerCase().includes(q.toLowerCase()) &&
    (type === 'All' || t.type === type) &&
    (status === 'All' || t.status === status),
  )
  return (
    <AppShell role="compliance" active="thirdparties">
      <PageHead
        title="Third parties"
        sub="Suppliers, agents and partners, with their bribery risk and due-diligence status."
        action={<div className="toolbar"><Link className="btn2" to="/third-parties/import">Import CSV</Link><Link className="btn" to="/third-parties/new">Add third party</Link></div>}
      />
      <div className="toolbar">
        <input className="i" type="search" placeholder="Search name or registration no." aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: '1 1 260px' }} />
        <select className="i auto" aria-label="Type" value={type} onChange={(e) => setType(e.target.value)}><option value="All">All types</option><option>Supplier</option><option>Agent</option></select>
        <select className="i auto" aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}><option value="All">All statuses</option><option>Pending</option><option>Approved</option></select>
      </div>
      <section className="card flush">
        <div className="scroll">
          <table className="t">
            <thead><tr><th>Name</th><th>Type</th><th>Country</th><th>Risk</th><th>Status</th><th>Last check</th><th>Next check due</th></tr></thead>
            <tbody>
              {rows.map((t) => (
                <tr key={t.id}>
                  <td><Link to="/third-parties/$partyId" params={{ partyId: t.id }} style={{ fontWeight: 600 }}>{t.name}</Link><div className="m small">{t.reg}</div></td>
                  <td>{t.type}</td>
                  <td>{t.country}</td>
                  <td>{t.risk === 'Not rated' ? <Badge tone="gray">Not rated</Badge> : <Badge tone={ratingTone[t.risk]}>{t.risk}</Badge>}</td>
                  <td><Badge tone={t.status === 'Approved' ? 'ok' : 'pending'}>{t.status}</Badge></td>
                  <td className={t.status === 'Pending' ? 'm' : undefined}>{t.last}</td>
                  <td className={t.next === '—' ? 'm' : undefined}>{t.next}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </AppShell>
  )
}
