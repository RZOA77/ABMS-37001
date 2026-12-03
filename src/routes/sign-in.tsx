import { Link, createFileRoute } from '@tanstack/react-router'
import { Brand } from '../components/ui'

export const Route = createFileRoute('/sign-in')({ component: SignIn })

function SignIn() {
  return (
    <>
      <Brand />
      <div className="center">
        <form className="card narrow stack" style={{ padding: 32, gap: 18 }} onSubmit={(e) => e.preventDefault()}>
          <div>
            <h1 className="title">Sign in</h1>
            <p className="sub">Use your work email.</p>
          </div>
          <label className="f">Work email<input className="i" type="email" autoComplete="email" placeholder="name@company.com.my" /></label>
          <label className="f">Password<input className="i" type="password" autoComplete="current-password" /></label>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 14, gap: 12, flexWrap: 'wrap' }}>
            <label className="check" style={{ alignItems: 'center' }}><input type="checkbox" /> Keep me signed in</label>
            <Link to="/reset-password">Forgot password?</Link>
          </div>
          <Link className="btn" to="/home">Sign in</Link>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, color: '#5b6676', fontSize: 13 }}>
            <span style={{ flex: 1, height: 1, background: '#dde3ea' }} />or<span style={{ flex: 1, height: 1, background: '#dde3ea' }} />
          </div>
          <Link className="btn2" to="/home">Sign in with Microsoft</Link>
          <p className="hint" style={{ margin: 0 }}>Prototype: any button signs you in as a line manager.</p>
        </form>
        <div className="card narrow" style={{ display: 'flex', gap: 12, alignItems: 'center', justifyContent: 'space-between', background: '#fff8e8', borderColor: '#f0d9a8' }}>
          <div style={{ fontSize: 14, lineHeight: 1.45 }}>
            <strong>Need to raise a concern?</strong>
            <br />
            <span className="m">No account needed. You can stay anonymous.</span>
          </div>
          <Link className="btn2" to="/speak-up">Speak up</Link>
        </div>
      </div>
    </>
  )
}
