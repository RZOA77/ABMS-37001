import { Link, createFileRoute } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { AppShell, Badge, PageHead, Stat } from '../../components/ui'
import type { Tone } from '../../data/sample'

export const Route = createFileRoute('/home/compliance')({ component: HomeCompliance })

type Item = { type: string; tone: Tone; item: ReactNode; since: string; why: string; action: ReactNode }

function HomeCompliance() {
  const items: Item[] = [
    { type: 'Risk review', tone: 'no', item: <>R-01 Kickbacks in supplier selection<div className="m small">Owner: Aisyah Rahman</div></>, since: '15 Nov 2026', why: 'Review date passed', action: <Link to="/risks/$riskId" params={{ riskId: 'R-01' }}>Open</Link> },
    { type: 'Declaration', tone: 'pending', item: <>Lunch with agency officers · RM 220.00<div className="m small">Nurul Huda · Business development</div></>, since: '21 Nov 2026', why: 'Public official involved', action: <Link to="/declarations/review/$declarationId" params={{ declarationId: 'd-1045' }}>Review</Link> },
    { type: 'Risk review', tone: 'no', item: <>R-04 Excessive hospitality to win contracts<div className="m small">Owner: Nurul Huda</div></>, since: '30 Nov 2026', why: 'Review date passed', action: <Link to="/risks/$riskId" params={{ riskId: 'R-04' }}>Open</Link> },
    { type: 'Case', tone: 'note', item: <span className="mono">SU-6MN1-8ZKD</span>, since: '1 Dec 2026', why: 'Outcome proposed by Hafiz Ismail', action: <Link to="/cases/approve/$caseId" params={{ caseId: 'SU-6MN1-8ZKD' }}>Approve</Link> },
    { type: 'Case', tone: 'note', item: <span className="mono">SU-9PL2-4HTR</span>, since: '2 Dec 2026', why: 'New, no investigator yet', action: <Link to="/cases">Assign</Link> },
    { type: 'Third party', tone: 'gray', item: <>Borneo Permit Services<div className="m small">Agent · high risk</div></>, since: '2 Dec 2026', why: 'Due diligence in progress (4 of 7 checks)', action: <Link to="/third-parties/$partyId" params={{ partyId: 'tp-04' }}>Open</Link> },
  ]
  return (
    <AppShell role="compliance" active="home">
      <PageHead title="Good afternoon, Priya" sub="Six items need a decision from compliance." />
      <div className="grid4">
        <Stat label="Public-official reviews" value={1} />
        <Stat label="New cases to assign" value={1} />
        <Stat label="Outcomes to approve" value={1} />
        <Stat label="Risk reviews overdue" value={2} color="#8b1a1a" />
      </div>
      <section className="card flush">
        <div style={{ padding: '14px 12px 6px' }}>
          <h2 className="h2">Needs your action</h2>
          <p className="sub">Oldest first. Case items show the reference only; case content stays with the investigator.</p>
        </div>
        <div className="scroll">
          <table className="t">
            <thead><tr><th>Type</th><th>Item</th><th>Waiting since</th><th>Why it's here</th><th /></tr></thead>
            <tbody>
              {items.map((it, i) => (
                <tr key={i}>
                  <td><Badge tone={it.tone}>{it.type}</Badge></td>
                  <td>{it.item}</td>
                  <td>{it.since}</td>
                  <td>{it.why}</td>
                  <td style={{ fontWeight: 600 }}>{it.action}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <div className="grid2">
        <section className="card stack" style={{ alignItems: 'flex-start' }}>
          <h2 className="h2">ABC Policy v3.0 acknowledgements</h2>
          <div style={{ fontSize: 14 }}><strong>148 of 240 staff</strong> <span className="m">· 62% · due 31 Dec 2026</span></div>
          <div className="track" style={{ width: '100%' }}><div style={{ width: '62%', background: '#12355b' }} /></div>
          <Link className="btn2" to="/policies/manage">See who hasn't acknowledged</Link>
        </section>
        <section className="card stack" style={{ alignItems: 'flex-start' }}>
          <h2 className="h2">Evidence pack</h2>
          <p className="m" style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>Last export: Q3 2026, on 2 Oct 2026. Q4 2026 ends on 31 Dec 2026.</p>
          <Link className="btn2" to="/evidence">Go to evidence pack</Link>
        </section>
      </div>
    </AppShell>
  )
}
