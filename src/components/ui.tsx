import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { people, type Role, type Tone } from '../data/sample'

type NavKey =
  | 'home' | 'mydecl' | 'register' | 'risks' | 'thirdparties' | 'cases'
  | 'dashboard' | 'evidence' | 'policies' | 'policyadmin' | 'users'

const NAV = [
  { k: 'home', label: 'Home', to: '/home', roles: '*' },
  { k: 'mydecl', label: 'My declarations', to: '/declarations', roles: 'staff manager compliance investigator management' },
  { k: 'register', label: 'Declarations register', to: '/declarations/register', roles: 'manager compliance' },
  { k: 'risks', label: 'Risk register', to: '/risks', roles: 'compliance management' },
  { k: 'thirdparties', label: 'Third parties', to: '/third-parties', roles: 'compliance' },
  { k: 'cases', label: 'Cases', to: '/cases', roles: 'compliance investigator' },
  { k: 'dashboard', label: 'Dashboard', to: '/dashboard', roles: 'compliance management' },
  { k: 'evidence', label: 'Evidence pack', to: '/evidence', roles: 'compliance management' },
  { k: 'policies', label: 'Policies', to: '/policies', roles: '*' },
  { k: 'policyadmin', label: 'Policy management', to: '/policies/manage', roles: 'compliance' },
  { k: 'users', label: 'Users', to: '/users', roles: 'admin compliance' },
] as const

// Prototype only: the role is fixed per screen. In the real app it comes from the signed-in user,
// and every server function checks it again (the menu is not a security control).
export function AppShell({ role, active, children }: { role: Role; active: NavKey; children: ReactNode }) {
  const items = NAV.filter((n) => n.roles === '*' || n.roles.split(' ').includes(role))
  const me = people[role]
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
            <Link key={n.k} to={n.to} className={n.k === active ? 'on' : undefined} aria-current={n.k === active ? 'page' : undefined}>
              {role === 'manager' && n.k === 'register' ? 'Team declarations' : n.label}
            </Link>
          ))}
        </nav>
        <div className="who">
          <div style={{ fontWeight: 600, fontSize: 14, color: '#fff' }}>{me.name}</div>
          <div style={{ fontSize: 12, color: '#b7c6d6' }}>{me.label}</div>
          <Link to="/sign-in">Sign out</Link>
        </div>
      </aside>
      <main className="content">{children}</main>
    </div>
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
        <h1 className="title">Page not found</h1>
        <p className="sub">This page doesn't exist, or you don't have access to it.</p>
        <Link className="btn" to="/home">Go to Home</Link>
      </div>
    </div>
  )
}
