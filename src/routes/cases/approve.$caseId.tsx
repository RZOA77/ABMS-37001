import { Link, createFileRoute, notFound } from '@tanstack/react-router'
import { useState } from 'react'
import { AppShell, Badge, LockIcon, PageHead } from '../../components/ui'
import { caseTone, cases } from '../../data/sample'

export const Route = createFileRoute('/cases/approve/$caseId')({
  // Compliance sees the outcome to approve, never the case file or the reporter.
  loader: ({ params }) => {
    const c = cases.find((x) => x.id === params.caseId && x.status === 'Awaiting outcome approval')
    if (!c) throw notFound()
    return c
  },
  component: ApproveOutcome,
})

function ApproveOutcome() {
  const c = Route.useLoaderData()
  const [note, setNote] = useState('')
  const [done, setDone] = useState<'' | 'approved' | 'returned'>('')
  return (
    <AppShell role="compliance" active="cases">
      <PageHead
        back={<Link className="back" to="/cases">← Cases</Link>}
        title={<span style={{ display: 'inline-flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}><span className="mono">{c.id}</span><Badge tone={done === 'approved' ? 'ok' : caseTone[c.status]}>{done === 'approved' ? 'Closed' : done === 'returned' ? 'Under investigation' : c.status}</Badge></span>}
        sub={`${c.category} · received ${c.received} · investigated by ${c.investigator}`}
      />
      <div className="callout blue" style={{ alignItems: 'center' }}><LockIcon /><span>You see the outcome only. The case file and the reporter's identity stay with the investigator.</span></div>
      <div className="row">
        <section className="card" style={{ flex: '999 1 460px', padding: 28 }}>
          <h2 className="h2" style={{ marginBottom: 14 }}>Proposed outcome</h2>
          <dl className="dl">
            <dt>Finding</dt><dd><strong>Partly substantiated</strong></dd>
            <dt>Summary</dt><dd>A procurement officer sat on the evaluation panel for a supplier owned by a relative and did not declare it. No evidence that the award was changed.</dd>
            <dt>Actions</dt><dd>Written warning. Conflict of interest declaration added to panel sign-up. Refresher training for the procurement team.</dd>
            <dt>Linked risk</dt><dd><Link to="/risks/$riskId" params={{ riskId: 'R-01' }}>R-01 Kickbacks in supplier selection</Link></dd>
            <dt>Sent for approval</dt><dd>1 Dec 2026</dd>
          </dl>
        </section>
        <aside className="side-col">
          {done ? (
            <section className="card stack">
              <h2 className="h2">{done === 'approved' ? 'Outcome approved' : 'Sent back'}</h2>
              <p className="m small" style={{ margin: 0 }}>{done === 'approved' ? 'The case is closed. The reporter sees "Closed" when they check with their reference.' : `${c.investigator} has your note and the case is open again.`}</p>
            </section>
          ) : (
            <form className="card stack decide" onSubmit={(e) => e.preventDefault()}>
              <h2 className="h2">Your decision</h2>
              <label className="f">Note <span className="hint">Required to send back. Saved in the record.</span><textarea className="i" rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></label>
              <div style={{ display: 'flex', gap: 10 }}>
                <button className="btng" type="button" style={{ flex: 1 }} onClick={() => setDone('approved')}>Approve and close</button>
                <button className="btn2" type="button" style={{ flex: 1 }} disabled={!note.trim()} onClick={() => setDone('returned')}>Send back</button>
              </div>
            </form>
          )}
        </aside>
      </div>
    </AppShell>
  )
}
