import { useId, useState } from 'react'
import { addDays, dayKey, readDay, shortDate } from '../lib/dates.js'
import { MAX_DAYS_OFF } from '../lib/storage.js'

const MOST_AT_ONCE = 60

function DateField({ label, value, min, onChange }) {
  const id = useId()
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="date" min={min} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  )
}

/** `days` are the days off still to come. Past ones drop away on the next change. */
export default function DaysOff({ days, today, onChange }) {
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [problem, setProblem] = useState('')

  const add = (event) => {
    event.preventDefault()
    const last = to || from
    if (!from) return setProblem('Pick the first day off.')
    if (from < today) return setProblem('That day has already passed.')
    if (last < from) return setProblem('The last day is before the first day.')
    const range = [from]
    while (range.at(-1) < last && range.length <= MOST_AT_ONCE) range.push(dayKey(addDays(readDay(from), range.length)))
    if (range.length > MOST_AT_ONCE) return setProblem(`Add up to ${MOST_AT_ONCE} days at a time.`)
    const all = [...new Set([...days, ...range])].sort()
    if (all.length > MAX_DAYS_OFF) return setProblem('That’s too many days off. Remove some first.')
    onChange(all)
    setFrom('')
    setTo('')
    setProblem('')
  }
  return (
    <form className="card" onSubmit={add} noValidate>
      <h2>Days off</h2>
      <DateField label="First day off" value={from} min={today} onChange={setFrom} />
      <DateField label="Last day off, if more than one" value={to} min={from || today} onChange={setTo} />
      <p className="problem" role="alert">{problem}</p>
      <button className="button secondary">Add days off</button>
      {days.length > 0 && (
        <ul className="plain">
          {days.map((day) => (
            <li key={day}>
              <span>{shortDate(day)}</span>
              <button type="button" className="quiet" aria-label={`Remove ${shortDate(day)}`} onClick={() => onChange(days.filter((d) => d !== day))}>Remove</button>
            </li>
          ))}
        </ul>
      )}
    </form>
  )
}
