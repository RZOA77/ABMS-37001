import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { SpeakUpHeader } from '../../components/ui'

export const Route = createFileRoute('/speak-up/')({ component: SpeakUp })

function SpeakUp() {
  const navigate = useNavigate()
  return (
    <div className="su">
      <div className="su-wrap">
        <SpeakUpHeader right={<Link to="/speak-up/check" style={{ fontSize: 14, fontWeight: 600 }}>Already reported? Check status</Link>} />
        <div>
          <h1 className="title" style={{ fontSize: 30 }}>Raise a concern</h1>
          <p className="sub" style={{ fontSize: 15 }}>
            Tell us about bribery, corruption or anything that doesn't feel right. A trained investigator will read it.
            Retaliation against anyone who speaks up in good faith is not tolerated.
          </p>
        </div>
        <div className="callout green">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#1f4f46" strokeWidth="2" aria-hidden="true" style={{ flex: 'none' }}>
            <path d="M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7z" />
          </svg>
          <div><strong>What stays private:</strong> we don't record your IP address, device or location. If you want to stay anonymous, don't put your name in the description or attachments.</div>
        </div>
        <form className="card stack" style={{ gap: 18 }} onSubmit={(e) => { e.preventDefault(); navigate({ to: '/speak-up/submitted' }) }}>
          <label className="f">What is it about?
            <select className="i" defaultValue="">
              <option value="" disabled>Choose one</option>
              <option>Bribe offered, asked for or paid</option>
              <option>Gift, hospitality or donation</option>
              <option>Conflict of interest</option>
              <option>Supplier, agent or other third party</option>
              <option>Something else</option>
            </select>
          </label>
          <div className="grid2">
            <label className="f">When did it happen? <span className="hint">Roughly is fine</span><input className="i" placeholder="e.g. mid-November 2026" /></label>
            <label className="f">Where? <span className="hint">Department, site or project</span><input className="i" placeholder="e.g. Procurement, Shah Alam" /></label>
          </div>
          <label className="f">What happened? <span className="hint">Who, what, when, how you know. The more detail, the more we can do.</span><textarea className="i" rows={6} /></label>
          <label className="f">Evidence <span className="hint">Optional. Photos and documents can contain your name or location. Check before uploading.</span><input className="i" type="file" /></label>
          <fieldset style={{ border: 0, padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <legend className="f" style={{ marginBottom: 8 }}>How should we handle your identity?</legend>
            <label className="opt"><input type="radio" name="identity" defaultChecked style={{ marginTop: 3 }} /><span><strong>Stay anonymous</strong><br /><span className="hint">You'll get a reference code and passphrase to follow up.</span></span></label>
            <label className="opt"><input type="radio" name="identity" style={{ marginTop: 3 }} /><span><strong>Share my name with the investigator only</strong><br /><span className="hint">Only the assigned investigator can see it. Not your manager, not HR.</span></span></label>
          </fieldset>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, flexWrap: 'wrap', borderTop: '1px solid #ece8e0', paddingTop: 18 }}>
            <span className="hint">If someone is in immediate danger, call 999.</span>
            <button className="btn" type="submit">Submit concern</button>
          </div>
        </form>
      </div>
    </div>
  )
}
