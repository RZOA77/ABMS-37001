import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { AppShell, PageHead } from '../components/ui'

export const Route = createFileRoute('/audit')({ component: Audit })

const ROWS = [
  { when: '3 Dec 2026, 09:12', who: 'Siti Aminah', area: 'Accounts', what: 'Gave Hafiz Ismail the Investigator role' },
  { when: '2 Dec 2026, 16:40', who: 'Siti Aminah', area: 'Accounts', what: 'Deactivated Farid Hassan · pending approvals moved to Ravi Chandran' },
  { when: '2 Dec 2026, 11:03', who: 'Priya Nair', area: 'Cases', what: 'Assigned SU-7K4Q-29XM to Hafiz Ismail' },
  { when: '1 Dec 2026, 10:05', who: 'Siti Aminah', area: 'Accounts', what: 'Imported 12 users from CSV · 2 rows rejected' },
  { when: '1 Dec 2026, 09:00', who: 'Priya Nair', area: 'Policies', what: 'Published Anti-Bribery and Corruption Policy v3.0' },
  { when: '28 Nov 2026, 14:22', who: 'Daniel Tan', area: 'Declarations', what: 'Rejected d-1009 Concert tickets (2)' },
  { when: '1 Jul 2026, 08:30', who: 'Priya Nair', area: 'Settings', what: 'Hospitality limit RM 250.00 → RM 300.00' },
]

function Audit() {
  // Compliance sees everything; an administrator sees account changes only. Enforced on the server in the real app.
  const [as, setAs] = useState<'compliance' | 'admin'>('compliance')
  const [area, setArea] = useState('All')
  const scoped = as === 'admin' ? ROWS.filter((r) => r.area === 'Accounts') : ROWS
  const rows = scoped.filter((r) => area === 'All' || r.area === area)
  return (
    <AppShell role={as} active="audit">
      <PageHead title="Audit log" sub="Every change, who made it and when. Entries can't be edited or deleted." action={<button className="btn2" type="button">Export CSV</button>} />
      <div className="toolbar" style={{ justifyContent: 'space-between' }}>
        <div className="toolbar">
          <select className="i auto" aria-label="Area" value={area} onChange={(e) => setArea(e.target.value)}>
            <option>All</option>{[...new Set(scoped.map((r) => r.area))].map((a) => <option key={a}>{a}</option>)}
          </select>
          <input className="i" type="search" placeholder="Search" aria-label="Search" style={{ flex: '1 1 220px' }} />
        </div>
        <div className="pills" role="group" aria-label="Prototype: view as">
          <button type="button" className={`pill${as === 'compliance' ? ' on' : ''}`} onClick={() => { setAs('compliance'); setArea('All') }}>As compliance</button>
          <button type="button" className={`pill${as === 'admin' ? ' on' : ''}`} onClick={() => { setAs('admin'); setArea('All') }}>As administrator</button>
        </div>
      </div>
      <section className="card flush">
        <div className="scroll">
          <table className="t">
            <thead><tr><th>When</th><th>Who</th><th>Area</th><th>Change</th></tr></thead>
            <tbody>{rows.map((r, i) => <tr key={i}><td>{r.when}</td><td>{r.who}</td><td>{r.area}</td><td>{r.what}</td></tr>)}</tbody>
          </table>
        </div>
      </section>
      {as === 'admin' ? <p className="m small" style={{ margin: 0 }}>Administrators see account changes only. Case and declaration entries are hidden.</p> : null}
    </AppShell>
  )
}
