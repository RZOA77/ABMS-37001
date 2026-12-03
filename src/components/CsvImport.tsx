import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { Badge } from './ui'

type Row = { cells: string[]; ok: boolean; why?: string }

// Shared preview-then-confirm CSV import. In the real app the file is parsed and validated on the server with Zod.
export function CsvImport({ columns, rows, done, back }: { columns: string; rows: Row[]; done: string; back: string }) {
  const [step, setStep] = useState<'pick' | 'preview' | 'done'>('pick')
  const good = rows.filter((r) => r.ok).length
  if (step === 'done') return <div className="callout blue">{done} <Link to={back as '/'}>Back to the list</Link></div>
  if (step === 'pick') {
    return (
      <section className="card stack" style={{ padding: 28 }}>
        <label className="f">CSV file <span className="hint">Columns: {columns}. Up to 1,000 rows.</span><input className="i" type="file" accept=".csv,text/csv" onChange={() => setStep('preview')} /></label>
        <div className="toolbar"><button className="btn" type="button" onClick={() => setStep('preview')}>Use sample file</button><a href="#" onClick={(e) => e.preventDefault()}>Download template</a></div>
      </section>
    )
  }
  return (
    <>
      <div className="callout amber">{good} rows ready. {rows.length - good} will be skipped. Fix them in the file and import again if you need them.</div>
      <section className="card flush">
        <div className="scroll">
          <table className="t">
            <thead><tr><th>Row</th>{columns.split(', ').map((c) => <th key={c}>{c}</th>)}<th>Result</th></tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}><td className="m">{i + 2}</td>{r.cells.map((c, j) => <td key={j}>{c}</td>)}<td>{r.ok ? <Badge tone="ok">Ready</Badge> : <><Badge tone="no">Skipped</Badge><div className="m small">{r.why}</div></>}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <div className="toolbar"><button className="btn" type="button" onClick={() => setStep('done')}>Import {good} rows</button><button className="btn2" type="button" onClick={() => setStep('pick')}>Choose another file</button></div>
    </>
  )
}
