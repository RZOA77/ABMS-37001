import { Link, createFileRoute, notFound } from '@tanstack/react-router'
import { useState } from 'react'
import { AppShell, Badge, PageHead } from '../../components/ui'
import { declarations, rm } from '../../data/sample'

export const Route = createFileRoute('/declarations/review/$declarationId')({
  // Compliance reviews only declarations that involve a public official.
  loader: ({ params }) => {
    const d = declarations.find((x) => x.id === params.declarationId && x.official)
    if (!d) throw notFound()
    return d
  },
  component: ComplianceReview,
})

function ComplianceReview() {
  const d = Route.useLoaderData()
  const [pending, setPending] = useState<'' | 'yes' | 'no'>('')
  const [modest, setModest] = useState<'' | 'yes' | 'no'>('')
  const [note, setNote] = useState('')
  const [decided, setDecided] = useState<'' | 'Accepted' | 'Not acceptable'>('')
  const ready = pending && modest && note.trim()
  const first = d.declarant.split(' ')[0]
  return (
    <AppShell role="compliance" active="register">
      <PageHead
        back={<Link className="back" to="/home/compliance">← Home</Link>}
        title={<span style={{ display: 'inline-flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          {d.title}
          <Badge tone={decided === 'Accepted' ? 'ok' : decided ? 'no' : 'pending'}>{decided || 'Waiting for compliance review'}</Badge>
          <Badge tone="flag">Public official</Badge>
        </span>}
        sub="Anything given to or received from a public official comes to compliance whatever the value, because under Section 17A of the MACC Act the organisation is liable for what its people give to officials."
      />
      <div className="row">
        <section className="card" style={{ flex: '999 1 460px', padding: 28 }}>
          <dl className="dl">
            <dt>Declared by</dt><dd>{d.declarant} · {d.dept}</dd>
            <dt>Line manager</dt><dd>Lim Wei Ming · informed, doesn't decide</dd>
            <dt>Type</dt><dd>{d.kind}</dd>
            <dt>Counterparty</dt><dd>{d.counterparty} · 3 officers</dd>
            <dt>Date</dt><dd>{d.date}</dd>
            <dt>Value</dt><dd><strong>{rm(d.valueSen)}</strong> <span className="m">· {rm(Math.round(d.valueSen / 3))} per person</span></dd>
            <dt>Description</dt><dd>Working lunch at a restaurant near the agency after a briefing on the new licensing rules.</dd>
            <dt>Business reason</dt><dd>Briefing ran past noon. No application is open with this agency.</dd>
            <dt>Policy version</dt><dd>Gifts, Hospitality and Donations Procedure v2.1</dd>
          </dl>
        </section>
        <aside className="side-col">
          {decided ? (
            <section className="card stack">
              <h2 className="h2">Decision</h2>
              <div style={{ fontSize: 14 }}>You marked this <strong>{decided.toLowerCase()}</strong> just now.<div className="m small" style={{ marginTop: 6 }}>"{note}"</div></div>
              {decided === 'Not acceptable' ? <p className="m small" style={{ margin: 0 }}>A follow-up was opened for {first} and her manager.</p> : null}
            </section>
          ) : (
            <form className="card stack decide" onSubmit={(e) => e.preventDefault()}>
              <h2 className="h2">Your review</h2>
              <fieldset style={{ border: 0, margin: 0, padding: 0 }} className="stack">
                <legend className="f" style={{ marginBottom: 8 }}>Is any licence, permit, tender or approval pending with this agency?</legend>
                <label className="check"><input type="radio" name="pending" checked={pending === 'yes'} onChange={() => setPending('yes')} /> Yes</label>
                <label className="check"><input type="radio" name="pending" checked={pending === 'no'} onChange={() => setPending('no')} /> No, checked with Licences and permits</label>
              </fieldset>
              <fieldset style={{ border: 0, margin: 0, padding: 0 }} className="stack">
                <legend className="f" style={{ marginBottom: 8 }}>Was it modest, open and for a business purpose?</legend>
                <label className="check"><input type="radio" name="modest" checked={modest === 'yes'} onChange={() => setModest('yes')} /> Yes</label>
                <label className="check"><input type="radio" name="modest" checked={modest === 'no'} onChange={() => setModest('no')} /> No</label>
              </fieldset>
              <label className="f">Note to {first} <span className="hint">Required. Saved in the record.</span>
                <textarea className="i" rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
              </label>
              <div style={{ display: 'flex', gap: 10 }}>
                <button className="btng" type="button" style={{ flex: 1 }} disabled={!ready} onClick={() => setDecided('Accepted')}>Accept</button>
                <button className="btnr" type="button" style={{ flex: 1 }} disabled={!ready} onClick={() => setDecided('Not acceptable')}>Not acceptable</button>
              </div>
              <p className="m small" style={{ margin: 0 }}>{ready ? 'A decision can only be made once.' : 'Answer both questions and write a note to enable the buttons.'}</p>
            </form>
          )}
          <div className="card" style={{ fontSize: 14, lineHeight: 1.5 }}>
            <strong>Context</strong><br />2 other declarations involving this agency in the last 12 months, both accepted (RM 180.00 in total).
            Related risk: <Link to="/risks/$riskId" params={{ riskId: 'R-02' }}>R-02 Facilitation payments for permits</Link>.
          </div>
        </aside>
      </div>
      <section className="card">
        <h2 className="h2" style={{ marginBottom: 12 }}>History</h2>
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 10, fontSize: 14 }}>
          <li><span className="m">{d.date}, 15:47</span> · Submitted by {d.declarant}</li>
          <li><span className="m">{d.date}, 15:47</span> · Public official involved, sent to compliance for review</li>
          {decided ? <li><span className="m">Just now</span> · {decided} by Priya Nair</li> : null}
        </ul>
      </section>
    </AppShell>
  )
}
