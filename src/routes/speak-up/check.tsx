import { Link, createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { SpeakUpHeader } from '../../components/ui'

export const Route = createFileRoute('/speak-up/check')({ component: CheckReport })

function CheckReport() {
  const [open, setOpen] = useState(false)
  return (
    <div className="su">
      <div className="su-wrap" style={{ maxWidth: 940 }}>
        <SpeakUpHeader right={<Link to="/speak-up" style={{ fontSize: 14, fontWeight: 600 }}>Raise a new concern</Link>} />
        <div className="row">
          <form className="card stack" style={{ flex: '1 1 280px', gap: 16 }} onSubmit={(e) => { e.preventDefault(); setOpen(true) }}>
            <h1 className="title" style={{ fontSize: 24 }}>Check my report</h1>
            <label className="f">Reference code<input className="i" defaultValue="SU-7K4Q-29XM" style={{ fontFamily: 'ui-monospace, monospace' }} /></label>
            <label className="f">Passphrase<input className="i" type="password" defaultValue="harbour-lantern-seven-orchid" /></label>
            <button className="btn" type="submit">View report</button>
            <p className="hint" style={{ margin: 0, lineHeight: 1.45 }}>After 5 wrong tries this code is locked for 15 minutes. Lost your passphrase? Raise a new concern and mention your reference code.</p>
          </form>
          {open ? (
            <section className="card stack" style={{ flex: '999 1 420px', gap: 20 }} aria-live="polite">
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'baseline' }}>
                <h2 className="mono" style={{ fontSize: 20 }}>SU-7K4Q-29XM</h2>
                <span className="b b-info">Under investigation</span>
              </div>
              <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 12, fontSize: 14 }}>
                <li style={{ display: 'flex', gap: 12 }}><span className="dot" style={{ background: '#1f4f46' }} /><span><strong>Received</strong> <span className="hint">· 3 Dec 2026</span></span></li>
                <li style={{ display: 'flex', gap: 12 }}><span className="dot" style={{ background: '#1f4f46' }} /><span><strong>Investigator assigned</strong> <span className="hint">· 5 Dec 2026</span></span></li>
                <li style={{ display: 'flex', gap: 12 }}><span className="dot" style={{ background: '#fff', border: '3px solid #1f4f46' }} /><span><strong>Under investigation</strong> <span className="hint">· now</span></span></li>
                <li style={{ display: 'flex', gap: 12 }}><span className="dot" style={{ background: '#e4e0d8' }} /><span className="m">Closed</span></li>
              </ol>
              <div className="stack" style={{ borderTop: '1px solid #ece8e0', paddingTop: 18, gap: 12 }}>
                <h3 style={{ fontSize: 16 }}>Messages</h3>
                <div className="msg" style={{ background: '#f3f1ec' }}><div className="hint" style={{ marginBottom: 4 }}>Investigator · 8 Dec 2026</div>Thank you for raising this. Can you tell us roughly how much was offered, and whether it was in cash or another form?</div>
                <label className="f">Your reply <span className="hint">Don't include your name if you want to stay anonymous.</span><textarea className="i" rows={4} /></label>
                <div><button className="btn" type="button">Send reply</button></div>
              </div>
            </section>
          ) : (
            <section className="card" style={{ flex: '999 1 420px' }}>
              <p className="m" style={{ margin: 0, fontSize: 14 }}>Enter your reference code and passphrase to see the status and any messages from the investigator.</p>
            </section>
          )}
        </div>
      </div>
    </div>
  )
}
