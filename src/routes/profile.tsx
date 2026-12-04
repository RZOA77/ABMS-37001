import { createFileRoute } from '@tanstack/react-router'
import { AppShell, Badge, PageHead } from '../components/ui'
import { roleLabel } from '../lib/roles'
import { getMyProfileFn } from '../server/users.functions'

// The signed-in person's own record (roles grid: everyone reads their own profile).
// Email preferences and security settings come with the tickets that need them
// (notifications, two-step sign-in), so they aren't shown yet.
export const Route = createFileRoute('/profile')({
  loader: () => getMyProfileFn(),
  component: Profile,
})

function Profile() {
  const me = Route.useLoaderData()
  return (
    <AppShell role="staff" active="profile">
      <PageHead title="My profile" sub="Your name, department and manager are kept by your administrator. Ask them if something is wrong." />
      <section className="card" style={{ maxWidth: 720, padding: 28 }}>
        <dl className="dl">
          <dt>Name</dt><dd>{me.name}</dd>
          <dt>Work email</dt><dd>{me.email}</dd>
          <dt>Department</dt><dd>{me.department}</dd>
          <dt>Line manager</dt><dd>{me.managerName ?? 'None (your declarations go to compliance)'}</dd>
          <dt>Roles</dt><dd>{me.roles.map((r) => <span key={r.id} style={{ marginRight: 4 }}><Badge tone="gray">{roleLabel(r.role)}</Badge></span>)}</dd>
        </dl>
      </section>
    </AppShell>
  )
}
