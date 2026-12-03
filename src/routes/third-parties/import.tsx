import { Link, createFileRoute } from '@tanstack/react-router'
import { CsvImport } from '../../components/CsvImport'
import { AppShell, PageHead } from '../../components/ui'

export const Route = createFileRoute('/third-parties/import')({ component: ImportThirdParties })

function ImportThirdParties() {
  return (
    <AppShell role="compliance" active="thirdparties">
      <PageHead back={<Link className="back" to="/third-parties">← Third parties</Link>} title="Import third parties" sub="Upload a CSV. Nothing is saved until you check the preview and confirm." />
      <CsvImport
        columns="name, registration_no, type, country"
        rows={[
          { cells: ['Kinabalu Haulage Sdn Bhd', '201701045678', 'Supplier', 'Malaysia'], ok: true },
          { cells: ['Tawau Port Agents', 'SA0456789-K', 'Agent', 'Malaysia'], ok: true },
          { cells: ['Example Logistics Sdn Bhd', '201901012345', 'Supplier', 'Malaysia'], ok: false, why: 'Already in the register' },
        ]}
        done="2 third parties added as Pending. Due diligence is waiting for each."
        back="/third-parties"
      />
    </AppShell>
  )
}
