import { Link, createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { AppShell, PageHead } from '../../components/ui'

export const Route = createFileRoute('/third-parties/new')({ component: NewThirdParty })

function NewThirdParty() {
  const [type, setType] = useState('Agent')
  const [official, setOfficial] = useState(true)
  const [saved, setSaved] = useState(false)
  const high = type === 'Agent' || official
  return (
    <AppShell role="compliance" active="thirdparties">
      <PageHead back={<Link className="back" to="/third-parties">← Third parties</Link>} title="Add third party" sub="Due diligence starts as soon as you save. Nobody can pay them until it is approved." />
      {saved ? <div className="callout blue">Saved as tp-06, status Pending. <Link to="/third-parties/$partyId/due-diligence" params={{ partyId: 'tp-04' }}>Start due diligence</Link></div> : null}
      <div className="row">
        <form className="card stack" style={{ flex: '999 1 460px', padding: 28 }} onSubmit={(e) => { e.preventDefault(); setSaved(true) }}>
          <label className="f">Legal name<input className="i" required defaultValue="Sabah Customs Brokers Sdn Bhd" /></label>
          <div className="grid2">
            <label className="f">Registration no.<input className="i" defaultValue="202201034567" /></label>
            <label className="f">Country<select className="i" defaultValue="Malaysia"><option>Malaysia</option><option>Singapore</option><option>Indonesia</option><option>Other</option></select></label>
          </div>
          <fieldset style={{ border: 0, margin: 0, padding: 0 }}>
            <legend className="f" style={{ marginBottom: 8 }}>Type</legend>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {['Supplier', 'Agent', 'Joint venture partner', 'Consultant'].map((t) => <label key={t} className="choice"><input type="radio" name="type" checked={type === t} onChange={() => setType(t)} /> {t}</label>)}
            </div>
          </fieldset>
          <label className="check"><input type="checkbox" checked={official} onChange={(e) => setOfficial(e.target.checked)} /> They will deal with public officials on our behalf</label>
          <label className="f">What they will do for us<textarea className="i" rows={3} defaultValue="Customs clearance for inbound freight at Sepanggar port." /></label>
          <label className="f">Requested by<select className="i" defaultValue="Ravi Chandran"><option>Ravi Chandran</option><option>Aisyah Rahman</option><option>Nurul Huda</option></select></label>
          <div className="toolbar"><button className="btn" type="submit">Save and start due diligence</button><Link className="btn2" to="/third-parties">Cancel</Link></div>
        </form>
        <aside className="side-col">
          <section className={`callout ${high ? 'amber' : 'blue'}`} style={{ display: 'block' }}>
            <strong>{high ? 'Enhanced due diligence' : 'Standard due diligence'}</strong>
            <p className="small" style={{ margin: '6px 0 0' }}>
              {high ? 'Agents and anyone dealing with officials get the full questionnaire, ownership check and a second approver.' : 'Questionnaire and sanctions check. One approver.'}
            </p>
          </section>
        </aside>
      </div>
    </AppShell>
  )
}
