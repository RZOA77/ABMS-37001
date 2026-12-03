import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { AppShell, PageHead } from '../components/ui'

export const Route = createFileRoute('/evidence')({ component: EvidencePack })

const SECTIONS = [
  { s: 'Bribery risk register and controls', n: '6 risks · 18 controls', iso: '4.5, 8.1', trust: 'Risk assessment' },
  { s: 'Gifts, hospitality and donations', n: '48 declarations', iso: '8.7', trust: 'Undertake control measures' },
  { s: 'Third-party due diligence', n: '5 third parties · 3 checks', iso: '8.2, 8.5', trust: 'Undertake control measures' },
  { s: 'Concerns and investigations', n: '5 cases (counts and outcomes only)', iso: '8.9, 8.10', trust: 'Systematic review, monitoring and enforcement' },
  { s: 'Policies, training and acknowledgements', n: '5 policies · 1,102 acknowledgements', iso: '5.2, 7.3', trust: 'Training and communication' },
  { s: 'Management oversight', n: 'Dashboard snapshot', iso: '5.1, 9.3', trust: 'Top-level commitment' },
]

function EvidencePack() {
  const [generating, setGenerating] = useState(false)
  return (
    <AppShell role="compliance" active="evidence">
      <PageHead
        title="Evidence pack"
        sub="A PDF of what the records show for a period, for auditors, the board or the MACC. Built only from the records. Nothing is written or filled in by AI."
      />
      <section className="card stack" style={{ padding: '24px 28px', gap: 16 }}>
        <div className="toolbar" style={{ alignItems: 'flex-end' }}>
          <label className="f">Period<select className="i auto" style={{ minWidth: 240 }}><option>Q4 2026 · 1 Oct – 31 Dec</option><option>Q3 2026 · 1 Jul – 30 Sep</option><option>Custom dates…</option></select></label>
          <button className="btn" type="button" onClick={() => setGenerating(true)} disabled={generating}>{generating ? 'Preparing PDF…' : 'Generate PDF'}</button>
        </div>
        {generating ? <div className="callout blue" role="status">Prototype: the real app builds the PDF on the server, records its fingerprint, and gives you a download link that expires in 5 minutes.</div> : null}
        <div className="scroll">
          <table className="t" style={{ minWidth: 680 }}>
            <thead><tr><th>Section</th><th>Records in period</th><th>ISO 37001</th><th>TRUST principle</th></tr></thead>
            <tbody>
              {SECTIONS.map((r) => <tr key={r.s}><td style={{ fontWeight: 600 }}>{r.s}</td><td>{r.n}</td><td>{r.iso}</td><td>{r.trust}</td></tr>)}
            </tbody>
          </table>
        </div>
        <p className="m small" style={{ margin: 0 }}>Case details and reporter identity are never included.</p>
      </section>
      <section className="card flush" style={{ paddingTop: 14 }}>
        <h2 className="h2" style={{ padding: '0 12px 6px' }}>Past exports</h2>
        <div className="scroll">
          <table className="t" style={{ minWidth: 680 }}>
            <thead><tr><th>Period</th><th>Generated</th><th>By</th><th>Fingerprint (SHA-256)</th><th /></tr></thead>
            <tbody>
              {[
                ['Q3 2026', '2 Oct 2026, 09:14', '9f3c…a71e'],
                ['Q2 2026', '1 Jul 2026, 10:02', '41be…07d2'],
                ['Q1 2026', '2 Apr 2026, 16:40', 'c8d0…5b19'],
              ].map(([p, g, h]) => (
                <tr key={p}><td>{p}</td><td>{g}</td><td>Priya Nair</td><td className="mono" style={{ fontSize: 13 }}>{h}</td><td><a href="#" style={{ fontWeight: 600 }}>Download</a></td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </AppShell>
  )
}
