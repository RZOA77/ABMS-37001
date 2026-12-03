import { Link, createFileRoute } from '@tanstack/react-router'
import { AppShell, Badge, PageHead, Stat } from '../../components/ui'

export const Route = createFileRoute('/home/admin')({ component: HomeAdmin })

function HomeAdmin() {
  return (
    <AppShell role="admin" active="home">
      <PageHead
        title="Good afternoon, Siti"
        sub="Accounts and roles for [Organisation name]."
        action={<div className="toolbar"><Link className="btn2" to="/users/import">Import CSV</Link><Link className="btn" to="/users/invite">Invite user</Link></div>}
      />
      <div className="grid3">
        <Stat label="Active users" value={240} />
        <Stat label="Invites not yet accepted" value={2} />
        <Stat label="Deactivated" value={6} />
      </div>
      <section className="card flush">
        <div style={{ padding: '14px 12px 6px' }}><h2 className="h2">Needs your action</h2></div>
        <div className="scroll">
          <table className="t">
            <thead><tr><th>Item</th><th>Since</th><th>Why it's here</th><th /></tr></thead>
            <tbody>
              <tr><td>Nurul Huda<div className="m small">Business development</div></td><td>25 Nov 2026</td><td>Invite expires in 2 days</td><td><Link to="/users/invite" style={{ fontWeight: 600 }}>Resend invite</Link></td></tr>
              <tr><td>Jason Wong<div className="m small">Finance</div></td><td>1 Dec 2026</td><td>Invite sent, not yet accepted</td><td><Link to="/users/invite" style={{ fontWeight: 600 }}>Resend invite</Link></td></tr>
              <tr><td>4 staff in Operations<div className="m small">From the 1 Dec CSV import</div></td><td>1 Dec 2026</td><td>No line manager set, so their declarations go to compliance</td><td><Link to="/users" style={{ fontWeight: 600 }}>Fix</Link></td></tr>
            </tbody>
          </table>
        </div>
      </section>
      <section className="card flush">
        <div style={{ padding: '14px 12px 6px', display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
          <h2 className="h2">Recent account changes</h2>
          <Link to="/audit" style={{ fontSize: 14, fontWeight: 600 }}>Full audit log</Link>
        </div>
        <div className="scroll">
          <table className="t">
            <thead><tr><th>When</th><th>Who</th><th>Change</th></tr></thead>
            <tbody>
              <tr><td>3 Dec 2026, 09:12</td><td>Siti Aminah</td><td>Gave Hafiz Ismail the <Badge tone="gray">Investigator</Badge> role</td></tr>
              <tr><td>2 Dec 2026, 16:40</td><td>Siti Aminah</td><td>Deactivated Farid Hassan · pending approvals moved to Ravi Chandran</td></tr>
              <tr><td>1 Dec 2026, 10:05</td><td>Siti Aminah</td><td>Imported 12 users from CSV · 2 rows rejected</td></tr>
            </tbody>
          </table>
        </div>
      </section>
      <p className="m small" style={{ margin: 0 }}>As an administrator you manage accounts only. You can't see cases, declarations or reporter identity.</p>
    </AppShell>
  )
}
