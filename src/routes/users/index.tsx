import { Link, createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { AppShell, Badge, PageHead } from '../../components/ui'
import { users } from '../../data/sample'

export const Route = createFileRoute('/users/')({ component: Users })

function Users() {
  const [q, setQ] = useState('')
  const [status, setStatus] = useState('active')
  const rows = users.filter((u) =>
    (u.name + ' ' + u.email).toLowerCase().includes(q.toLowerCase()) &&
    (status === 'all' || (status === 'active' ? u.active : !u.active)),
  )
  return (
    <AppShell role="admin" active="users">
      <PageHead
        title="Users"
        sub="Users are deactivated, never deleted."
        action={<div className="toolbar"><Link className="btn2" to="/users/import">Import CSV</Link><Link className="btn" to="/users/invite">Invite user</Link></div>}
      />
      <div className="toolbar">
        <input className="i" type="search" placeholder="Search name or email" aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: '1 1 260px' }} />
        <select className="i auto" aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}><option value="active">Active</option><option value="off">Deactivated</option><option value="all">All</option></select>
      </div>
      <section className="card flush">
        <div className="scroll">
          <table className="t">
            <thead><tr><th>Name</th><th>Department</th><th>Manager</th><th>Roles</th><th>Status</th></tr></thead>
            <tbody>
              {rows.map((u) => (
                <tr key={u.id}>
                  <td><Link to="/users/$userId" params={{ userId: u.id }} style={{ fontWeight: 600 }}>{u.name}</Link><div className="m small">{u.email}</div></td>
                  <td>{u.dept}</td>
                  <td className={u.manager === '—' ? 'm' : undefined}>{u.manager}</td>
                  <td>{u.roles.map((r) => <span key={r} style={{ marginRight: 4 }}><Badge tone="gray">{r}</Badge></span>)}</td>
                  <td><Badge tone={u.active ? 'ok' : 'no'}>{u.active ? 'Active' : 'Deactivated'}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </AppShell>
  )
}
