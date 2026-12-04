import { Link, createFileRoute } from '@tanstack/react-router'
import { useState, type FormEvent } from 'react'
import { AppShell, PageHead } from '../../components/ui'
import { CASE_ROLES, EXTRA_ROLES, roleLabel } from '../../lib/roles'
import { getUserFormOptionsFn, inviteUserFn } from '../../server/users.functions'

// Admin only: the options loader is refused (404) for anyone else.
export const Route = createFileRoute('/users/invite')({
  loader: () => getUserFormOptionsFn(),
  component: InviteUser,
})

type Issue = { path: string; message: string }

function InviteUser() {
  const options = Route.useLoaderData()
  const [roles, setRoles] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ text: string; issues: Issue[] } | null>(null)
  const [sent, setSent] = useState<{ email: string; userId: string; emailed: boolean } | null>(null)
  const [formKey, setFormKey] = useState(0)
  const toggle = (r: string) => setRoles(roles.includes(r) ? roles.filter((x) => x !== r) : [...roles, r])

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const email = String(form.get('email') ?? '')
    const managerId = String(form.get('managerId') ?? '')
    setBusy(true)
    setError(null)
    const result = await inviteUserFn({
      data: { name: String(form.get('name') ?? ''), email, departmentId: String(form.get('departmentId') ?? ''), managerId: managerId || null, roles },
    })
    setBusy(false)
    if (!result.ok) {
      setError({ text: result.error, issues: 'issues' in result && result.issues ? result.issues : [] })
      return
    }
    setSent({ email: email.trim().toLowerCase(), userId: result.userId, emailed: result.emailed })
    setRoles([])
    setFormKey((k) => k + 1)
  }

  return (
    <AppShell role="admin" active="users">
      <PageHead back={<Link className="back" to="/users">← Users</Link>} title="Invite user" sub="They get an email with a link to set a password. The link works once and expires after 5 days." />
      {sent ? (
        <div className={`callout ${sent.emailed ? 'blue' : 'amber'}`} role="status">
          {sent.emailed ? `Invite sent to ${sent.email}. ` : `${sent.email} was added, but the email could not be sent. Open their page to resend it. `}
          <Link to="/users/$userId" params={{ userId: sent.userId }}>Open their page</Link>
        </div>
      ) : null}
      {error ? (
        <div className="callout red" role="alert">
          {error.text}
          {error.issues.length ? <ul style={{ margin: '6px 0 0' }}>{error.issues.map((i) => <li key={i.path + i.message}>{fieldName(i.path)}: {i.message}</li>)}</ul> : null}
        </div>
      ) : null}
      <form key={formKey} className="card stack" style={{ padding: 28, maxWidth: 720 }} onSubmit={onSubmit}>
        <div className="grid2">
          <label className="f">Full name<input className="i" name="name" required maxLength={200} /></label>
          <label className="f">Work email<input className="i" name="email" type="email" required maxLength={254} placeholder="name@company.com.my" /></label>
        </div>
        <div className="grid2">
          <label className="f">Department
            <select className="i" name="departmentId" required defaultValue="">
              <option value="" disabled>Choose…</option>
              {options.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </label>
          <label className="f">Line manager <span className="hint">Their declarations go to this person.</span>
            <select className="i" name="managerId" defaultValue="">
              <option value="">None (declarations go to compliance)</option>
              {options.managers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </label>
        </div>
        <fieldset style={{ border: 0, margin: 0, padding: 0 }}>
          <legend className="f" style={{ marginBottom: 8 }}>Roles <span className="hint">Everyone is Staff. Add others only if needed.</span></legend>
          <div className="stack" style={{ gap: 8 }}>
            <label className="check"><input type="checkbox" checked disabled /> Staff</label>
            {EXTRA_ROLES.map((r) => <label key={r} className="check"><input type="checkbox" checked={roles.includes(r)} onChange={() => toggle(r)} /> {roleLabel(r)}</label>)}
          </div>
        </fieldset>
        {roles.some((r) => CASE_ROLES.includes(r)) ? <div className="callout amber">This role can see whistleblowing cases. Check there is no conflict of interest before you send.</div> : null}
        <div className="toolbar"><button className="btn" type="submit" disabled={busy}>{busy ? 'Sending…' : 'Send invite'}</button><Link className="btn2" to="/users">Cancel</Link></div>
      </form>
    </AppShell>
  )
}

const FIELDS: Record<string, string> = { name: 'Full name', email: 'Work email', departmentId: 'Department', managerId: 'Line manager', roles: 'Roles' }
const fieldName = (path: string) => FIELDS[path.split('.')[0]] ?? path
