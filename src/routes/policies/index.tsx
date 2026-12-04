import { Link, createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { AppShell, Badge, PageHead } from '../../components/ui'
import { formatDate, shellRoleFor } from '../../lib/roles'
import { listPoliciesFn } from '../../server/policies.functions'

// Everyone signed in reads every published policy and their own status (roles grid).
export const Route = createFileRoute('/policies/')({
  loader: () => listPoliciesFn(),
  component: Policies,
})

function Policies() {
  const rows = Route.useLoaderData()
  const { viewer } = Route.useRouteContext()
  const [q, setQ] = useState('')
  const [status, setStatus] = useState('all')
  const shown = rows.filter(
    (p) =>
      p.title.toLowerCase().includes(q.trim().toLowerCase()) &&
      (status === 'all' || (status === 'todo' ? !p.acknowledgedAt : !!p.acknowledgedAt)),
  )
  return (
    <AppShell role={shellRoleFor(viewer?.roles)} active="policies">
      <PageHead title="Policies" sub="Read each policy and confirm you understand it. Your acknowledgement is recorded with the version and date." />
      <div className="toolbar">
        <input className="i" type="search" placeholder="Search policies" aria-label="Search policies" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: '1 1 280px', maxWidth: 420 }} />
        <select className="i auto" aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="all">All statuses</option>
          <option value="todo">To acknowledge</option>
          <option value="done">Acknowledged</option>
        </select>
      </div>
      <section className="card flush">
        <div className="scroll">
          <table className="t">
            <thead><tr><th>Policy</th><th>Version</th><th>Effective</th><th>Your status</th><th /></tr></thead>
            <tbody>
              {shown.map((p) => (
                <tr key={p.id}>
                  <td style={{ fontWeight: 600 }}>{p.title}</td>
                  <td>v{p.versionNo}</td>
                  <td>{formatDate(p.effectiveFrom)}</td>
                  <td>{p.acknowledgedAt ? <><Badge tone="ok">Acknowledged</Badge> <span className="m small">{formatDate(p.acknowledgedAt)}</span></> : <Badge tone="pending">To acknowledge</Badge>}</td>
                  <td><Link to="/policies/$policyId" params={{ policyId: p.id }} style={{ fontWeight: p.acknowledgedAt ? 400 : 600 }}>{p.acknowledgedAt ? 'View' : 'Read and acknowledge'}</Link></td>
                </tr>
              ))}
              {rows.length === 0 ? <tr><td colSpan={5} className="m">No policies have been published yet.</td></tr> : shown.length === 0 ? <tr><td colSpan={5} className="m">No policies match.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </section>
    </AppShell>
  )
}
