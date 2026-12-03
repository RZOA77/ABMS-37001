import { Link, createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { Brand } from '../components/ui'

export const Route = createFileRoute('/invite')({ component: AcceptInvite })

function AcceptInvite() {
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const long = pw.length >= 12
  const match = pw === pw2 && pw2.length > 0
  return (
    <>
      <Brand />
      <div className="center">
        <form className="card narrow stack" style={{ padding: 32, gap: 18 }} onSubmit={(e) => e.preventDefault()}>
          <div>
            <h1 className="title">Set up your account</h1>
            <p className="sub">Siti Aminah invited you to ABMS at [Organisation name].</p>
          </div>
          <label className="f">Work email<input className="i" type="email" value="nurul.huda@company.com.my" readOnly /></label>
          <label className="f">Password <span className="hint">At least 12 characters.</span><input className="i" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></label>
          <label className="f">Type it again<input className="i" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} /></label>
          <p className="hint" style={{ margin: 0 }} aria-live="polite">{!pw ? '' : !long ? 'Too short.' : pw2 && !match ? "The passwords don't match." : match ? 'Looks good.' : ''}</p>
          {long && match ? <Link className="btn" to="/home/staff">Create account</Link> : <button className="btn" type="button" disabled>Create account</button>}
          <p className="hint" style={{ margin: 0 }}>This link works once and expires on 30 Nov 2026. If it has expired, ask your administrator to send a new one.</p>
        </form>
      </div>
    </>
  )
}
