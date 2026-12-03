import { Link, createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { AppShell, Badge, PageHead } from '../../components/ui'
import { ratingOf, ratingTone } from '../../data/sample'

export const Route = createFileRoute('/risks/new')({ component: NewRisk })

const SCALE = [1, 2, 3, 4, 5]
const L_LABEL = ['', 'Rare', 'Unlikely', 'Possible', 'Likely', 'Almost certain']
const I_LABEL = ['', 'Minor', 'Moderate', 'Significant', 'Major', 'Severe']

function NewRisk() {
  const [likelihood, setLikelihood] = useState(3)
  const [impact, setImpact] = useState(4)
  const [saved, setSaved] = useState(false)
  const rating = ratingOf(likelihood, impact)
  return (
    <AppShell role="compliance" active="risks">
      <PageHead back={<Link className="back" to="/risks">← Risk register</Link>} title="Add risk" sub="The rating is worked out from likelihood and impact. You can't type it in." />
      {saved ? <div className="callout blue">Saved as R-07. The owner has been told. <Link to="/risks">Back to the register</Link></div> : null}
      <div className="row">
        <form className="card stack" style={{ flex: '999 1 460px', padding: 28 }} onSubmit={(e) => { e.preventDefault(); setSaved(true) }}>
          <label className="f">Risk <span className="hint">What could go wrong, in one line.</span><input className="i" required defaultValue="Inflated invoices from logistics agents" /></label>
          <div className="grid2">
            <label className="f">Area<select className="i" defaultValue="Procurement"><option>Procurement</option><option>Sales</option><option>Licences and permits</option><option>Corporate affairs</option><option>HR</option></select></label>
            <label className="f">Owner<select className="i" defaultValue="Aisyah Rahman"><option>Aisyah Rahman</option><option>Ravi Chandran</option><option>Nurul Huda</option><option>Lim Wei Ming</option></select></label>
          </div>
          <label className="f">How it could happen<textarea className="i" rows={3} defaultValue="An agent adds a margin to freight invoices and passes part of it to a customs officer." /></label>
          <fieldset style={{ border: 0, margin: 0, padding: 0 }}>
            <legend className="f" style={{ marginBottom: 8 }}>Likelihood</legend>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {SCALE.map((n) => <label key={n} className="choice"><input type="radio" name="l" checked={likelihood === n} onChange={() => setLikelihood(n)} /> {n} · {L_LABEL[n]}</label>)}
            </div>
          </fieldset>
          <fieldset style={{ border: 0, margin: 0, padding: 0 }}>
            <legend className="f" style={{ marginBottom: 8 }}>Impact</legend>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {SCALE.map((n) => <label key={n} className="choice"><input type="radio" name="i" checked={impact === n} onChange={() => setImpact(n)} /> {n} · {I_LABEL[n]}</label>)}
            </div>
          </fieldset>
          <div className="grid2">
            <label className="f">Next review<input className="i" type="date" defaultValue="2027-06-01" /></label>
            <label className="f">Linked controls<input className="i" placeholder="e.g. Three quotes for freight above RM 10,000" /></label>
          </div>
          <div className="toolbar"><button className="btn" type="submit">Save risk</button><Link className="btn2" to="/risks">Cancel</Link></div>
        </form>
        <aside className="side-col">
          <section className="card stack" aria-live="polite">
            <span className="stat-label">Rating</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span className="stat">{likelihood * impact}</span>
              <Badge tone={ratingTone[rating]}>{rating}</Badge>
            </div>
            <p className="m small" style={{ margin: 0 }}>{likelihood} likelihood × {impact} impact. High is 12 or more, Medium 6 to 11, Low 5 or less.</p>
          </section>
        </aside>
      </div>
    </AppShell>
  )
}
