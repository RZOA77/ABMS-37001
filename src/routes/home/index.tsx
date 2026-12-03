import { Link, createFileRoute } from '@tanstack/react-router'
import { AppShell, Badge, PageHead, Stat } from '../../components/ui'
import { declarations, declTone, rm } from '../../data/sample'

export const Route = createFileRoute('/home/')({ component: Home })

function Home() {
  // Line manager view: team declarations above the limit, never their own.
  const waiting = declarations.filter((d) => d.status === 'Pending' && (d.declarant === 'Aisyah Rahman' || d.declarant === 'Kumar Selvam'))
  return (
    <AppShell role="manager" active="home">
      <PageHead
        title="Good afternoon, Daniel"
        sub="Here is what needs your attention today."
        action={<Link className="btn" to="/declarations/new">Declare gift or hospitality</Link>}
      />
      <div className="grid3">
        <Stat label="Awaiting your approval" value={waiting.length} />
        <Stat label="Policies to acknowledge" value={1} />
        <Stat label="My open declarations" value={1} />
      </div>
      <section className="card flush">
        <div style={{ padding: '14px 12px 6px' }}>
          <h2 className="h2">Awaiting your approval</h2>
          <p className="sub">Your team's declarations above the RM 300 limit. You can't approve your own.</p>
        </div>
        <div className="scroll">
          <table className="t">
            <thead><tr><th>Declarant</th><th>Item</th><th>Value</th><th>Date</th><th>Status</th><th /></tr></thead>
            <tbody>
              {waiting.map((d) => (
                <tr key={d.id}>
                  <td>{d.declarant}</td>
                  <td>{d.title} from {d.counterparty}<div className="m small">{d.kind}</div></td>
                  <td>{rm(d.valueSen)}</td>
                  <td>{d.date}</td>
                  <td><Badge tone={declTone[d.status]}>{d.status}</Badge></td>
                  <td><Link to="/declarations/$declarationId" params={{ declarationId: d.id }} style={{ fontWeight: 600 }}>Review</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <div className="grid2">
        <section className="card stack" style={{ alignItems: 'flex-start' }}>
          <h2 className="h2">Policy to acknowledge</h2>
          <div>
            <div style={{ fontWeight: 600 }}>Anti-Bribery and Corruption Policy · v3.0</div>
            <div className="m" style={{ fontSize: 14 }}>Effective 1 Dec 2026 · about 8 minutes to read</div>
          </div>
          <Link className="btn2" to="/policies/$policyId" params={{ policyId: 'abc' }}>Read and acknowledge</Link>
        </section>
        <section className="card stack" style={{ alignItems: 'flex-start' }}>
          <h2 className="h2">Seen something wrong?</h2>
          <p className="m" style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>Raise a concern about bribery or misconduct. You can stay anonymous, and retaliation is not tolerated.</p>
          <Link className="btn2" to="/speak-up">Speak up</Link>
        </section>
      </div>
    </AppShell>
  )
}
