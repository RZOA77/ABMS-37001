import { Link, createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { AppShell, PageHead } from '../../components/ui'

export const Route = createFileRoute('/users/invite')({ component: InviteUser })

const ROLES = ['Line manager', 'Compliance officer', 'Investigator', 'Top management', 'Administrator']

function InviteUser() {
  const [sent, setSent] = useState(false)
  const [roles, setRoles] = useState<string[]>([])
  const toggle = (r: string) => setRoles(roles.includes(r) ? roles.filter((x) => x !== r) : [...roles, r])
  return (
    <AppShell role="admin" active="users">
      <PageHead back={<Link className="back" to="/users">← Users</Link>} title="Invite user" sub="They get an email with a link to set a password. The link works once and expires after 5 days." />
      {sent ? <div className="callout blue">Invite sent to nurul.huda@company.com.my. <Link to="/invite">See what they receive</Link></div> : null}
      <form className="card stack" style={{ padding: 28, maxWidth: 720 }} onSubmit={(e) => { e.preventDefault(); setSent(true) }}>
        <div className="grid2">
          <label className="f">Full name<input className="i" required defaultValue="Nurul Huda" /></label>
          <label className="f">Work email<input className="i" type="email" required defaultValue="nurul.huda@company.com.my" /></label>
        </div>
        <div className="grid2">
          <label className="f">Department<select className="i" defaultValue="Business development"><option>Business development</option><option>Procurement</option><option>Finance</option><option>Operations</option></select></label>
          <label className="f">Line manager <span className="hint">Their declarations go to this person.</span><select className="i" defaultValue="Lim Wei Ming"><option>Lim Wei Ming</option><option>Daniel Tan</option><option>Ravi Chandran</option></select></label>
        </div>
        <fieldset style={{ border: 0, margin: 0, padding: 0 }}>
          <legend className="f" style={{ marginBottom: 8 }}>Roles <span className="hint">Everyone is Staff. Add others only if needed.</span></legend>
          <div className="stack" style={{ gap: 8 }}>
            <label className="check"><input type="checkbox" checked disabled /> Staff</label>
            {ROLES.map((r) => <label key={r} className="check"><input type="checkbox" checked={roles.includes(r)} onChange={() => toggle(r)} /> {r}</label>)}
          </div>
        </fieldset>
        {roles.includes('Investigator') || roles.includes('Compliance officer') ? <div className="callout amber">This role can see whistleblowing cases. Check there is no conflict of interest before you send.</div> : null}
        <div className="toolbar"><button className="btn" type="submit">Send invite</button><Link className="btn2" to="/users">Cancel</Link></div>
      </form>
    </AppShell>
  )
}
