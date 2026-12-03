import { Link, createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { Brand } from '../components/ui'

export const Route = createFileRoute('/reset-password')({ component: ResetPassword })

function ResetPassword() {
  const [sent, setSent] = useState(false)
  return (
    <>
      <Brand />
      <div className="center" style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'center' }}>
        <form className="card stack" style={{ flex: '1 1 340px', maxWidth: 420, padding: 32, gap: 18 }} onSubmit={(e) => { e.preventDefault(); setSent(true) }}>
          <div className="small" style={{ fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase', color: '#8a5a00' }}>Step 1</div>
          <div>
            <h1 className="title" style={{ fontSize: 22 }}>Forgot your password?</h1>
            <p className="sub">Enter your work email and we'll send a reset link. It expires in 30 minutes.</p>
          </div>
          <label className="f">Work email<input className="i" type="email" autoComplete="email" placeholder="name@company.com.my" /></label>
          <button className="btn" type="submit">Send reset link</button>
          {sent ? (
            <div className="callout blue" role="status">If an account exists for that email, a reset link is on its way. Check your inbox and spam folder.</div>
          ) : null}
          <Link to="/sign-in" style={{ fontSize: 14 }}>Back to sign in</Link>
        </form>
        <form className="card stack" style={{ flex: '1 1 340px', maxWidth: 420, padding: 32, gap: 18 }} onSubmit={(e) => e.preventDefault()}>
          <div className="small" style={{ fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase', color: '#8a5a00' }}>Step 2 · from the email link</div>
          <div>
            <h2 className="title" style={{ fontSize: 22 }}>Set a new password</h2>
            <p className="sub">At least 12 characters. A short phrase is easier to remember.</p>
          </div>
          <label className="f">New password<input className="i" type="password" autoComplete="new-password" /></label>
          <label className="f">Confirm new password<input className="i" type="password" autoComplete="new-password" /></label>
          <Link className="btn" to="/sign-in">Save and sign in</Link>
          <p className="hint" style={{ margin: 0 }}>You'll be signed out of other devices.</p>
        </form>
      </div>
    </>
  )
}
