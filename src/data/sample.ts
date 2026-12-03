// Sample data for the clickable prototype. Every name, company and figure is invented.
// Money is held in sen (integer), as the architecture requires, and formatted at the edge.

export type Role = 'staff' | 'manager' | 'compliance' | 'investigator' | 'management' | 'admin'
export type Tone = 'pending' | 'ok' | 'no' | 'note' | 'info' | 'gray' | 'flag'

export const people: Record<Role, { name: string; label: string }> = {
  staff: { name: 'Aisyah Rahman', label: 'Staff' },
  manager: { name: 'Daniel Tan', label: 'Line manager' },
  compliance: { name: 'Priya Nair', label: 'Compliance officer' },
  investigator: { name: 'Hafiz Ismail', label: 'Investigator' },
  management: { name: 'Lim Wei Ming', label: 'Top management' },
  admin: { name: 'Siti Aminah', label: 'Administrator' },
}

export function rm(sen: number) {
  return 'RM ' + (sen / 100).toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export const HOSPITALITY_LIMIT_SEN = 30000

export type DeclStatus = 'Pending' | 'Approved' | 'Rejected' | 'Noted'
export const declTone: Record<DeclStatus, Tone> = { Pending: 'pending', Approved: 'ok', Rejected: 'no', Noted: 'note' }

export const declarations = [
  { id: 'd-1048', declarant: 'Aisyah Rahman', dept: 'Procurement', title: 'Dinner hosted by supplier', kind: 'Hospitality · received', counterparty: 'Example Logistics Sdn Bhd', valueSen: 48000, date: '28 Nov 2026', status: 'Pending' as DeclStatus, decidedBy: '', note: '', official: false },
  { id: 'd-1047', declarant: 'Kumar Selvam', dept: 'Projects', title: 'Festive hamper', kind: 'Gift · received', counterparty: 'Contoh Engineering Sdn Bhd', valueSen: 35000, date: '26 Nov 2026', status: 'Pending' as DeclStatus, decidedBy: '', note: '', official: false },
  { id: 'd-1045', declarant: 'Nurul Huda', dept: 'Business development', title: 'Lunch with agency officers', kind: 'Hospitality · given', counterparty: '[State agency]', valueSen: 22000, date: '21 Nov 2026', status: 'Pending' as DeclStatus, decidedBy: '', note: '', official: true },
  { id: 'd-1043', declarant: 'Jason Wong', dept: 'Finance', title: 'Year-end hamper', kind: 'Gift · received', counterparty: 'Sample Trading Sdn Bhd', valueSen: 15000, date: '18 Nov 2026', status: 'Noted' as DeclStatus, decidedBy: '', note: '', official: false },
  { id: 'd-1041', declarant: 'Aisyah Rahman', dept: 'Procurement', title: 'Branded notebook and pen', kind: 'Gift · received', counterparty: 'Contoh Engineering Sdn Bhd', valueSen: 4500, date: '14 Nov 2026', status: 'Noted' as DeclStatus, decidedBy: '', note: '', official: false },
  { id: 'd-1037', declarant: 'Ravi Chandran', dept: 'Operations', title: 'Golf day invitation', kind: 'Hospitality · received', counterparty: 'Example Logistics Sdn Bhd', valueSen: 120000, date: '6 Nov 2026', status: 'Rejected' as DeclStatus, decidedBy: 'Lim Wei Ming', note: 'Open tender with this supplier.', official: false },
  { id: 'd-1022', declarant: 'Aisyah Rahman', dept: 'Procurement', title: 'Lunch for supplier review meeting', kind: 'Hospitality · given', counterparty: 'Example Logistics Sdn Bhd', valueSen: 26000, date: '2 Oct 2026', status: 'Noted' as DeclStatus, decidedBy: '', note: '', official: false },
  { id: 'd-1009', declarant: 'Aisyah Rahman', dept: 'Procurement', title: 'Concert tickets (2)', kind: 'Gift · received', counterparty: 'Sample Trading Sdn Bhd', valueSen: 90000, date: '19 Sep 2026', status: 'Rejected' as DeclStatus, decidedBy: 'Daniel Tan', note: 'Over limit. Please return.', official: false },
  { id: 'd-0981', declarant: 'Aisyah Rahman', dept: 'Procurement', title: 'Sponsorship of community fun run', kind: 'Donation · given', counterparty: '[Community association]', valueSen: 100000, date: '5 Aug 2026', status: 'Approved' as DeclStatus, decidedBy: 'Daniel Tan', note: '', official: false },
]

export type Rating = 'High' | 'Medium' | 'Low'
export const ratingTone: Record<Rating, Tone> = { High: 'no', Medium: 'pending', Low: 'ok' }

export const risks = [
  { id: 'R-01', title: 'Kickbacks in supplier selection', area: 'Procurement', owner: 'Aisyah Rahman', likelihood: 4, impact: 4, controls: 4, review: '15 Nov 2026', overdue: true },
  { id: 'R-02', title: 'Facilitation payments for permits', area: 'Licences and permits', owner: 'Ravi Chandran', likelihood: 3, impact: 5, controls: 3, review: '10 Jan 2027', overdue: false },
  { id: 'R-03', title: 'Agents paying officials on our behalf', area: 'Sales', owner: 'Nurul Huda', likelihood: 3, impact: 5, controls: 5, review: '1 Feb 2027', overdue: false },
  { id: 'R-04', title: 'Excessive hospitality to win contracts', area: 'Sales', owner: 'Nurul Huda', likelihood: 3, impact: 3, controls: 2, review: '30 Nov 2026', overdue: true },
  { id: 'R-05', title: 'Donations used to influence decisions', area: 'Corporate affairs', owner: 'Lim Wei Ming', likelihood: 2, impact: 4, controls: 2, review: '15 Mar 2027', overdue: false },
  { id: 'R-06', title: 'Hiring linked to favours', area: 'HR', owner: 'Siti Aminah', likelihood: 1, impact: 4, controls: 2, review: '30 Apr 2027', overdue: false },
]

// Rating is worked out by the system, never typed in: high >= 12, medium 6-11, low <= 5.
export function ratingOf(likelihood: number, impact: number): Rating {
  const score = likelihood * impact
  return score >= 12 ? 'High' : score >= 6 ? 'Medium' : 'Low'
}

export const thirdParties = [
  { id: 'tp-01', name: 'Example Logistics Sdn Bhd', reg: '201901012345', type: 'Supplier', country: 'Malaysia', risk: 'Medium' as Rating | 'Not rated', status: 'Approved', last: '12 Mar 2026', next: '12 Mar 2027' },
  { id: 'tp-02', name: 'Contoh Engineering Sdn Bhd', reg: '201501054321', type: 'Supplier', country: 'Malaysia', risk: 'Low' as Rating | 'Not rated', status: 'Approved', last: '4 Jun 2026', next: '4 Jun 2028' },
  { id: 'tp-03', name: 'Sample Trading Sdn Bhd', reg: '200801098765', type: 'Supplier', country: 'Malaysia', risk: 'Medium' as Rating | 'Not rated', status: 'Approved', last: '20 Jan 2026', next: '20 Jan 2027' },
  { id: 'tp-04', name: 'Borneo Permit Services', reg: 'SA0123456-X', type: 'Agent', country: 'Malaysia', risk: 'High' as Rating | 'Not rated', status: 'Pending', last: 'In progress', next: '—' },
  { id: 'tp-05', name: 'Nusantara Freight Pte Ltd', reg: '201912345K', type: 'Supplier', country: 'Singapore', risk: 'Not rated' as Rating | 'Not rated', status: 'Pending', last: 'Not started', next: '—' },
]

export type CaseStatus = 'New' | 'Under investigation' | 'Awaiting outcome approval' | 'Closed'
export const caseTone: Record<CaseStatus, Tone> = { New: 'pending', 'Under investigation': 'info', 'Awaiting outcome approval': 'gray', Closed: 'ok' }

export const cases = [
  { id: 'SU-9PL2-4HTR', received: '2 Dec 2026', category: 'Supplier or agent', reporter: 'Anonymous', status: 'New' as CaseStatus, investigator: '' },
  { id: 'SU-7K4Q-29XM', received: '3 Dec 2026', category: 'Bribe offered or paid', reporter: 'Anonymous', status: 'Under investigation' as CaseStatus, investigator: 'Hafiz Ismail' },
  { id: 'SU-3XB8-7QWE', received: '18 Nov 2026', category: 'Gift or hospitality', reporter: 'Named (hidden)', status: 'Under investigation' as CaseStatus, investigator: 'Mei Ling Ong' },
  { id: 'SU-6MN1-8ZKD', received: '30 Oct 2026', category: 'Conflict of interest', reporter: 'Anonymous', status: 'Awaiting outcome approval' as CaseStatus, investigator: 'Hafiz Ismail' },
  { id: 'SU-2RT5-1VBN', received: '12 Sep 2026', category: 'Something else', reporter: 'Named (hidden)', status: 'Closed' as CaseStatus, investigator: 'Mei Ling Ong' },
]

export const policies = [
  { id: 'abc', title: 'Anti-Bribery and Corruption Policy', version: 'v3.0', effective: '1 Dec 2026', acked: '', rate: 62 },
  { id: 'gifts', title: 'Gifts, Hospitality and Donations Procedure', version: 'v2.1', effective: '1 Jul 2026', acked: '3 Jul 2026', rate: 97 },
  { id: 'whistle', title: 'Whistleblowing Policy', version: 'v1.4', effective: '15 Mar 2026', acked: '20 Mar 2026', rate: 99 },
  { id: 'dd', title: 'Third-Party Due Diligence Procedure', version: 'v1.2', effective: '1 Feb 2026', acked: '4 Feb 2026', rate: 98 },
  { id: 'coi', title: 'Conflict of Interest Policy', version: 'v2.0', effective: '1 Jan 2026', acked: '6 Jan 2026', rate: 96 },
]

export const users = [
  { id: 'u-aisyah', name: 'Aisyah Rahman', email: 'aisyah.rahman@company.com.my', dept: 'Procurement', manager: 'Daniel Tan', roles: ['Staff'], active: true },
  { id: 'u-daniel', name: 'Daniel Tan', email: 'daniel.tan@company.com.my', dept: 'Procurement', manager: 'Lim Wei Ming', roles: ['Staff', 'Line manager'], active: true },
  { id: 'u-priya', name: 'Priya Nair', email: 'priya.nair@company.com.my', dept: 'Compliance', manager: 'Lim Wei Ming', roles: ['Staff', 'Compliance officer'], active: true },
  { id: 'u-hafiz', name: 'Hafiz Ismail', email: 'hafiz.ismail@company.com.my', dept: 'Internal audit', manager: 'Lim Wei Ming', roles: ['Staff', 'Investigator'], active: true },
  { id: 'u-lim', name: 'Lim Wei Ming', email: 'weiming.lim@company.com.my', dept: 'Executive', manager: '—', roles: ['Staff', 'Top management'], active: true },
  { id: 'u-farid', name: 'Farid Hassan', email: 'farid.hassan@company.com.my', dept: 'Operations', manager: 'Ravi Chandran', roles: ['Staff'], active: false },
]
