import { Link, createFileRoute } from '@tanstack/react-router'
import { CsvImport } from '../../components/CsvImport'
import { AppShell, PageHead } from '../../components/ui'

export const Route = createFileRoute('/users/import')({ component: ImportUsers })

function ImportUsers() {
  return (
    <AppShell role="admin" active="users">
      <PageHead back={<Link className="back" to="/users">← Users</Link>} title="Import users" sub="Upload a CSV from HR. Everyone imported gets the Staff role and an invite email." />
      <CsvImport
        columns="name, email, department, manager_email"
        rows={[
          { cells: ['Jason Wong', 'jason.wong@company.com.my', 'Finance', 'weiming.lim@company.com.my'], ok: true },
          { cells: ['Mei Ling Ong', 'meiling.ong@company.com.my', 'Internal audit', 'weiming.lim@company.com.my'], ok: true },
          { cells: ['Kumar Selvam', 'kumar.selvam@company', 'Projects', 'daniel.tan@company.com.my'], ok: false, why: 'Email is not valid' },
          { cells: ['Aisyah Rahman', 'aisyah.rahman@company.com.my', 'Procurement', 'daniel.tan@company.com.my'], ok: false, why: 'Already has an account' },
        ]}
        done="2 users added and invited. Roles other than Staff are given one person at a time."
        back="/users"
      />
    </AppShell>
  )
}
