import { useEffect, useState } from 'react'
import { listRecords } from '../lib/api.js'
import { dayList, longDate, readDay } from '../lib/dates.js'
import { formatCents } from '../lib/numbers.js'
import { HOME_AGES } from '../lib/storage.js'
import { STATUS } from '../lib/status.js'

const when = (stamp) => longDate(new Date(stamp))
const line = ({ title, work, size }) => [title && `${title}:`, work, size].filter(Boolean).join(' ')

/** One fact. Blank facts are left out, so each card shows only what was saved. */
const Fact = ({ label, children }) => (children ? <div><dt>{label}</dt><dd>{children}</dd></div> : null)

function Record({ record, busy, onOpen }) {
  const typed = record.kind === 'typed'
  const sentOther = record.sent_name !== null
    && (record.sent_name !== record.customer_name || record.sent_address !== record.customer_address)
  return (
    <li className="card">
      <h2>{record.customer_name.trim() || 'No customer name yet'}</h2>
      <dl className="record">
        <Fact label="Address">{record.customer_address}</Fact>
        <Fact label="Status">{STATUS[record.status]}</Fact>
        <Fact label="Estimate">{typed ? 'Typed in your own words' : `Measured, ${record.rooms.length} ${record.rooms.length === 1 ? 'room' : 'rooms'}`}</Fact>
        <Fact label="Home built">{record.home_age && HOME_AGES[record.home_age]}</Fact>
        {record.quote_id ? (
          <>
            <Fact label="Quote">
              {formatCents(record.total_cents)}{record.deposit_cents > 0 && `, ${formatCents(record.deposit_cents)} deposit`}
            </Fact>
            <Fact label="Sent">{when(record.sent_at)}, good until {longDate(readDay(record.good_until))}</Fact>
            {sentOther && <Fact label="The quote went out to">{[record.sent_name, record.sent_address].filter(Boolean).join(', ')}</Fact>}
            <Fact label="The work">
              {record.work.length > 0 && <ul>{record.work.map((item, i) => <li key={i}>{line(item)}</li>)}</ul>}
            </Fact>
            <Fact label="Approved">{record.approved_at && `${when(record.approved_at)} by ${record.approved_name}`}</Fact>
            <Fact label="Work days">{record.booked_days.length > 0 && dayList(record.booked_days)}</Fact>
          </>
        ) : (
          <>
            <Fact label="The work">{typed && record.typed_work.trim()}</Fact>
            <Fact label="Your price">{typed && record.typed_price.trim() && `$${record.typed_price.trim()}`}</Fact>
          </>
        )}
        <Fact label="Notes">{!typed && record.notes.trim()}</Fact>
        <Fact label="Started">{when(record.created_at)}</Fact>
        <Fact label="Last changed">{when(record.updated_at)}</Fact>
      </dl>
      <button type="button" className="button secondary" disabled={busy} onClick={onOpen}>Open this job</button>
    </li>
  )
}

/** Everything saved about each job, read straight from the database, in one place. */
export default function Records({ onOpen }) {
  const [records, setRecords] = useState(null)
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let current = true
    listRecords().then((rows) => current && setRecords(rows), (error) => current && setProblem(error.message))
    return () => { current = false }
  }, [])
  const open = async (id) => {
    setBusy(true)
    setProblem('')
    try {
      await onOpen(id)
    } catch (error) {
      setProblem(error.message)
      setBusy(false)
    }
  }
  return (
    <>
      <h1 tabIndex={-1}>My records</h1>
      <p className="lead">Everything saved about your jobs, in one place. Only you can see this.</p>
      <p className="problem" role="alert">{problem}</p>
      {!records && !problem && <p role="status">Loading your records…</p>}
      {records?.length === 0 && <p>No jobs yet.</p>}
      {records?.length > 0 && (
        <ul className="records">
          {records.map((record) => (
            <Record key={record.id} record={record} busy={busy} onOpen={() => open(record.id)} />
          ))}
        </ul>
      )}
      <a className="quiet" href="#jobs">Back to my jobs</a>
    </>
  )
}
