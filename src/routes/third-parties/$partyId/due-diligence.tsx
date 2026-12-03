import { Link, createFileRoute, notFound, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { AppShell, PageHead } from '../../../components/ui'
import { thirdParties } from '../../../data/sample'

export const Route = createFileRoute('/third-parties/$partyId/due-diligence')({
  loader: ({ params }) => {
    const t = thirdParties.find((x) => x.id === params.partyId)
    if (!t) throw notFound()
    return t
  },
  component: DueDiligence,
})

type Result = 'Not done' | 'Done · clear' | 'Done · issue found'
const CHECKS: Array<{ label: string; result: Result; note: string }> = [
  { label: 'Company registration confirmed (SSM)', result: 'Done · clear', note: 'SSM profile attached' },
  { label: 'Owners and directors identified', result: 'Done · clear', note: 'Sole owner; ID verified' },
  { label: 'Sanctions and watch-list screening', result: 'Done · clear', note: 'No matches, 1 Dec 2026' },
  { label: 'Adverse media search', result: 'Done · issue found', note: '2022 news report of council permit probe' },
  { label: 'Links to public officials or politically exposed persons', result: 'Not done', note: '' },
  { label: 'References from other clients', result: 'Not done', note: '' },
  { label: 'Fee is reasonable for the work', result: 'Not done', note: '' },
]

function DueDiligence() {
  const t = Route.useLoaderData()
  const navigate = useNavigate()
  const [results, setResults] = useState<Result[]>(CHECKS.map((c) => c.result))
  const done = results.filter((r) => r !== 'Not done').length
  const complete = done === CHECKS.length
  return (
    <AppShell role="compliance" active="thirdparties">
      <PageHead
        back={<Link className="back" to="/third-parties/$partyId" params={{ partyId: t.id }}>← {t.name}</Link>}
        title="Due-diligence check"
        sub={`${t.name} · ${t.type.toLowerCase()} · started 1 Dec 2026 by Priya Nair · ${done} of ${CHECKS.length} done`}
      />
      <section className="card flush" style={{ padding: '4px 12px 8px' }}>
        <div className="scroll">
          <table className="t">
            <thead><tr><th>Check</th><th style={{ width: 210 }}>Result</th><th>Note or evidence</th></tr></thead>
            <tbody>
              {CHECKS.map((c, i) => (
                <tr key={c.label}>
                  <td style={{ verticalAlign: 'middle' }}>{c.label}</td>
                  <td>
                    <select className="i" aria-label={`Result: ${c.label}`} value={results[i]} onChange={(e) => setResults(results.map((r, j) => (j === i ? (e.target.value as Result) : r)))}
                      style={results[i] === 'Done · issue found' ? { borderColor: '#c2410c', color: '#8a3b0b' } : undefined}>
                      <option>Not done</option><option>Done · clear</option><option>Done · issue found</option>
                    </select>
                  </td>
                  <td><input className="i" aria-label={`Note: ${c.label}`} defaultValue={c.note} placeholder="Add a note" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <form className="card stack" style={{ padding: 28, gap: 16 }} onSubmit={(e) => { e.preventDefault(); if (complete) navigate({ to: '/third-parties/$partyId', params: { partyId: t.id } }) }}>
        <label className="f">Findings<textarea className="i" rows={3} defaultValue="Adverse media from 2022 needs follow-up before approval: ask the agent for an explanation and check the outcome of the probe." /></label>
        <div className="grid2">
          <label className="f">Risk rating<select className="i" defaultValue="High"><option>High</option><option>Medium</option><option>Low</option></select></label>
          <label className="f">Send for approval to <span className="hint">Can't be you</span><select className="i"><option>Lim Wei Ming · Top management</option></select></label>
        </div>
        <div className="toolbar" style={{ justifyContent: 'flex-end', borderTop: '1px solid #eef1f4', paddingTop: 16 }}>
          <Link className="btn2" to="/third-parties/$partyId" params={{ partyId: t.id }}>Save draft</Link>
          <button className="btn" type="submit" disabled={!complete} style={{ opacity: complete ? 1 : 0.55 }}>Submit for approval</button>
        </div>
        <p className="m small" style={{ margin: 0, textAlign: 'right' }}>{complete ? 'Ready to submit.' : `All ${CHECKS.length} checks must be done before you can submit.`}</p>
      </form>
    </AppShell>
  )
}
