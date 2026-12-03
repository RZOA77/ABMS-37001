import { Link, createFileRoute } from '@tanstack/react-router'
import { AppShell, PageHead } from '../components/ui'

export const Route = createFileRoute('/states')({ component: States })

function States() {
  return (
    <AppShell role="staff" active="home">
      <PageHead title="Error and empty states" sub="What people see when something is missing, slow or not allowed. Wording only; no codes or stack traces." />
      <div className="grid2">
        <section className="card stack"><span className="stat-label">Not found, or not yours</span><h2 className="h2">We can't find that page</h2><p className="m small" style={{ margin: 0 }}>It may have moved, or the link may be wrong. Records you aren't allowed to see show this same message.</p><Link className="btn2" to="/home/staff">Go to home</Link></section>
        <section className="card stack"><span className="stat-label">Signed out</span><h2 className="h2">You were signed out</h2><p className="m small" style={{ margin: 0 }}>For your security we sign you out after 30 minutes of inactivity. Anything you hadn't saved is lost.</p><Link className="btn2" to="/sign-in">Sign in again</Link></section>
        <section className="card stack"><span className="stat-label">Something broke</span><h2 className="h2">Something went wrong on our side</h2><p className="m small" style={{ margin: 0 }}>Nothing you did. Try again in a minute. If it keeps happening, tell compliance and quote ref E-4F2A.</p><button className="btn2" type="button">Try again</button></section>
        <section className="card stack"><span className="stat-label">Too many tries</span><h2 className="h2">Please wait a few minutes</h2><p className="m small" style={{ margin: 0 }}>There were too many attempts from this device. You can try again after 15 minutes.</p></section>
        <section className="card stack"><span className="stat-label">Empty list</span><h2 className="h2">No declarations yet</h2><p className="m small" style={{ margin: 0 }}>When you give or receive a gift, hospitality or donation, declare it here.</p><Link className="btn" to="/declarations/new">Declare</Link></section>
        <section className="card stack"><span className="stat-label">Invite link</span><h2 className="h2">This link has expired</h2><p className="m small" style={{ margin: 0 }}>Invite links work once and last 5 days. Ask your administrator to send a new one.</p></section>
      </div>
    </AppShell>
  )
}
