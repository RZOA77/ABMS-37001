import { Link, createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { SpeakUpHeader } from '../../components/ui'

export const Route = createFileRoute('/speak-up/submitted')({ component: Submitted })

// Prototype values. The real app generates these on the server, shows them once, and stores only a hash of the passphrase.
const CODE = 'SU-7K4Q-29XM'
const PASSPHRASE = 'harbour-lantern-seven-orchid'

function Submitted() {
  const [copied, setCopied] = useState('')
  const copy = (label: string, text: string) => {
    navigator.clipboard?.writeText(text).then(() => setCopied(label), () => setCopied(''))
  }
  const download = () => {
    const blob = new Blob([`Reference code: ${CODE}\nPassphrase: ${PASSPHRASE}\n`], { type: 'text/plain' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'speak-up-reference.txt'
    a.click()
    URL.revokeObjectURL(url)
  }
  return (
    <div className="su">
      <div className="su-wrap">
        <SpeakUpHeader />
        <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
          <div style={{ width: 44, height: 44, borderRadius: '50%', background: '#1f4f46', display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>
          </div>
          <div>
            <h1 className="title" style={{ fontSize: 28 }}>Thank you. Your concern was received.</h1>
            <p className="sub" style={{ fontSize: 15 }}>Submitted 3 Dec 2026, 17:25</p>
          </div>
        </div>
        <section className="card stack" style={{ gap: 18 }}>
          <div className="callout amber">
            <div><strong>Save these two now.</strong> We can't show them again or send them to you. That's what keeps you anonymous. You need both to check on your report.</div>
          </div>
          <div>
            <div className="m small" style={{ fontWeight: 600, marginBottom: 6 }}>Reference code</div>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}><div className="code">{CODE}</div><button className="btn2" type="button" onClick={() => copy('code', CODE)}>{copied === 'code' ? 'Copied' : 'Copy'}</button></div>
          </div>
          <div>
            <div className="m small" style={{ fontWeight: 600, marginBottom: 6 }}>Passphrase</div>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}><div className="code">{PASSPHRASE}</div><button className="btn2" type="button" onClick={() => copy('pass', PASSPHRASE)}>{copied === 'pass' ? 'Copied' : 'Copy'}</button></div>
          </div>
          <div className="toolbar">
            <button className="btn" type="button" onClick={download}>Download as a text file</button>
            <button className="btn2" type="button" onClick={() => copy('both', `${CODE}\n${PASSPHRASE}`)}>{copied === 'both' ? 'Copied' : 'Copy both'}</button>
          </div>
        </section>
        <section className="card">
          <h2 className="h2" style={{ marginBottom: 12 }}>What happens next</h2>
          <ol style={{ margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 8, fontSize: 14, lineHeight: 1.5 }}>
            <li>The compliance team reviews it and assigns an investigator, usually within [5] working days.</li>
            <li>The investigator may post questions. Check back with your code and passphrase to read and reply.</li>
            <li>You'll see the status change as the case moves on, and a short closing note when it ends.</li>
          </ol>
          <Link to="/speak-up/check" style={{ display: 'inline-block', marginTop: 16, fontWeight: 600, fontSize: 14 }}>Check my report</Link>
        </section>
      </div>
    </div>
  )
}
