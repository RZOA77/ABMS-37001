import { Link, createFileRoute, notFound, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { AppShell, PageHead } from '../../components/ui'
import { users } from '../../data/sample'

export const Route = createFileRoute('/users/$userId')({
  loader: ({ params }) => {
    const u = users.find((x) => x.id === params.userId)
    if (!u) throw notFound()
    return u
  },
  component: UserDetail,
})

const ROLES = [
  { r: 'Staff', d: 'Everyone has this. Declare, acknowledge policies.' },
  { r: 'Line manager', d: 'Approves declarations from their direct reports.' },
  { r: 'Compliance officer', d: 'Runs the registers, assigns cases, exports evidence.' },
  { r: 'Investigator', d: 'Sees only cases assigned to them.' },
  { r: 'Top management', d: 'Dashboard and approvals for high-risk third parties.' },
]

function UserDetail() {
  const u = Route.useLoaderData()
  const navigate = useNavigate()
  const [confirming, setConfirming] = useState(false)
  const first = u.name.split(' ')[0]
  return (
    <AppShell role="admin" active="users">
      <PageHead back={<Link className="back" to="/users">← Users</Link>} title={u.name} />
      <div className="row">
        <form className="card stack" style={{ flex: '999 1 460px', padding: 28, gap: 16 }} onSubmit={(e) => { e.preventDefault(); navigate({ to: '/users' }) }}>
          <div className="grid2">
            <label className="f">Full name<input className="i" defaultValue={u.name} /></label>
            <label className="f">Work email<input className="i" type="email" defaultValue={u.email} /></label>
            <label className="f">Department<input className="i" defaultValue={u.dept} /></label>
            <label className="f">Line manager<input className="i" defaultValue={u.manager} /></label>
          </div>
          <fieldset style={{ border: 0, padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <legend className="f" style={{ marginBottom: 8 }}>Roles</legend>
            {ROLES.map(({ r, d }) => (
              <label key={r} className="opt" style={{ borderColor: '#dde3ea' }}>
                <input type="checkbox" defaultChecked={u.roles.includes(r)} disabled={r === 'Staff'} style={{ marginTop: 3 }} />
                <span><strong>{r}</strong><br /><span className="hint">{d}</span></span>
              </label>
            ))}
            <p className="hint" style={{ margin: 0 }}>Nobody can be both the compliance officer and the investigator on the same case.</p>
          </fieldset>
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}><button className="btn" type="submit">Save changes</button></div>
        </form>
        <aside className="side-col">
          <section className="card stack" style={{ gap: 10, fontSize: 14 }}>
            <h2 className="h2" style={{ fontSize: 15 }}>Account</h2>
            <div><span className="m">Status:</span> {u.active ? 'Active' : 'Deactivated'}</div>
            <div><span className="m">Last sign-in:</span> 3 Dec 2026, 08:41</div>
            <div><span className="m">Two-step sign-in:</span> On</div>
            <button className="btn2" type="button">Send password reset link</button>
          </section>
          {u.active ? (
            <section className="card stack" style={{ gap: 10 }}>
              <h2 className="h2" style={{ fontSize: 15 }}>Deactivate</h2>
              <p className="m small" style={{ margin: 0, lineHeight: 1.45 }}>Stops sign-in straight away. All their declarations, approvals and history stay on record. Pending approvals move to their manager.</p>
              {confirming ? (
                <div className="stack" style={{ gap: 8 }}>
                  <strong style={{ fontSize: 14 }}>Deactivate {first}?</strong>
                  <div className="toolbar">
                    <button className="btnr" type="button" onClick={() => navigate({ to: '/users' })}>Yes, deactivate</button>
                    <button className="btn2" type="button" onClick={() => setConfirming(false)}>Cancel</button>
                  </div>
                </div>
              ) : (
                <button className="btnr" type="button" onClick={() => setConfirming(true)}>Deactivate {first}</button>
              )}
            </section>
          ) : null}
          <p className="m small" style={{ margin: 0, lineHeight: 1.45 }}>As an administrator you manage accounts only. You can't see cases, declarations or reporter identity.</p>
        </aside>
      </div>
    </AppShell>
  )
}
