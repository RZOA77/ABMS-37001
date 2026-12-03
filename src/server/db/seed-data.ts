// Sample people from the screen mockups, for local development and preview databases.
// Every name and email is invented. Never loaded into production (see scripts/db-seed.ts).
import type { Role } from './schema'

export const seedDepartments = [
  'Business development',
  'Compliance',
  'Executive',
  'Finance',
  'HR',
  'Internal audit',
  'Operations',
  'Procurement',
  'Projects',
] as const

type Dept = (typeof seedDepartments)[number]

export type SeedUser = {
  email: string
  name: string
  department: Dept
  /** Email of the line manager, or null for "no manager: declarations go to compliance". */
  manager: string | null
  roles: Role[]
  active?: boolean
}

const d = (local: string) => `${local}@company.com.my`

// Listed managers-first so the reader can follow the reporting lines.
export const seedUsers: SeedUser[] = [
  { email: d('weiming.lim'), name: 'Lim Wei Ming', department: 'Executive', manager: null, roles: ['staff', 'top_management'] },
  { email: d('daniel.tan'), name: 'Daniel Tan', department: 'Procurement', manager: d('weiming.lim'), roles: ['staff', 'line_manager'] },
  { email: d('ravi.chandran'), name: 'Ravi Chandran', department: 'Operations', manager: d('weiming.lim'), roles: ['staff', 'line_manager'] },
  { email: d('priya.nair'), name: 'Priya Nair', department: 'Compliance', manager: d('weiming.lim'), roles: ['staff', 'compliance_officer'] },
  { email: d('hafiz.ismail'), name: 'Hafiz Ismail', department: 'Internal audit', manager: d('weiming.lim'), roles: ['staff', 'investigator'] },
  { email: d('meiling.ong'), name: 'Mei Ling Ong', department: 'Internal audit', manager: d('weiming.lim'), roles: ['staff', 'investigator'] },
  { email: d('siti.aminah'), name: 'Siti Aminah', department: 'HR', manager: d('weiming.lim'), roles: ['staff', 'admin'] },
  { email: d('nurul.huda'), name: 'Nurul Huda', department: 'Business development', manager: d('weiming.lim'), roles: ['staff'] },
  { email: d('aisyah.rahman'), name: 'Aisyah Rahman', department: 'Procurement', manager: d('daniel.tan'), roles: ['staff'] },
  { email: d('kumar.selvam'), name: 'Kumar Selvam', department: 'Projects', manager: d('daniel.tan'), roles: ['staff'] },
  { email: d('jason.wong'), name: 'Jason Wong', department: 'Finance', manager: d('daniel.tan'), roles: ['staff'] },
  { email: d('farid.hassan'), name: 'Farid Hassan', department: 'Operations', manager: d('ravi.chandran'), roles: ['staff'], active: false },
]
