import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { AppShell, Badge, PageHead } from '../components/ui'

export const Route = createFileRoute('/profile')({ component: Profile })

function Profile() {
  const [saved, setSaved] = useState(false)
  return (
    <AppShell role="staff" active="profile">
      <PageHead title="My profile" sub="Your name, department and manager come from HR. Ask your administrator if something is wrong." />
      <div className="row">
        <section className="card" style={{ flex: '999 1 460px', padding: 28 }}>
          <dl className="dl">
            <dt>Name</dt><dd>Aisyah Rahman</dd>
            <dt>Work email</dt><dd>aisyah.rahman@company.com.my</dd>
            <dt>Department</dt><dd>Procurement</dd>
            <dt>Line manager</dt><dd>Daniel Tan</dd>
            <dt>Roles</dt><dd><Badge tone="gray">Staff</Badge></dd>
          </dl>
        </section>
        <aside className="side-col">
          <form className="card stack" onSubmit={(e) => { e.preventDefault(); setSaved(true) }}>
            <h2 className="h2">Email me when</h2>
            <label className="check"><input type="checkbox" defaultChecked /> A declaration is decided</label>
            <label className="check"><input type="checkbox" defaultChecked /> A policy needs my acknowledgement</label>
            <label className="check"><input type="checkbox" checked disabled /> Security alerts (always on)</label>
            <button className="btn2" type="submit">{saved ? 'Saved' : 'Save'}</button>
          </form>
          <section className="card stack">
            <h2 className="h2">Security</h2>
            <p className="m small" style={{ margin: 0 }}>Last sign-in 3 Dec 2026, 08:52 from Kota Kinabalu. You are signed out after 30 minutes of inactivity.</p>
            <button className="btn2" type="button">Change password</button>
            <button className="btn2" type="button">Sign out everywhere</button>
          </section>
        </aside>
      </div>
    </AppShell>
  )
}
