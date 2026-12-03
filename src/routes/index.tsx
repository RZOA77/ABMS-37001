import { Link, createFileRoute } from '@tanstack/react-router'
import { Brand } from '../components/ui'

export const Route = createFileRoute('/')({ component: Tour })

// Landing page for people viewing the prototype: no sign-in, every screen one click away.
const GROUPS = [
  {
    title: 'Start here',
    items: [
      { n: '06', label: 'Home / my tasks', who: 'Line manager', to: '/home' },
      { n: '25', label: 'Home', who: 'Staff', to: '/home/staff' },
      { n: '26', label: 'Home', who: 'Compliance officer', to: '/home/compliance' },
      { n: '27', label: 'Home', who: 'Investigator', to: '/home/investigator' },
      { n: '28', label: 'Home', who: 'Administrator', to: '/home/admin' },
      { n: '01', label: 'Sign in', who: 'Everyone', to: '/sign-in' },
      { n: '02', label: 'Forgot / reset password', who: 'Everyone', to: '/reset-password' },
      { n: '38', label: 'Accept invite, set first password', who: 'New user', to: '/invite' },
      { n: '39', label: 'My profile', who: 'Everyone', to: '/profile' },
      { n: '41', label: 'Error and empty states', who: 'Everyone', to: '/states' },
    ],
  },
  {
    title: 'Speak up (no account needed)',
    items: [
      { n: '03', label: 'Raise a concern anonymously', who: 'Anyone', to: '/speak-up' },
      { n: '04', label: 'Report submitted: code and passphrase', who: 'Anyone', to: '/speak-up/submitted' },
      { n: '05', label: 'Check my report', who: 'Anyone', to: '/speak-up/check' },
    ],
  },
  {
    title: 'Policies',
    items: [
      { n: '07', label: 'Policies', who: 'Staff', to: '/policies' },
      { n: '08', label: 'Read and acknowledge a policy', who: 'Staff', to: '/policies/abc' },
      { n: '22', label: 'Policy management', who: 'Compliance officer', to: '/policies/manage' },
    ],
  },
  {
    title: 'Gifts, hospitality and donations',
    items: [
      { n: '09', label: 'My declarations', who: 'Staff', to: '/declarations' },
      { n: '10', label: 'New declaration', who: 'Staff', to: '/declarations/new' },
      { n: '11', label: 'Declaration detail and approval', who: 'Line manager', to: '/declarations/d-1048' },
      { n: '12', label: 'Declarations register', who: 'Compliance officer', to: '/declarations/register' },
      { n: '29', label: 'Team declarations', who: 'Line manager', to: '/declarations/team' },
      { n: '30', label: 'My declaration (read-only)', who: 'Staff', to: '/declarations/mine/d-1009' },
      { n: '31', label: 'Compliance review (public official)', who: 'Compliance officer', to: '/declarations/review/d-1045' },
      { n: '35', label: 'Gift limits and approval rules', who: 'Compliance officer', to: '/settings/limits' },
    ],
  },
  {
    title: 'Risks and third parties',
    items: [
      { n: '13', label: 'Risk register', who: 'Compliance officer', to: '/risks' },
      { n: '14', label: 'Risk detail and controls', who: 'Compliance officer', to: '/risks/R-01' },
      { n: '32', label: 'New risk', who: 'Compliance officer', to: '/risks/new' },
      { n: '15', label: 'Third parties', who: 'Compliance officer', to: '/third-parties' },
      { n: '16', label: 'Third-party detail', who: 'Compliance officer', to: '/third-parties/tp-04' },
      { n: '17', label: 'Due-diligence check', who: 'Compliance officer', to: '/third-parties/tp-04/due-diligence' },
      { n: '33', label: 'New third party', who: 'Compliance officer', to: '/third-parties/new' },
      { n: '37', label: 'CSV import (third parties)', who: 'Compliance officer', to: '/third-parties/import' },
    ],
  },
  {
    title: 'Cases, oversight and admin',
    items: [
      { n: '18', label: 'Cases', who: 'Compliance officer', to: '/cases' },
      { n: '19', label: 'Case detail', who: 'Investigator', to: '/cases/SU-7K4Q-29XM' },
      { n: '34', label: 'Approve case outcome', who: 'Compliance officer', to: '/cases/approve/SU-6MN1-8ZKD' },
      { n: '20', label: 'Management dashboard', who: 'Top management', to: '/dashboard' },
      { n: '21', label: 'Evidence pack', who: 'Compliance officer', to: '/evidence' },
      { n: '23', label: 'Users', who: 'Administrator', to: '/users' },
      { n: '24', label: 'User detail', who: 'Administrator', to: '/users/u-daniel' },
      { n: '36', label: 'Invite user', who: 'Administrator', to: '/users/invite' },
      { n: '37', label: 'CSV import (users)', who: 'Administrator', to: '/users/import' },
      { n: '40', label: 'Audit log', who: 'Compliance, admin', to: '/audit' },
    ],
  },
]

function Tour() {
  return (
    <>
      <Brand />
      <main style={{ maxWidth: 1040, margin: '0 auto', padding: '40px 20px 64px', display: 'flex', flexDirection: 'column', gap: 24 }}>
        <div>
          <h1 className="title" style={{ fontSize: 30 }}>ABMS prototype</h1>
          <p className="sub" style={{ fontSize: 15, maxWidth: 720 }}>
            A clickable preview of an anti-bribery management system for ISO 37001 and Section 17A of the MACC Act.
            No sign-in needed. All names and figures are invented, and nothing you type is saved.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <Link className="btn" to="/home">Open the app</Link>
          <Link className="btn2" to="/speak-up">Try Speak up</Link>
          <a className="btn2" href="/mockups/index.html">See the design mockups</a>
        </div>
        <div className="grid2" style={{ alignItems: 'start' }}>
          {GROUPS.map((g) => (
            <section key={g.title} className="card" style={{ padding: '18px 20px' }}>
              <h2 className="h2" style={{ marginBottom: 8 }}>{g.title}</h2>
              <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                {g.items.map((it) => (
                  <li key={it.n + it.to} style={{ borderTop: '1px solid #eef1f4' }}>
                    <Link to={it.to} style={{ display: 'flex', gap: 12, alignItems: 'baseline', padding: '10px 0', textDecoration: 'none', fontSize: 14 }}>
                      <span className="m" style={{ fontVariantNumeric: 'tabular-nums', width: 22 }}>{it.n}</span>
                      <span style={{ flex: 1, fontWeight: 600 }}>{it.label}</span>
                      <span className="m small">{it.who}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </main>
    </>
  )
}
