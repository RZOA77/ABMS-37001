import { Link, createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { AppShell, Badge, PageHead } from '../../components/ui'
import { declarations, declTone, rm, type DeclStatus } from '../../data/sample'

export const Route = createFileRoute('/declarations/')({ component: MyDeclarations })

const FILTERS: Array<'All' | DeclStatus> = ['All', 'Pending', 'Approved', 'Rejected', 'Noted']

function MyDeclarations() {
  const mine = declarations.filter((d) => d.declarant === 'Aisyah Rahman')
  const [filter, setFilter] = useState<'All' | DeclStatus>('All')
  const rows = filter === 'All' ? mine : mine.filter((d) => d.status === filter)
  return (
    <AppShell role="staff" active="mydecl">
      <PageHead
        title="My declarations"
        sub="Gifts, hospitality and donations you have given or received. Items above RM 300 need your manager's approval."
        action={<Link className="btn" to="/declarations/new">New declaration</Link>}
      />
      <div className="pills" role="group" aria-label="Filter by status">
        {FILTERS.map((f) => (
          <button key={f} type="button" className={`pill${filter === f ? ' on' : ''}`} aria-pressed={filter === f} onClick={() => setFilter(f)}>
            {f} · {f === 'All' ? mine.length : mine.filter((d) => d.status === f).length}
          </button>
        ))}
      </div>
      <section className="card flush">
        <div className="scroll">
          <table className="t">
            <thead><tr><th>Date</th><th>What</th><th>Counterparty</th><th>Value</th><th>Status</th><th>Decided by</th></tr></thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.id}>
                  <td>{d.date}</td>
                  <td><Link to="/declarations/mine/$declarationId" params={{ declarationId: d.id }} style={{ fontWeight: 600 }}>{d.title}</Link><div className="m small">{d.kind}</div></td>
                  <td>{d.counterparty}</td>
                  <td>{rm(d.valueSen)}</td>
                  <td><Badge tone={declTone[d.status]}>{d.status}</Badge></td>
                  <td>
                    {d.status === 'Pending' ? <span className="m">Waiting for Daniel Tan</span>
                      : d.status === 'Noted' ? <span className="m">Below limit, no approval needed</span>
                      : <>{d.decidedBy}{d.note ? <div className="m small">"{d.note}"</div> : null}</>}
                  </td>
                </tr>
              ))}
              {rows.length === 0 ? <tr><td colSpan={6} className="m">Nothing here.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </section>
    </AppShell>
  )
}
