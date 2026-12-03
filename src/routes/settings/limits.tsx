import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { AppShell, PageHead } from '../../components/ui'

export const Route = createFileRoute('/settings/limits')({ component: Limits })

function Limits() {
  const [hosp, setHosp] = useState('300.00')
  const [gift, setGift] = useState('100.00')
  const [second, setSecond] = useState('2,000.00')
  const [saved, setSaved] = useState(false)
  return (
    <AppShell role="compliance" active="limits">
      <PageHead title="Gift limits" sub="Declarations above a limit need approval. Changes apply to new declarations only; past ones keep the limit they were made under." />
      {saved ? <div className="callout blue">Saved. New limits apply from now. The change is in the audit log.</div> : null}
      <form className="card stack" style={{ padding: 28, maxWidth: 720 }} onSubmit={(e) => { e.preventDefault(); setSaved(true) }}>
        <div className="grid2">
          <label className="f">Hospitality limit (RM) <span className="hint">Per person, per occasion.</span><input className="i" inputMode="decimal" value={hosp} onChange={(e) => setHosp(e.target.value)} /></label>
          <label className="f">Gift limit (RM) <span className="hint">Per gift.</span><input className="i" inputMode="decimal" value={gift} onChange={(e) => setGift(e.target.value)} /></label>
        </div>
        <label className="f">Second approval above (RM) <span className="hint">Above this, top management approves after the line manager.</span><input className="i" inputMode="decimal" value={second} onChange={(e) => setSecond(e.target.value)} /></label>
        <div className="callout amber">Public officials: always reviewed by compliance, whatever the value. This can't be turned off.</div>
        <label className="f">Reason for change <span className="hint">Required. Saved in the audit log.</span><textarea className="i" rows={2} required /></label>
        <div className="toolbar"><button className="btn" type="submit">Save limits</button></div>
      </form>
      <section className="card">
        <h2 className="h2" style={{ marginBottom: 12 }}>History</h2>
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 10, fontSize: 14 }}>
          <li><span className="m">1 Jul 2026</span> · Priya Nair set hospitality to RM 300.00 (was RM 250.00) · "Aligned with Procedure v2.1"</li>
          <li><span className="m">1 Jan 2026</span> · Priya Nair set second approval to RM 2,000.00</li>
        </ul>
      </section>
    </AppShell>
  )
}
