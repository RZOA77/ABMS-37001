import { Link, createFileRoute } from '@tanstack/react-router'
import { AppShell, Bar, PageHead, Stat } from '../components/ui'

export const Route = createFileRoute('/dashboard')({ component: Dashboard })

// Sample figures. The real dashboard counts records; it never shows case content.
function Dashboard() {
  return (
    <AppShell role="management" active="dashboard">
      <PageHead
        title="Anti-bribery overview"
        sub="For top management oversight (ISO 37001 clause 5.1). Counts only, no case details."
        action={<select className="i auto" aria-label="Period"><option>Q4 2026 (Oct–Dec)</option><option>Q3 2026</option></select>}
      />
      <div className="grid4">
        <Link to="/risks" style={{ textDecoration: 'none', color: 'inherit' }}><Stat label="Open high risks" value={3} note="of 6 risks" color="#8b1a1a" /></Link>
        <Link to="/risks" style={{ textDecoration: 'none', color: 'inherit' }}><Stat label="Risk reviews overdue" value={2} note="oldest 18 days" /></Link>
        <Stat label="Open cases" value={4} note="oldest open 34 days" />
        <Link to="/policies/manage" style={{ textDecoration: 'none', color: 'inherit' }}><Stat label="ABC Policy v3.0 acknowledged" value="62%" note="148 of 240 staff" /></Link>
      </div>
      <div className="grid2">
        <section className="card stack">
          <div className="head" style={{ alignItems: 'baseline' }}><h2 className="h2">Declarations this quarter</h2><span className="m" style={{ fontSize: 14 }}>48 total</span></div>
          <Bar label="Noted" pct={56} value={27} color="#4f5bd5" />
          <Bar label="Approved" pct={25} value={12} color="#15803d" />
          <Bar label="Pending" pct={13} value={6} color="#c2700b" />
          <Bar label="Rejected" pct={6} value={3} color="#b91c1c" />
          <div className="m small">2 involved a public official.</div>
        </section>
        <section className="card stack">
          <h2 className="h2">Cases this quarter</h2>
          <Bar label="Received" pct={100} value={5} />
          <Bar label="Closed" pct={20} value={1} color="#15803d" />
          <Bar label="Open" pct={80} value={4} color="#c2700b" />
          <div className="m small">4 of 5 reported anonymously. Median time to assign: 2 days.</div>
        </section>
      </div>
      <section className="card stack" style={{ gap: 0 }}>
        <h2 className="h2" style={{ marginBottom: 8 }}>Waiting for you</h2>
        <div className="head" style={{ alignItems: 'center', padding: '12px 0', borderTop: '1px solid #eef1f4', fontSize: 14 }}>
          <span><strong>Approve third party:</strong> Borneo Permit Services · high-risk agent</span>
          <Link className="btn2" to="/third-parties/$partyId" params={{ partyId: 'tp-04' }}>Review</Link>
        </div>
        <div className="head" style={{ alignItems: 'center', padding: '12px 0', borderTop: '1px solid #eef1f4', fontSize: 14 }}>
          <span><strong>Quarterly evidence pack</strong> for Q3 2026 is ready to sign off</span>
          <Link className="btn2" to="/evidence">Open</Link>
        </div>
      </section>
    </AppShell>
  )
}
