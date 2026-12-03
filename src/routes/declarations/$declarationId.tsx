import { Link, createFileRoute, notFound } from '@tanstack/react-router'
import { useState } from 'react'
import { AppShell, Badge, PageHead } from '../../components/ui'
import { HOSPITALITY_LIMIT_SEN, declarations, declTone, rm } from '../../data/sample'

export const Route = createFileRoute('/declarations/$declarationId')({
  loader: ({ params }) => {
    const d = declarations.find((x) => x.id === params.declarationId)
    if (!d) throw notFound()
    return d
  },
  component: DeclarationDetail,
})

function DeclarationDetail() {
  const d = Route.useLoaderData()
  const [note, setNote] = useState('')
  const [decided, setDecided] = useState<'' | 'Approved' | 'Rejected'>('')
  const status = decided || d.status
  // The line manager (Daniel Tan) decides; the declarant can never approve their own.
  const canDecide = status === 'Pending' && d.declarant !== 'Daniel Tan'
  const decide = (outcome: 'Approved' | 'Rejected') => {
    if (!note.trim()) return
    setDecided(outcome)
  }
  return (
    <AppShell role="manager" active="register">
      <PageHead
        back={<Link className="back" to="/home">← Home</Link>}
        title={<span style={{ display: 'inline-flex', gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>{d.title} <Badge tone={declTone[status]}>{status === 'Pending' ? 'Pending your approval' : status}</Badge></span>}
      />
      <div className="row">
        <section className="card" style={{ flex: '999 1 460px', padding: 28 }}>
          <dl className="dl">
            <dt>Declared by</dt><dd>{d.declarant} · {d.dept}</dd>
            <dt>Type</dt><dd>{d.kind}</dd>
            <dt>Counterparty</dt><dd><Link to="/third-parties/$partyId" params={{ partyId: 'tp-01' }}>{d.counterparty}</Link></dd>
            <dt>Public official involved</dt><dd>{d.official ? <Badge tone="flag">Yes</Badge> : 'No'}</dd>
            <dt>Date</dt><dd>{d.date}</dd>
            <dt>Value</dt><dd><strong>{rm(d.valueSen)}</strong> <span className="m">· limit at the time {rm(HOSPITALITY_LIMIT_SEN)}</span></dd>
            <dt>Description</dt><dd>[Description as entered by the declarant.]</dd>
            <dt>Business reason</dt><dd>[Business reason as entered by the declarant.]</dd>
            <dt>Policy version</dt><dd>Gifts, Hospitality and Donations Procedure v2.1</dd>
          </dl>
        </section>
        <aside className="side-col">
          {canDecide ? (
            <form className="card stack decide" onSubmit={(e) => e.preventDefault()}>
              <h2 className="h2">Your decision</h2>
              <label className="f">Note to {d.declarant.split(' ')[0]} <span className="hint">Required. Saved in the record.</span>
                <textarea className="i" rows={4} value={note} onChange={(e) => setNote(e.target.value)} />
              </label>
              <div style={{ display: 'flex', gap: 10 }}>
                <button className="btng" type="button" style={{ flex: 1 }} disabled={!note.trim()} onClick={() => decide('Approved')}>Approve</button>
                <button className="btnr" type="button" style={{ flex: 1 }} disabled={!note.trim()} onClick={() => decide('Rejected')}>Reject</button>
              </div>
              <p className="m small" style={{ margin: 0 }}>{note.trim() ? 'A decision can only be made once.' : 'Write a note to enable the buttons.'}</p>
            </form>
          ) : (
            <section className="card stack">
              <h2 className="h2">Decision</h2>
              <div style={{ fontSize: 14 }}>{decided ? <>You {decided.toLowerCase()} this just now.<div className="m small" style={{ marginTop: 6 }}>"{note}"</div></> : status === 'Noted' ? 'Below the limit. Recorded without approval.' : <>{status} by {d.decidedBy}{d.note ? <div className="m small" style={{ marginTop: 6 }}>"{d.note}"</div> : null}</>}</div>
            </section>
          )}
          <div className="card" style={{ fontSize: 14, lineHeight: 1.5 }}><strong>Context</strong><br />{d.declarant} declared 2 other items from this counterparty in the last 12 months.</div>
        </aside>
      </div>
      <section className="card">
        <h2 className="h2" style={{ marginBottom: 12 }}>History</h2>
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 10, fontSize: 14 }}>
          <li><span className="m">{d.date}</span> · Submitted by {d.declarant}</li>
          {d.valueSen > HOSPITALITY_LIMIT_SEN ? <li><span className="m">{d.date}</span> · Above limit, sent to Daniel Tan for approval</li> : null}
          {decided ? <li><span className="m">Just now</span> · {decided} by Daniel Tan</li> : null}
        </ul>
      </section>
    </AppShell>
  )
}
