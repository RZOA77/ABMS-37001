import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { AppShell, PageHead } from '../../components/ui'
import { HOSPITALITY_LIMIT_SEN, rm } from '../../data/sample'

export const Route = createFileRoute('/declarations/new')({ component: NewDeclaration })

// Ringgit typed by the user -> integer sen. The real app does this on the server with Zod.
function toSen(input: string): number | null {
  const clean = input.replace(/[,\s]/g, '')
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null
  const [whole, frac = ''] = clean.split('.')
  return Number(whole) * 100 + Number((frac + '00').slice(0, 2))
}

function NewDeclaration() {
  const navigate = useNavigate()
  const [value, setValue] = useState('480.00')
  const [official, setOfficial] = useState(false)
  const sen = toSen(value)
  const above = sen !== null && sen > HOSPITALITY_LIMIT_SEN
  return (
    <AppShell role="staff" active="mydecl">
      <PageHead
        back={<Link className="back" to="/declarations">← My declarations</Link>}
        title="New declaration"
        sub="Declare before you accept or give, or within 5 working days if that wasn't possible."
      />
      <div className="row">
        <form className="card stack" style={{ flex: '999 1 480px', padding: 28, gap: 18 }} onSubmit={(e) => { e.preventDefault(); navigate({ to: '/declarations' }) }}>
          <fieldset style={{ border: 0, margin: 0, padding: 0 }}>
            <legend className="f" style={{ marginBottom: 8 }}>What is it?</legend>
            <div className="toolbar">
              <label className="choice"><input type="radio" name="type" /> Gift</label>
              <label className="choice"><input type="radio" name="type" defaultChecked /> Hospitality</label>
              <label className="choice"><input type="radio" name="type" /> Donation or sponsorship</label>
            </div>
          </fieldset>
          <fieldset style={{ border: 0, margin: 0, padding: 0 }}>
            <legend className="f" style={{ marginBottom: 8 }}>Did you give it or receive it?</legend>
            <div className="toolbar">
              <label className="choice"><input type="radio" name="dir" /> I gave it</label>
              <label className="choice"><input type="radio" name="dir" defaultChecked /> I received it</label>
            </div>
          </fieldset>
          <label className="f">Counterparty <span className="hint">The company or person on the other side</span><input className="i" defaultValue="Example Logistics Sdn Bhd" /></label>
          <label className="check" style={{ padding: '12px 14px', background: '#fff8e8', borderRadius: 8 }}>
            <input type="checkbox" checked={official} onChange={(e) => setOfficial(e.target.checked)} style={{ marginTop: 3 }} />
            <span><strong>A public official is involved</strong><br /><span className="hint">Government, regulator or state-owned company staff. Always needs compliance review.</span></span>
          </label>
          <div className="grid2">
            <label className="f">Date<input className="i" type="date" defaultValue="2026-11-28" /></label>
            <label className="f">Estimated value (RM)
              <input className="i" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} aria-invalid={sen === null} />
              {sen === null ? <span className="hint" style={{ color: '#8b1a1a' }}>Enter an amount like 480 or 480.00</span> : null}
            </label>
          </div>
          <label className="f">Description<textarea className="i" rows={3} defaultValue="Dinner at a restaurant in KL after the quarterly logistics review, for 4 people." /></label>
          <label className="f">Business reason<textarea className="i" rows={2} defaultValue="Relationship meeting after contract review. No tender open with this supplier." /></label>
          <label className="f">Receipt or photo <span className="hint">Optional</span><input className="i" type="file" /></label>
          <div className="toolbar" style={{ justifyContent: 'flex-end', borderTop: '1px solid #eef1f4', paddingTop: 18 }}>
            <Link className="btn2" to="/declarations">Cancel</Link>
            <button className="btn" type="submit" disabled={sen === null}>Submit declaration</button>
          </div>
        </form>
        <aside className="card stack callout amber" style={{ flex: '1 1 260px', display: 'flex', flexDirection: 'column', gap: 12, padding: '20px 24px' }} aria-live="polite">
          <h2 className="h2" style={{ fontSize: 15 }}>Limit check</h2>
          <div style={{ fontSize: 28, fontWeight: 700 }}>{sen === null ? '—' : rm(sen)}</div>
          <div style={{ fontSize: 14, lineHeight: 1.5 }}>
            {sen === null ? 'Enter a value to check it against the limit.'
              : official ? <>A public official is involved, so it goes to <strong>compliance</strong> for review, whatever the value.</>
              : above ? <>Above the <strong>{rm(HOSPITALITY_LIMIT_SEN)}</strong> limit for hospitality, so it goes to <strong>Daniel Tan</strong> (your manager) for approval.</>
              : <>Within the <strong>{rm(HOSPITALITY_LIMIT_SEN)}</strong> limit. It will be recorded as <strong>Noted</strong>, no approval needed.</>}
          </div>
          <div className="hint" style={{ lineHeight: 1.45 }}>The limit and policy version (Gifts, Hospitality and Donations Procedure v2.1) are saved with your declaration.</div>
        </aside>
      </div>
    </AppShell>
  )
}
