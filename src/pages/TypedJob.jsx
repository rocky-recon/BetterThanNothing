import { useId } from 'react'
import { NumberField, TextField } from '../components/Field.jsx'
import { CUSTOMER_FIELDS } from '../lib/storage.js'
import { TEMPLATE, TYPED_PRICE, TYPED_WORK_MAX, savedWhere, termsText } from '../lib/typed.js'

/** An estimate in the contractor's own words: who it's for, the work, and the price. */
export default function TypedJob({ job, setJob, price, signedIn, onClear }) {
  const workId = useId()
  const change = (changes) => setJob((old) => ({ ...old, ...changes }))
  return (
    <>
      <section className="card">
        {Object.entries(CUSTOMER_FIELDS).map(([key, field]) => (
          <TextField
            key={key} field={field} value={job.customer[key]}
            onChange={(v) => change({ customer: { ...job.customer, [key]: v } })}
          />
        ))}
        <div className="field">
          <label htmlFor={workId}>The work</label>
          <textarea
            id={workId} rows={12} maxLength={TYPED_WORK_MAX} value={job.typedWork} aria-describedby={`${workId}-hint`}
            onChange={(e) => change({ typedWork: e.target.value })}
          />
          <p className="hint" id={`${workId}-hint`}>Your customer reads this exactly as you type it.</p>
        </div>
        {!job.typedWork.trim() && (
          <button
            type="button" className="button secondary"
            onClick={() => { change({ typedWork: TEMPLATE }); document.getElementById(workId).focus() }}
          >Start from a template</button>
        )}
        <NumberField field={TYPED_PRICE} value={job.typedPrice} onChange={(v) => change({ typedPrice: v })} />
        {price.ok && <p className="hint">{termsText(price)} <a href="#rates">Change this under More settings</a></p>}
      </section>
      <p className="hint">
        Homes built before 1978 may have lead paint. Federal rules usually require a lead-safe certified contractor
        for paid work that disturbs it.
      </p>
      <p className="hint">{savedWhere(signedIn)}</p>
      <button type="button" className="quiet" onClick={onClear}>{signedIn ? 'Delete this job' : 'Clear and start a new job'}</button>
    </>
  )
}
