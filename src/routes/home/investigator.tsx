import { Link, createFileRoute } from '@tanstack/react-router'
import { AppShell, Badge, LockIcon, PageHead, Stat } from '../../components/ui'
import { caseTone, cases } from '../../data/sample'

export const Route = createFileRoute('/home/investigator')({ component: HomeInvestigator })

const LAST: Record<string, string> = {
  'SU-7K4Q-29XM': 'Assigned to you today',
  'SU-6MN1-8ZKD': 'Outcome sent to Priya Nair, 1 Dec 2026',
}

function HomeInvestigator() {
  // Only cases assigned to the signed-in investigator. In the real app this filter runs on the server.
  const mine = cases.filter((c) => c.investigator === 'Hafiz Ismail' && c.status !== 'Closed')
  return (
    <AppShell role="investigator" active="home">
      <PageHead title="Good afternoon, Hafiz" sub="You have one new case today." />
      <div className="grid3">
        <Stat label="Assigned to you, open" value={mine.length} />
        <Stat label="New replies from reporters" value={0} />
        <Stat label="Waiting for outcome approval" value={mine.filter((c) => c.status === 'Awaiting outcome approval').length} />
      </div>
      <section className="card flush">
        <div style={{ padding: '14px 12px 6px' }}>
          <h2 className="h2">My cases</h2>
          <p className="sub">Only cases assigned to you appear here.</p>
        </div>
        <div className="scroll">
          <table className="t">
            <thead><tr><th>Reference</th><th>Category</th><th>Received</th><th>Status</th><th>Last activity</th><th /></tr></thead>
            <tbody>
              {mine.map((c) => (
                <tr key={c.id}>
                  <td className="mono">{c.id}</td>
                  <td>{c.category}</td>
                  <td>{c.received}</td>
                  <td><Badge tone={caseTone[c.status]}>{c.status}</Badge></td>
                  <td>{LAST[c.id]}</td>
                  <td><Link to="/cases/$caseId" params={{ caseId: c.id }} style={{ fontWeight: 600 }}>Open</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="card" style={{ display: 'flex', gap: 14, alignItems: 'flex-start' }}>
        <LockIcon />
        <div style={{ fontSize: 14, lineHeight: 1.55 }}>
          <strong>Your confidentiality duties</strong><br />
          <span className="m">
            A reporter's identity shows only on the case screen, only to you, and only if they shared it. Every view is logged.
            Don't copy case details into email, chat or files outside ABMS. If you have a conflict of interest with a case,
            tell Priya Nair so it can be reassigned.
          </span>
        </div>
      </section>
      <section className="card stack" style={{ alignItems: 'flex-start' }}>
        <h2 className="h2">Your own obligations</h2>
        <p className="m" style={{ margin: 0, fontSize: 14 }}>You still declare gifts and acknowledge policies like everyone else. Nothing is outstanding.</p>
        <Link className="btn2" to="/declarations">My declarations</Link>
      </section>
    </AppShell>
  )
}
