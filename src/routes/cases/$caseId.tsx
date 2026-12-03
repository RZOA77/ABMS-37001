import { Link, createFileRoute, notFound } from '@tanstack/react-router'
import { useState } from 'react'
import { AppShell, Badge, LockIcon, PageHead } from '../../components/ui'
import { caseTone, cases } from '../../data/sample'

export const Route = createFileRoute('/cases/$caseId')({
  loader: ({ params }) => {
    const c = cases.find((x) => x.id === params.caseId)
    if (!c) throw notFound()
    return c
  },
  component: CaseDetail,
})

type Note = { visible: boolean; date: string; text: string }

function CaseDetail() {
  const c = Route.useLoaderData()
  const [notes, setNotes] = useState<Note[]>([
    { visible: false, date: '6 Dec 2026', text: 'Requested purchase orders for Example Logistics, Oct–Nov 2026, from Finance.' },
    { visible: true, date: '8 Dec 2026', text: 'Thank you for raising this. Can you tell us roughly how much was offered, and whether it was in cash or another form?' },
  ])
  const [draft, setDraft] = useState('')
  const [visible, setVisible] = useState(false)
  const [sent, setSent] = useState(false)
  const save = () => {
    if (!draft.trim()) return
    setNotes([...notes, { visible, date: 'Just now', text: draft.trim() }])
    setDraft('')
    setVisible(false)
  }
  return (
    <AppShell role="investigator" active="cases">
      <PageHead
        back={<Link className="back" to="/cases">← Cases</Link>}
        title={<span style={{ display: 'inline-flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}><span className="mono">{c.id}</span><Badge tone={caseTone[c.status]}>{c.status}</Badge></span>}
        sub={c.investigator ? `Assigned to ${c.investigator}` : 'Not yet assigned'}
      />
      <div className="row">
        <div className="main-col">
          <section className="card" style={{ padding: '24px 28px' }}>
            <h2 className="h2" style={{ marginBottom: 14 }}>The report</h2>
            <dl className="dl" style={{ gridTemplateColumns: '150px minmax(0,1fr)' }}>
              <dt>Category</dt><dd>{c.category}</dd>
              <dt>Received</dt><dd>{c.received}</dd>
              <dt>When</dt><dd>Mid-November 2026</dd>
              <dt>Where</dt><dd>Procurement, Shah Alam</dd>
              <dt>What happened</dt><dd>[The reporter's own words appear here exactly as submitted. They are never edited, summarised or rewritten.]</dd>
              <dt>Evidence</dt><dd><a href="#">photo-1.jpg</a> <span className="m">· opens with a link that expires in 5 minutes</span></dd>
            </dl>
          </section>
          <section className="card stack" style={{ gap: 12 }}>
            <h2 className="h2">Notes and messages</h2>
            {notes.map((n, i) => (
              <div key={i} className="msg" style={{ background: n.visible ? '#eef8f1' : '#f1f4f7' }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 4, flexWrap: 'wrap' }}>
                  <strong>You</strong>
                  <Badge tone={n.visible ? 'ok' : 'gray'}>{n.visible ? 'Visible to reporter' : 'Internal note'}</Badge>
                  <span className="m small">{n.date}</span>
                </div>
                {n.text}
              </div>
            ))}
            <label className="f">Add a note<textarea className="i" rows={3} value={draft} onChange={(e) => setDraft(e.target.value)} /></label>
            <div className="toolbar" style={{ justifyContent: 'space-between' }}>
              <label className="check" style={{ alignItems: 'center' }}><input type="checkbox" checked={visible} onChange={(e) => setVisible(e.target.checked)} /> Visible to reporter</label>
              <button className="btn" type="button" onClick={save} disabled={!draft.trim()}>Save note</button>
            </div>
          </section>
        </div>
        <aside className="side-col">
          <section className="card stack decide" style={{ gap: 8 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}><LockIcon /><h2 className="h2" style={{ fontSize: 15 }}>Reporter identity</h2></div>
            <div style={{ fontSize: 14, fontWeight: 600 }}>{c.reporter === 'Anonymous' ? 'Anonymous' : '[Name and contact, shown only to you]'}</div>
            <div className="m small" style={{ lineHeight: 1.45 }}>
              {c.reporter === 'Anonymous' ? 'The reporter chose not to share their name. If they had, it would appear only here, only for you.' : 'Only the assigned investigator sees this.'} Every view is logged.
            </div>
          </section>
          <section className="card stack">
            <h2 className="h2" style={{ fontSize: 15 }}>Status</h2>
            <select className="i" aria-label="Case status" defaultValue="Under investigation"><option>Under investigation</option><option>Waiting for reporter</option></select>
          </section>
          <section className="card stack">
            <h2 className="h2" style={{ fontSize: 15 }}>Proposed outcome</h2>
            <select className="i" aria-label="Outcome" defaultValue=""><option value="" disabled>Choose outcome…</option><option>Substantiated</option><option>Partly substantiated</option><option>Not substantiated</option></select>
            <textarea className="i" rows={3} aria-label="Outcome summary" placeholder="Summary and actions taken" />
            <button className="btn" type="button" onClick={() => setSent(true)} disabled={sent}>{sent ? 'Sent to Priya Nair' : 'Send to Priya Nair for approval'}</button>
            <div className="m small">You can't approve your own outcome.</div>
          </section>
        </aside>
      </div>
    </AppShell>
  )
}
