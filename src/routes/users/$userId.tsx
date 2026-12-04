import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import { useState, type FormEvent } from 'react'
import { AppShell, Badge, PageHead } from '../../components/ui'
import { CASE_ROLES, EXTRA_ROLES, formatDate, formatDateTime, ROLE_LABELS, roleLabel, STATUS } from '../../lib/roles'
import {
  deactivateUserFn,
  getUserDetailFn,
  reactivateUserFn,
  resendInviteFn,
  sendResetLinkFn,
  updateUserFn,
} from '../../server/users.functions'
import { resetTwoFactorFn } from '../../server/two-factor.functions'

export const Route = createFileRoute('/users/$userId')({
  loader: ({ params }) => getUserDetailFn({ data: params.userId }),
  component: UserDetail,
})

type Notice = { tone: 'green' | 'red' | 'blue'; text: string } | null

function UserDetail() {
  const { detail: u, options } = Route.useLoaderData()
  const router = useRouter()
  const [notice, setNotice] = useState<Notice>(null)
  const [busy, setBusy] = useState(false)
  const first = u.name.split(' ')[0]

  // Every action: show the server's answer, then reload the page's data.
  async function run(action: () => Promise<{ ok: boolean; error?: string }>, done: string) {
    setBusy(true)
    setNotice(null)
    const result = await action()
    setBusy(false)
    setNotice(result.ok ? { tone: 'green', text: done } : { tone: 'red', text: result.error ?? 'Something went wrong.' })
    if (result.ok) await router.invalidate()
  }

  return (
    <AppShell role={u.canManage ? 'admin' : 'compliance'} active="users">
      <PageHead
        back={<Link className="back" to="/users">← Users</Link>}
        title={u.name}
        sub={<Badge tone={STATUS[u.status].tone}>{STATUS[u.status].label}</Badge>}
      />
      {notice ? <div className={`callout ${notice.tone}`} role={notice.tone === 'red' ? 'alert' : 'status'}>{notice.text}</div> : null}
      <div className="row">
        {u.canManage && options && u.status !== 'deactivated' ? (
          <EditForm key={JSON.stringify([u.name, u.departmentId, u.managerId, u.roles])} u={u} options={options} busy={busy} run={run} />
        ) : (
          <section className="card" style={{ flex: '999 1 460px', padding: 28 }}>
            <dl className="dl">
              <dt>Name</dt><dd>{u.name}</dd>
              <dt>Work email</dt><dd>{u.email}</dd>
              <dt>Department</dt><dd>{u.department}</dd>
              <dt>Line manager</dt><dd>{u.managerName ?? 'None (declarations go to compliance)'}</dd>
              <dt>Roles</dt><dd>{u.roles.map((r) => <span key={r} style={{ marginRight: 4 }}><Badge tone="gray">{roleLabel(r)}</Badge></span>)}</dd>
            </dl>
            {u.canManage && u.status === 'deactivated' ? <p className="m small">Reactivate this account to change it.</p> : null}
          </section>
        )}
        <aside className="side-col">
          <section className="card stack" style={{ gap: 10, fontSize: 14 }}>
            <h2 className="h2" style={{ fontSize: 15 }}>Account</h2>
            <div><span className="m">Status:</span> {STATUS[u.status].label}</div>
            <div><span className="m">Last sign-in:</span> {formatDateTime(u.lastSignInAt) ?? 'Never'}</div>
            <div><span className="m">Two-step sign-in:</span> {u.twoFactorEnabled ? 'On' : 'Off (set up at next sign-in)'}</div>
            {u.status === 'invited' ? (
              <div><span className="m">Invite:</span> {u.openInviteExpiresAt ? `link expires ${formatDate(u.openInviteExpiresAt)}` : 'link expired or cancelled'}</div>
            ) : null}
            {u.canManage && u.status === 'active' ? (
              <button className="btn2" type="button" disabled={busy} onClick={() => run(() => sendResetLinkFn({ data: { userId: u.id } }), `Password reset link sent to ${u.email}.`)}>Send password reset link</button>
            ) : null}
            {u.canManage && u.twoFactorEnabled && !u.isSelf ? (
              <ResetTwoStep first={first} busy={busy} onConfirm={() => run(() => resetTwoFactorFn({ data: { userId: u.id } }), `Two-step sign-in is reset. ${first} is signed out everywhere and sets it up again at their next sign-in.`)} />
            ) : null}
            {u.canManage && u.status === 'invited' ? (
              <button className="btn2" type="button" disabled={busy} onClick={() => run(() => resendInviteFn({ data: { userId: u.id } }), `A new invite was sent to ${u.email}. The older link no longer works.`)}>Resend invite</button>
            ) : null}
          </section>
          {u.canManage && u.status !== 'deactivated' && !u.isSelf ? (
            <Deactivate first={first} reports={u.directReports} managerName={u.managerName} busy={busy} onConfirm={() => run(() => deactivateUserFn({ data: { userId: u.id } }), `${u.name} is deactivated and signed out everywhere.`)} />
          ) : null}
          {u.canManage && u.status === 'deactivated' ? (
            <section className="card stack" style={{ gap: 10 }}>
              <h2 className="h2" style={{ fontSize: 15 }}>Reactivate</h2>
              <p className="m small" style={{ margin: 0, lineHeight: 1.45 }}>They can sign in again with their password. Old sessions stay ended. Check their line manager and roles afterwards.</p>
              <button className="btn2" type="button" disabled={busy} onClick={() => run(() => reactivateUserFn({ data: { userId: u.id } }), `${u.name} is active again.`)}>Reactivate {first}</button>
            </section>
          ) : null}
          <p className="m small" style={{ margin: 0, lineHeight: 1.45 }}>
            {u.canManage ? "As an administrator you manage accounts only. You can't see cases, declarations or reporter identity." : 'You can read accounts. Only an administrator can change them.'}
          </p>
        </aside>
      </div>
    </AppShell>
  )
}

/** Ticket 05: for a lost phone. Asks once before doing it. */
function ResetTwoStep({ first, busy, onConfirm }: { first: string; busy: boolean; onConfirm: () => void }) {
  const [asking, setAsking] = useState(false)
  if (!asking) {
    return <button className="btn2" type="button" disabled={busy} onClick={() => setAsking(true)}>Reset two-step sign-in</button>
  }
  return (
    <div className="callout amber" style={{ flexDirection: 'column', gap: 10 }}>
      <span>
        For a lost phone. {first} is signed out everywhere, and sets up an authenticator again the next time they sign in
        with their password. Check it is really them asking first.
      </span>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <button className="btnr" type="button" disabled={busy} onClick={() => { setAsking(false); onConfirm() }}>Reset for {first}</button>
        <button className="btn2" type="button" onClick={() => setAsking(false)}>Cancel</button>
      </div>
    </div>
  )
}

type Loaded = Awaited<ReturnType<typeof getUserDetailFn>>
type Run = (action: () => Promise<{ ok: boolean; error?: string }>, done: string) => Promise<void>

function EditForm({ u, options, busy, run }: { u: Loaded['detail']; options: NonNullable<Loaded['options']>; busy: boolean; run: Run }) {
  const [roles, setRoles] = useState<string[]>(u.roles)
  const toggle = (r: string) => setRoles(roles.includes(r) ? roles.filter((x) => x !== r) : [...roles, r])
  const caseRoleAdded = CASE_ROLES.some((r) => roles.includes(r) && !u.roles.includes(r as never))

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const managerId = String(form.get('managerId') ?? '')
    run(
      async () => {
        const result = await updateUserFn({
          data: { userId: u.id, name: String(form.get('name') ?? ''), departmentId: String(form.get('departmentId') ?? ''), managerId: managerId || null, roles },
        })
        if (result.ok && !result.changed) return { ok: false, error: 'Nothing to save: no changes.' }
        return result
      },
      'Changes saved.',
    )
  }

  return (
    <form className="card stack" style={{ flex: '999 1 460px', padding: 28, gap: 16 }} onSubmit={onSubmit}>
      <div className="grid2">
        <label className="f">Full name<input className="i" name="name" required maxLength={200} defaultValue={u.name} /></label>
        <label className="f">Work email <span className="hint">How they sign in. Can't be changed here.</span><input className="i" type="email" value={u.email} readOnly /></label>
        <label className="f">Department
          <select className="i" name="departmentId" defaultValue={u.departmentId}>
            {options.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </label>
        <label className="f">Line manager <span className="hint">Their declarations go to this person.</span>
          <select className="i" name="managerId" defaultValue={u.managerId ?? ''}>
            <option value="">None (declarations go to compliance)</option>
            {options.managers.filter((m) => m.id !== u.id).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </label>
      </div>
      <fieldset style={{ border: 0, padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <legend className="f" style={{ marginBottom: 8 }}>Roles</legend>
        {['staff', ...EXTRA_ROLES].map((r) => {
          // Staff is always kept; an admin can't give themselves a role they don't hold.
          const locked = r === 'staff' || (u.isSelf && !u.roles.includes(r as never))
          return (
            <label key={r} className="opt" style={{ borderColor: '#dde3ea' }}>
              <input type="checkbox" checked={roles.includes(r)} disabled={locked} onChange={() => toggle(r)} style={{ marginTop: 3 }} />
              <span><strong>{ROLE_LABELS[r].label}</strong><br /><span className="hint">{ROLE_LABELS[r].hint}</span></span>
            </label>
          )
        })}
        {u.isSelf ? <p className="hint" style={{ margin: 0 }}>You can't give yourself a role. Ask another admin.</p> : null}
        <p className="hint" style={{ margin: 0 }}>Nobody can be both the compliance officer and the investigator on the same case.</p>
      </fieldset>
      {caseRoleAdded ? <div className="callout amber">This role can see whistleblowing cases. Check there is no conflict of interest before you save.</div> : null}
      <div style={{ display: 'flex', justifyContent: 'flex-end' }}><button className="btn" type="submit" disabled={busy}>Save changes</button></div>
    </form>
  )
}

function Deactivate({ first, reports, managerName, busy, onConfirm }: { first: string; reports: number; managerName: string | null; busy: boolean; onConfirm: () => void }) {
  const [confirming, setConfirming] = useState(false)
  return (
    <section className="card stack" style={{ gap: 10 }}>
      <h2 className="h2" style={{ fontSize: 15 }}>Deactivate</h2>
      <p className="m small" style={{ margin: 0, lineHeight: 1.45 }}>
        Stops sign-in straight away and signs them out everywhere. All their records and history stay.
        {reports > 0 ? ` ${reports} ${reports === 1 ? 'person reports' : 'people report'} to ${first}; they will report to ${managerName ?? 'nobody (declarations go to compliance)'} instead.` : ''}
      </p>
      {confirming ? (
        <div className="stack" style={{ gap: 8 }}>
          <strong style={{ fontSize: 14 }}>Deactivate {first}?</strong>
          <div className="toolbar">
            <button className="btnr" type="button" disabled={busy} onClick={() => { setConfirming(false); onConfirm() }}>Yes, deactivate</button>
            <button className="btn2" type="button" onClick={() => setConfirming(false)}>Cancel</button>
          </div>
        </div>
      ) : (
        <button className="btnr" type="button" disabled={busy} onClick={() => setConfirming(true)}>Deactivate {first}</button>
      )}
    </section>
  )
}
