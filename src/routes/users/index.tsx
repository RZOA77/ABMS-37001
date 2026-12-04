import { Link, createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { AppShell, Badge, PageHead } from '../../components/ui'
import { roleLabel, STATUS } from '../../lib/roles'
import { listUsersFn } from '../../server/users.functions'

// Admin manages accounts; compliance reads them (roles grid). Anyone else: 404 from the server.
export const Route = createFileRoute('/users/')({
  loader: () => listUsersFn(),
  component: Users,
})

function Users() {
  const rows = Route.useLoaderData()
  const { viewer } = Route.useRouteContext()
  const isAdmin = viewer?.roles.includes('admin') ?? false
  const [q, setQ] = useState('')
  const [status, setStatus] = useState('current')
  const needle = q.trim().toLowerCase()
  const shown = rows.filter(
    (u) =>
      (u.name + ' ' + u.email).toLowerCase().includes(needle) &&
      (status === 'all' || (status === 'current' ? u.status !== 'deactivated' : u.status === status)),
  )
  return (
    <AppShell role={isAdmin ? 'admin' : 'compliance'} active="users">
      <PageHead
        title="Users"
        sub="Users are deactivated, never deleted."
        action={isAdmin ? <div className="toolbar"><Link className="btn" to="/users/invite">Invite user</Link></div> : undefined}
      />
      <div className="toolbar">
        <input className="i" type="search" placeholder="Search name or email" aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: '1 1 260px' }} />
        <select className="i auto" aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="current">Active and invited</option>
          <option value="active">Active</option>
          <option value="invited">Invited</option>
          <option value="deactivated">Deactivated</option>
          <option value="all">All</option>
        </select>
      </div>
      <section className="card flush">
        <div className="scroll">
          <table className="t">
            <thead><tr><th>Name</th><th>Department</th><th>Line manager</th><th>Roles</th><th>Status</th></tr></thead>
            <tbody>
              {shown.map((u) => (
                <tr key={u.id}>
                  <td><Link to="/users/$userId" params={{ userId: u.id }} style={{ fontWeight: 600 }}>{u.name}</Link><div className="m small">{u.email}</div></td>
                  <td>{u.department}</td>
                  <td className={u.managerName ? undefined : 'm'}>{u.managerName ?? '—'}</td>
                  <td>{u.roles.map((r) => <span key={r} style={{ marginRight: 4 }}><Badge tone="gray">{roleLabel(r)}</Badge></span>)}</td>
                  <td><Badge tone={STATUS[u.status].tone}>{STATUS[u.status].label}</Badge></td>
                </tr>
              ))}
              {shown.length === 0 ? <tr><td colSpan={5} className="m">Nobody matches.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </section>
    </AppShell>
  )
}
