import { Link, createFileRoute } from '@tanstack/react-router'
import { AppShell, Badge, PageHead, Stat } from '../../components/ui'
import { declarations, declTone, rm } from '../../data/sample'

export const Route = createFileRoute('/home/staff')({ component: HomeStaff })

function HomeStaff() {
  const mine = declarations.filter((d) => d.declarant === 'Aisyah Rahman')
  const recent = mine.filter((d) => ['d-1048', 'd-1041', 'd-1009'].includes(d.id))
  return (
    <AppShell role="staff" active="home">
      <PageHead
        title="Good afternoon, Aisyah"
        sub="Two things are waiting for you."
        action={<Link className="btn" to="/declarations/new">Declare gift or hospitality</Link>}
      />
      <div className="grid3">
        <Stat label="Policies to acknowledge" value={1} />
        <Stat label="Declarations waiting for a decision" value={mine.filter((d) => d.status === 'Pending').length} />
        <Stat label="Declared this year" value={mine.length} />
      </div>
      <section className="card decide" style={{ display: 'flex', gap: 20, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <div>
          <div className="stat-label">TO DO</div>
          <div style={{ fontWeight: 700, fontSize: 17, marginTop: 4 }}>Acknowledge the Anti-Bribery and Corruption Policy v3.0</div>
          <div className="m" style={{ fontSize: 14, marginTop: 2 }}>Effective 1 Dec 2026 · about 8 minutes to read · due 31 Dec 2026</div>
        </div>
        <Link className="btn" to="/policies/$policyId" params={{ policyId: 'abc' }}>Read and acknowledge</Link>
      </section>
      <section className="card flush">
        <div style={{ padding: '14px 12px 6px', display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <h2 className="h2">My recent declarations</h2>
            <p className="sub">Items above RM 300 go to Daniel Tan, your manager, for approval.</p>
          </div>
          <Link to="/declarations" style={{ fontSize: 14, fontWeight: 600 }}>See all</Link>
        </div>
        <div className="scroll">
          <table className="t">
            <thead><tr><th>Date</th><th>What</th><th>Value</th><th>Status</th><th /></tr></thead>
            <tbody>
              {recent.map((d) => (
                <tr key={d.id}>
                  <td>{d.date}</td>
                  <td>{d.title}<div className="m small">{d.kind} · {d.counterparty}</div></td>
                  <td>{rm(d.valueSen)}</td>
                  <td>
                    <Badge tone={declTone[d.status]}>{d.status}</Badge>
                    <div className="m small" style={{ marginTop: 4 }}>
                      {d.status === 'Pending' ? 'Waiting for Daniel Tan' : d.status === 'Noted' ? 'Below limit' : `"${d.note}"`}
                    </div>
                  </td>
                  <td><Link to="/declarations/mine/$declarationId" params={{ declarationId: d.id }} style={{ fontWeight: 600 }}>View</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <div className="grid2">
        <section className="card stack" style={{ alignItems: 'flex-start' }}>
          <h2 className="h2">Not sure if you need to declare?</h2>
          <p className="m" style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>
            Declare anything you give or receive, before you accept it or within 5 working days. Below RM 300 it is simply noted.
            Anything involving a public official always goes to compliance.
          </p>
          <Link to="/policies" style={{ fontSize: 14, fontWeight: 600 }}>Read the Gifts, Hospitality and Donations Procedure</Link>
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
