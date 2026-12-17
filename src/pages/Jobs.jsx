import { useEffect, useState } from 'react'
import { listJobs } from '../lib/api.js'
import { shortDate } from '../lib/dates.js'
import { formatCents } from '../lib/numbers.js'

const STATUS = {
  draft: 'Draft', sent: 'Waiting for approval', approved: 'Approved', expired: 'Expired', locked: 'Locked: too many wrong codes',
}

export default function Jobs({ onOpen, onNew, unsavedJob, onKeep, onDiscard, onSignOut }) {
  const [jobs, setJobs] = useState(null)
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let current = true
    listJobs().then((rows) => current && setJobs(rows), (error) => current && setProblem(error.message))
    return () => { current = false }
  }, [])
  const go = (action) => async () => {
    setBusy(true)
    setProblem('')
    try {
      await action()
    } catch (error) {
      setProblem(error.message)
      setBusy(false)
    }
  }
  return (
    <>
      <h1 tabIndex={-1}>My jobs</h1>
      <button type="button" className="button wide" disabled={busy} onClick={go(onNew)}>New quote</button>
      <p className="problem" role="alert">{problem}</p>
      {unsavedJob && (
        <section className="notice">
          <h2>You started a quote before signing in</h2>
          <p>{unsavedJob.customer.name || 'No customer name yet'}. Want to keep it in your jobs?</p>
          <div className="actions">
            <button type="button" className="quiet" disabled={busy} onClick={go(onKeep)}>Keep it</button>
            <button type="button" className="quiet" disabled={busy} onClick={onDiscard}>Throw it away</button>
          </div>
        </section>
      )}
      {!jobs && !problem && <p role="status">Loading your jobs…</p>}
      {jobs?.length === 0 && <p className="lead">No jobs yet. Your first quote will show up here.</p>}
      {jobs?.length > 0 && (
        <ul className="jobs">
          {jobs.map((job) => (
            <li key={job.id}>
              <button type="button" disabled={busy} onClick={go(() => onOpen(job.id))}>
                <strong>{job.customer_name.trim() || 'No customer name yet'}</strong>
                {job.customer_address && <span>{job.customer_address}</span>}
                <span className={`status ${job.status}`}>
                  {STATUS[job.status]}{job.total_cents !== null && `, ${formatCents(job.total_cents)}`}
                  {job.status === 'approved' && (job.booked_days.length ? `, starts ${shortDate(job.booked_days[0])}` : ', needs a start day')}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <button type="button" className="quiet" onClick={onSignOut}>Sign out</button>
    </>
  )
}
