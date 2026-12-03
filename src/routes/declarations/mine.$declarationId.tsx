import { Link, createFileRoute, notFound } from '@tanstack/react-router'
import { useState } from 'react'
import { AppShell, Badge, PageHead } from '../../components/ui'
import { HOSPITALITY_LIMIT_SEN, declarations, declTone, rm } from '../../data/sample'

export const Route = createFileRoute('/declarations/mine/$declarationId')({
  // Only the declarant's own records. Anyone else's id is "not found", never "not allowed".
  loader: ({ params }) => {
    const d = declarations.find((x) => x.id === params.declarationId && x.declarant === 'Aisyah Rahman')
    if (!d) throw notFound()
    return d
  },
  component: MyDeclaration,
})

function MyDeclaration() {
  const d = Route.useLoaderData()
  const [draft, setDraft] = useState('')
  const [notes, setNotes] = useState<string[]>([])
  const decided = d.status === 'Approved' || d.status === 'Rejected'
  return (
    <AppShell role="staff" active="mydecl">
      <PageHead
        back={<Link className="back" to="/declarations">← My declarations</Link>}
        title={<span style={{ display: 'inline-flex', gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>{d.title} <Badge tone={declTone[d.status]}>{d.status}</Badge></span>}
      />
      {d.status === 'Rejected' ? (
        <div className="callout" style={{ background: '#fff5f5', border: '1px solid #f2c4c4' }}>
          <div>
            <strong>{d.decidedBy} rejected this</strong><br />"{d.note}"<br />
            <span className="m">Return the item to {d.counterparty}, then add a note below to say when and how. The decision itself can't be changed.</span>
          </div>
        </div>
      ) : d.status === 'Pending' ? (
        <div className="callout amber">Waiting for Daniel Tan, your manager. You'll see the decision here.</div>
      ) : d.status === 'Noted' ? (
        <div className="callout blue">Below the limit, so it is recorded without approval. Nothing else to do.</div>
      ) : (
        <div className="callout blue">Approved by {d.decidedBy}.</div>
      )}
      <div className="row">
        <section className="card" style={{ flex: '999 1 460px', padding: 28 }}>
          <h2 className="h2" style={{ marginBottom: 14 }}>What you declared</h2>
          <dl className="dl">
            <dt>Type</dt><dd>{d.kind}</dd>
            <dt>Counterparty</dt><dd>{d.counterparty}</dd>
            <dt>Public official involved</dt><dd>{d.official ? 'Yes' : 'No'}</dd>
            <dt>Date</dt><dd>{d.date}</dd>
            <dt>Value</dt><dd><strong>{rm(d.valueSen)}</strong> <span className="m">· limit at the time {rm(HOSPITALITY_LIMIT_SEN)}</span></dd>
            <dt>Description</dt><dd>[Description as you entered it.]</dd>
            <dt>Business reason</dt><dd>[Business reason as you entered it.]</dd>
            <dt>Policy version</dt><dd>Gifts, Hospitality and Donations Procedure v2.1</dd>
          </dl>
        </section>
        <aside className="side-col">
          {decided ? (
            <form className="card stack" onSubmit={(e) => { e.preventDefault(); if (draft.trim()) { setNotes([...notes, draft.trim()]); setDraft('') } }}>
              <h2 className="h2">Add a follow-up note</h2>
              <label className="f">Note <span className="hint">Added to the record with today's date. Earlier entries stay as they are.</span>
                <textarea className="i" rows={4} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="e.g. Returned both tickets by courier on 22 Sep 2026." />
              </label>
              <button className="btn" type="submit" disabled={!draft.trim()}>Add note</button>
            </form>
          ) : null}
        </aside>
      </div>
      <section className="card">
        <h2 className="h2" style={{ marginBottom: 12 }}>History</h2>
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 10, fontSize: 14 }}>
          <li><span className="m">{d.date}</span> · Submitted by you</li>
          {d.valueSen > HOSPITALITY_LIMIT_SEN ? <li><span className="m">{d.date}</span> · Above limit, sent to Daniel Tan for approval</li> : null}
          {decided ? <li><span className="m">Later</span> · {d.status} by {d.decidedBy}</li> : null}
          {notes.map((n, i) => <li key={i}><span className="m">Just now</span> · Your note: "{n}"</li>)}
        </ul>
      </section>
    </AppShell>
  )
}
