import { Link, useRouteContext, useRouter } from '@tanstack/react-router'
import { useState, type ReactNode } from 'react'
import { authClient } from '../lib/auth-client'
import { people, type Role, type Tone } from '../data/sample'

type NavKey =
  | 'home' | 'mydecl' | 'register' | 'risks' | 'thirdparties' | 'cases'
  | 'dashboard' | 'evidence' | 'policies' | 'policyadmin' | 'limits' | 'users' | 'audit' | 'profile'

// Each role lands on its own Home. Top management has none: their Dashboard is their home.
const HOME: Record<Role, string> = {
  staff: '/home/staff', manager: '/home', compliance: '/home/compliance',
  investigator: '/home/investigator', management: '/dashboard', admin: '/home/admin',
}

const NAV = [
  { k: 'home', label: 'Home', to: '/home', roles: 'staff manager compliance investigator admin' },
  { k: 'mydecl', label: 'My declarations', to: '/declarations', roles: 'staff manager compliance investigator management' },
  { k: 'register', label: 'Declarations register', to: '/declarations/register', roles: 'manager compliance' },
  { k: 'risks', label: 'Risk register', to: '/risks', roles: 'compliance management' },
  { k: 'thirdparties', label: 'Third parties', to: '/third-parties', roles: 'compliance' },
  { k: 'cases', label: 'Cases', to: '/cases', roles: 'compliance investigator' },
  { k: 'dashboard', label: 'Dashboard', to: '/dashboard', roles: 'compliance management' },
  { k: 'evidence', label: 'Evidence pack', to: '/evidence', roles: 'compliance management' },
  { k: 'policies', label: 'Policies', to: '/policies', roles: '*' },
  { k: 'policyadmin', label: 'Policy management', to: '/policies/manage', roles: 'compliance' },
  { k: 'limits', label: 'Gift limits', to: '/settings/limits', roles: 'compliance' },
  { k: 'users', label: 'Users', to: '/users', roles: 'admin compliance' },
  { k: 'audit', label: 'Audit log', to: '/audit', roles: 'compliance admin' },
] as const

function navTo(k: string, to: string, role: Role) {
  if (k === 'home') return HOME[role]
  if (k === 'register' && role === 'manager') return '/declarations/team'
  return to
}

// Prototype screens still fix the menu's role per screen; the name shown is the signed-in
// person's (ticket 03). Every server function checks the viewer again: the menu is not a
// security control.
export function AppShell({ role, active, children }: { role: Role; active: NavKey; children: ReactNode }) {
  const items = NAV.filter((n) => n.roles === '*' || n.roles.split(' ').includes(role))
  const me = people[role]
  const { viewer } = useRouteContext({ from: '__root__' })
  return (
    <div className="app">
      <aside className="side">
        <div className="brand">
          <div className="mark">AB</div>
          <div>
            <div style={{ fontWeight: 700, fontSize: 16, color: '#fff' }}>ABMS</div>
            <div style={{ fontSize: 12, color: '#b7c6d6' }}>[Organisation name]</div>
          </div>
        </div>
        <nav className="nav" aria-label="Main">
          {items.map((n) => (
            <Link key={n.k} to={navTo(n.k, n.to, role)} activeOptions={{ exact: true }} activeProps={{}} className={n.k === active ? 'on' : undefined} aria-current={n.k === active ? 'page' : undefined}>
              {role === 'manager' && n.k === 'register' ? 'Team declarations' : n.label}
            </Link>
          ))}
        </nav>
        <div className="who">
          <div style={{ fontWeight: 600, fontSize: 14, color: '#fff' }}>{viewer?.name ?? me.name}</div>
          <div style={{ fontSize: 12, color: '#b7c6d6' }}>{me.label}</div>
          <div style={{ display: 'flex', gap: 16 }}>
            <Link to="/profile" aria-current={active === 'profile' ? 'page' : undefined}>My profile</Link>
            <SignOutButton />
          </div>
        </div>
      </aside>
      <main className="content">{children}</main>
    </div>
  )
}

export function SignOutButton() {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  return (
    <button
      type="button"
      className="linkish"
      disabled={busy}
      onClick={async () => {
        setBusy(true)
        await authClient.signOut()
        // Navigate rather than invalidate: the guard would otherwise send the next person
        // back to this page. Every navigation asks the server who is signed in again.
        await router.navigate({ to: '/sign-in', replace: true })
      }}
    >
      {busy ? 'Signing out…' : 'Sign out'}
    </button>
  )
}

export function PageHead({ title, sub, action, back }: { title: ReactNode; sub?: ReactNode; action?: ReactNode; back?: ReactNode }) {
  return (
    <>
      {back}
      <div className="head">
        <div>
          <h1 className="title">{title}</h1>
          {sub ? <p className="sub">{sub}</p> : null}
        </div>
        {action}
      </div>
    </>
  )
}

export function Badge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={`b b-${tone}`}>{children}</span>
}

export function Stat({ label, value, note, color }: { label: string; value: ReactNode; note?: string; color?: string }) {
  return (
    <div className="card">
      <div className="stat-label">{label}</div>
      <div className="stat" style={color ? { color } : undefined}>{value}</div>
      {note ? <div className="m small" style={{ marginTop: 4 }}>{note}</div> : null}
    </div>
  )
}

export function Bar({ label, pct, value, color = '#12355b' }: { label: string; pct: number; value: ReactNode; color?: string }) {
  return (
    <div className="bar">
      <span>{label}</span>
      <div className="track"><div style={{ width: `${pct}%`, background: color }} /></div>
      <span style={{ textAlign: 'right', fontWeight: 600 }}>{value}</span>
    </div>
  )
}

export function Brand() {
  return (
    <header className="topbar">
      <div className="mark" style={{ width: 32, height: 32, fontSize: 13 }}>AB</div>
      <div style={{ fontWeight: 700 }}>ABMS</div>
      <div style={{ color: '#b7c6d6', fontSize: 14 }}>· [Organisation name] anti-bribery management</div>
    </header>
  )
}

export function SpeakUpHeader({ right }: { right?: ReactNode }) {
  return (
    <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
      <div style={{ fontWeight: 700, fontSize: 15 }}>[Organisation name] · Speak up</div>
      {right}
    </header>
  )
}

export function LockIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#12355b" strokeWidth="2" aria-hidden="true" style={{ flex: 'none' }}>
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 018 0v4" />
    </svg>
  )
}

export function NotFound() {
  return (
    <div className="center">
      <div className="card narrow stack">
        <h1 className="title">We can't find that page</h1>
        <p className="sub">It may have moved, or the link may be wrong.</p>
        <Link className="btn" to="/home">Go to Home</Link>
      </div>
    </div>
  )
}
