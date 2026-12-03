import { Link, createFileRoute, notFound } from '@tanstack/react-router'
import { AppShell, Badge, PageHead } from '../../../components/ui'
import { ratingTone, thirdParties } from '../../../data/sample'

export const Route = createFileRoute('/third-parties/$partyId/')({
  loader: ({ params }) => {
    const t = thirdParties.find((x) => x.id === params.partyId)
    if (!t) throw notFound()
    return t
  },
  component: ThirdPartyDetail,
})

function ThirdPartyDetail() {
  const t = Route.useLoaderData()
  const isAgent = t.type === 'Agent'
  return (
    <AppShell role="compliance" active="thirdparties">
      <PageHead
        back={<Link className="back" to="/third-parties">← Third parties</Link>}
        title={
          <span style={{ display: 'inline-flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
            {t.name}
            {t.risk === 'Not rated' ? <Badge tone="gray">Not rated</Badge> : <Badge tone={ratingTone[t.risk]}>{t.risk} risk</Badge>}
            <Badge tone={t.status === 'Approved' ? 'ok' : 'pending'}>{t.status === 'Approved' ? 'Approved' : 'Pending approval'}</Badge>
          </span>
        }
        action={
          <div className="toolbar">
            <button className="btn2" type="button">Edit details</button>
            <Link className="btn" to="/third-parties/$partyId/due-diligence" params={{ partyId: t.id }}>{t.status === 'Pending' ? 'Continue due-diligence check' : 'Start new check'}</Link>
          </div>
        }
      />
      <div className="row">
        <section className="card" style={{ flex: '999 1 460px', padding: 28 }}>
          <dl className="dl">
            <dt>Registration no.</dt><dd>{t.reg}</dd>
            <dt>Type</dt><dd>{t.type}</dd>
            <dt>Country</dt><dd>{t.country}</dd>
            <dt>What they do for us</dt><dd>{isAgent ? 'Prepare and submit building and operating permit applications to local councils in Sabah.' : '[Description of goods or services supplied.]'}</dd>
            <dt>Deals with public officials</dt><dd>{isAgent ? <Badge tone="flag">Yes, on our behalf</Badge> : 'No'}</dd>
            <dt>Owners</dt><dd>[Owner names and shares]</dd>
            <dt>Main contact</dt><dd>[Contact name] · [email]</dd>
            <dt>Linked risk</dt><dd><Link to="/risks/$riskId" params={{ riskId: isAgent ? 'R-02' : 'R-01' }}>{isAgent ? 'R-02 Facilitation payments for permits' : 'R-01 Kickbacks in supplier selection'}</Link></dd>
          </dl>
        </section>
        <aside className="card stack callout amber" style={{ flex: '1 1 260px', display: 'flex', flexDirection: 'column', padding: '20px 24px' }}>
          <h2 className="h2" style={{ fontSize: 15 }}>Before approval</h2>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 14, lineHeight: 1.6 }}>
            <li>Due-diligence check completed</li>
            <li>Anti-bribery clause in the contract</li>
            <li>Approved by someone other than the person who did the check</li>
          </ul>
          <div className="m small">High-risk agents are re-checked every year.</div>
        </aside>
      </div>
      <section className="card flush" style={{ paddingTop: 14 }}>
        <h2 className="h2" style={{ padding: '0 12px 6px' }}>Due-diligence checks</h2>
        <div className="scroll">
          <table className="t" style={{ minWidth: 620 }}>
            <thead><tr><th>Started</th><th>Done by</th><th>Result</th><th>Approved by</th><th>Status</th></tr></thead>
            <tbody>
              {t.status === 'Pending'
                ? <tr><td>1 Dec 2026</td><td>Priya Nair</td><td className="m">—</td><td className="m">—</td><td><Badge tone="pending">In progress · 4 of 7 checks</Badge></td></tr>
                : <tr><td>{t.last}</td><td>Priya Nair</td><td>{t.risk} risk</td><td>Lim Wei Ming</td><td><Badge tone="ok">Approved</Badge></td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </AppShell>
  )
}
