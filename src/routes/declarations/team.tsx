import { Link, createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { AppShell, Badge, PageHead } from '../../components/ui'
import { declarations, declTone, rm } from '../../data/sample'

export const Route = createFileRoute('/declarations/team')({ component: TeamDeclarations })

// Daniel Tan's direct reports. In the real app: users whose manager_id is the signed-in user, checked on the server.
const TEAM = ['Aisyah Rahman', 'Kumar Selvam']
const TABS = ['Waiting for you', 'Decided', 'Below limit', 'All'] as const

function TeamDeclarations() {
  const [tab, setTab] = useState<(typeof TABS)[number]>('Waiting for you')
  const team = declarations.filter((d) => TEAM.includes(d.declarant) && !d.official)
  const shown = team.filter((d) =>
    tab === 'Waiting for you' ? d.status === 'Pending'
      : tab === 'Decided' ? d.status === 'Approved' || d.status === 'Rejected'
      : tab === 'Below limit' ? d.status === 'Noted' : true)
  const count = (t: (typeof TABS)[number]) => (t === 'Waiting for you' ? ` · ${team.filter((d) => d.status === 'Pending').length}` : '')
  return (
    <AppShell role="manager" active="register">
      <PageHead title="Team declarations" sub="Declarations from the people who report to you. Your own are in My declarations." />
      <div className="toolbar" style={{ justifyContent: 'space-between' }}>
        <div className="pills" role="group" aria-label="Filter by status">
          {TABS.map((t) => (
            <button key={t} type="button" className={`pill${t === tab ? ' on' : ''}`} aria-pressed={t === tab} onClick={() => setTab(t)}>{t}{count(t)}</button>
          ))}
        </div>
        <div className="toolbar">
          <select className="i auto" aria-label="Person"><option>Everyone in my team</option>{TEAM.map((p) => <option key={p}>{p}</option>)}</select>
          <select className="i auto" aria-label="Period"><option>This year</option><option>This quarter</option><option>Last year</option></select>
        </div>
      </div>
      <section className="card flush">
        <div className="scroll">
          <table className="t">
            <thead><tr><th>Declarant</th><th>What</th><th>Counterparty</th><th>Value</th><th>Date</th><th>Status</th><th>Note</th><th /></tr></thead>
            <tbody>
              {shown.map((d) => (
                <tr key={d.id}>
                  <td>{d.declarant}</td>
                  <td>{d.title}<div className="m small">{d.kind}</div></td>
                  <td>{d.counterparty}</td>
                  <td>{rm(d.valueSen)}</td>
                  <td>{d.date}</td>
                  <td><Badge tone={declTone[d.status]}>{d.status}</Badge></td>
                  <td className="m">{d.note ? `"${d.note}"` : d.status === 'Noted' ? 'Below limit' : ''}</td>
                  <td><Link to="/declarations/$declarationId" params={{ declarationId: d.id }} style={{ fontWeight: 600 }}>{d.status === 'Pending' ? 'Review' : 'View'}</Link></td>
                </tr>
              ))}
              {shown.length === 0 ? <tr><td colSpan={8} className="m">Nothing here.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </section>
      <p className="m small" style={{ margin: 0 }}>
        Anything involving a public official goes to compliance, not to you. If you are away, pending items stay with you; ask compliance to reassign them.
      </p>
    </AppShell>
  )
}
