import { Link, createFileRoute } from '@tanstack/react-router'
import { useState, type FormEvent } from 'react'
import { AppShell, PageHead } from '../../components/ui'
import { routeFor, type DeclarationType } from '../../lib/declaration-route'
import { formatRinggit, parseRinggit } from '../../lib/money'
import { shellRoleFor } from '../../lib/roles'
import { getDeclarationFormFn } from '../../server/declarations.functions'

// Everyone signed in may declare. The limits, manager and procedure version come from the server;
// the server works out the route again on submit, so this preview is a convenience only.
export const Route = createFileRoute('/declarations/new')({
  loader: () => getDeclarationFormFn(),
  component: NewDeclaration,
})

type Issue = { path: string; message: string }
type Submitted = { reference: string; status: 'noted' | 'pending'; steps: string[]; lineManagerName: string | null; emailed: boolean }

const TYPE_LABEL: Record<DeclarationType, string> = { gift: 'gifts', hospitality: 'hospitality (per person)', donation: 'donations' }

function NewDeclaration() {
  const form = Route.useLoaderData()
  const { viewer } = Route.useRouteContext()
  const [type, setType] = useState<DeclarationType>('hospitality')
  const [value, setValue] = useState('')
  const [official, setOfficial] = useState(false)
  const [people, setPeople] = useState('1')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ text: string; issues: Issue[] } | null>(null)
  const [done, setDone] = useState<Submitted | null>(null)
  const [formKey, setFormKey] = useState(0)

  const sen = value.trim() ? parseRinggit(value) : null
  const headcount = type === 'hospitality' && /^\d{1,4}$/.test(people.trim()) && Number(people) >= 1 ? Number(people) : null
  const preview =
    sen && (type !== 'hospitality' || headcount)
      ? routeFor({ type, valueSen: sen, publicOfficial: official, hasManager: !!form.managerName, headcount }, form.limits)
      : null
  // Shown only; the route is decided by limit × headcount, without rounding.
  const perPersonSen = sen && headcount && headcount > 1 ? Math.round(sen / headcount) : null

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    let result: { ok: boolean; error?: string; issues?: Issue[] } & Partial<Submitted>
    try {
      const res = await fetch('/api/declarations/submit', { method: 'POST', body: new FormData(e.currentTarget) })
      result = await res.json()
    } catch {
      result = { ok: false, error: 'The declaration did not reach the server. Check your connection and try again.' }
    }
    setBusy(false)
    if (!result.ok) {
      setError({ text: result.error ?? 'Something went wrong.', issues: result.issues ?? [] })
      return
    }
    setDone(result as Submitted)
    setValue('')
    setOfficial(false)
    setPeople('1')
    setFormKey((k) => k + 1)
    window.scrollTo({ top: 0 })
  }

  return (
    <AppShell role={shellRoleFor(viewer?.roles)} active="mydecl">
      <PageHead
        back={<Link className="back" to="/declarations">← My declarations</Link>}
        title="New declaration"
        sub="Declare before you accept or give, or within 5 working days if that wasn't possible."
      />
      {done ? (
        <div className="callout blue" role="status">
          <div>
            <strong>Declaration {done.reference} recorded.</strong>{' '}
            {done.status === 'noted' ? 'It is within the limit, so it is noted; no approval is needed.' : <>It goes to {describeSteps(done.steps, done.lineManagerName)}.{done.emailed ? ' They have been emailed.' : ''}</>}
          </div>
        </div>
      ) : null}
      {!form.policy ? (
        <div className="callout amber" role="alert">
          Declarations can't be recorded yet: compliance hasn't published the gifts, hospitality and donations procedure. Please tell your compliance officer.
        </div>
      ) : null}
      {error ? (
        <div className="callout red" role="alert">
          <div>
            {error.text}
            {error.issues.length ? <ul style={{ margin: '6px 0 0' }}>{error.issues.map((i) => <li key={i.path + i.message}>{i.message}</li>)}</ul> : null}
          </div>
        </div>
      ) : null}
      <div className="row">
        <form key={formKey} className="card stack" style={{ flex: '999 1 480px', padding: 28, gap: 18 }} onSubmit={onSubmit}>
          <fieldset style={{ border: 0, margin: 0, padding: 0 }}>
            <legend className="f" style={{ marginBottom: 8 }}>What is it?</legend>
            <div className="toolbar">
              {(['gift', 'hospitality', 'donation'] as const).map((t) => (
                <label key={t} className="choice">
                  <input type="radio" name="type" value={t} checked={type === t} onChange={() => setType(t)} /> {t === 'gift' ? 'Gift' : t === 'hospitality' ? 'Hospitality' : 'Donation or sponsorship'}
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset style={{ border: 0, margin: 0, padding: 0 }}>
            <legend className="f" style={{ marginBottom: 8 }}>Did you give it or receive it?</legend>
            <div className="toolbar">
              <label className="choice"><input type="radio" name="direction" value="given" required /> I gave it</label>
              <label className="choice"><input type="radio" name="direction" value="received" required /> I received it</label>
            </div>
          </fieldset>
          <label className="f">Counterparty <span className="hint">The company or person on the other side</span><input className="i" name="counterparty" required maxLength={200} /></label>
          <label className="check" style={{ padding: '12px 14px', background: '#fff8e8', borderRadius: 8 }}>
            <input type="checkbox" name="publicOfficial" checked={official} onChange={(e) => setOfficial(e.target.checked)} style={{ marginTop: 3 }} />
            <span><strong>A public official is involved</strong><br /><span className="hint">Government, regulator or state-owned company staff. Always needs compliance review.</span></span>
          </label>
          <div className="grid2">
            <label className="f">Date<input className="i" type="date" name="occurredOn" required defaultValue={form.today} /></label>
            <label className="f">Estimated value (RM)
              <input className="i" name="value" inputMode="decimal" required value={value} onChange={(e) => setValue(e.target.value)} aria-invalid={value.trim() !== '' && !sen} />
              {value.trim() && !sen ? <span className="hint" style={{ color: '#8b1a1a' }}>Enter an amount like 480 or 480.00</span> : null}
            </label>
          </div>
          {type === 'hospitality' ? (
            <div className="grid2">
              <label className="f">Number of people <span className="hint">Everyone at the occasion, including you</span>
                <input className="i" name="headcount" inputMode="numeric" required value={people} onChange={(e) => setPeople(e.target.value)} aria-invalid={people.trim() !== '' && !headcount} />
                {people.trim() && !headcount ? <span className="hint" style={{ color: '#8b1a1a' }}>Enter a whole number, 1 or more</span> : null}
              </label>
              <label className="f">Who attended <span className="hint">Names, or the companies and how many from each</span>
                <textarea className="i" name="attendees" rows={2} required maxLength={1000} />
              </label>
            </div>
          ) : null}
          <label className="f">Description<textarea className="i" name="description" rows={3} required maxLength={2000} /></label>
          <label className="f">Business reason<textarea className="i" name="businessReason" rows={2} required maxLength={1000} /></label>
          <label className="f">Receipt or photo <span className="hint">Optional. PDF, JPEG or PNG, up to 4 MB.</span><input className="i" type="file" name="receipt" accept="application/pdf,image/jpeg,image/png" /></label>
          <div className="toolbar" style={{ justifyContent: 'flex-end', borderTop: '1px solid #eef1f4', paddingTop: 18 }}>
            <Link className="btn2" to="/declarations">Cancel</Link>
            <button className="btn" type="submit" disabled={busy || !form.policy}>{busy ? 'Submitting…' : 'Submit declaration'}</button>
          </div>
        </form>
        <aside className="card stack callout amber" style={{ flex: '1 1 260px', display: 'flex', flexDirection: 'column', gap: 12, padding: '20px 24px' }} aria-live="polite">
          <h2 className="h2" style={{ fontSize: 15 }}>Limit check</h2>
          <div style={{ fontSize: 28, fontWeight: 700 }}>{sen ? formatRinggit(sen) : '—'}</div>
          {perPersonSen ? <div style={{ fontSize: 14, marginTop: -8 }}>{formatRinggit(perPersonSen)} per person, {headcount} people</div> : null}
          <div style={{ fontSize: 14, lineHeight: 1.5 }}>
            {!preview ? (sen && type === 'hospitality' ? 'Enter the number of people to check it against the limit.' : 'Enter a value to check it against the limit.')
              : preview.status === 'noted' ? <>Within the <strong>{formatRinggit(preview.limitSen!)}</strong> limit for {TYPE_LABEL[type]}. It will be recorded as <strong>Noted</strong>, no approval needed.</>
              : <>
                  {type === 'donation' ? 'Donations and sponsorships always need approval. ' : official ? 'A public official is involved. ' : <>Above the <strong>{formatRinggit(preview.limitSen!)}</strong> limit for {TYPE_LABEL[type]}. </>}
                  It goes to <strong>{describeSteps(preview.steps, form.managerName)}</strong>.
                </>}
          </div>
          {form.policy ? <div className="hint" style={{ lineHeight: 1.45 }}>The limit and policy version ({form.policy.title} v{form.policy.versionNo}) are saved with your declaration.</div> : null}
        </aside>
      </div>
    </AppShell>
  )
}

function describeSteps(steps: string[], managerName: string | null) {
  const names = steps.map((s) => (s === 'line_manager' ? `${managerName ?? 'your line manager'} (your manager)` : s === 'compliance' ? 'compliance' : 'top management'))
  return names.length <= 1 ? names[0] ?? '' : `${names.slice(0, -1).join(', ')}, then ${names[names.length - 1]}`
}
