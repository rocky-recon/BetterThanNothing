import { useId, useState } from 'react'
import { dayList, weekdayDate } from '../lib/dates.js'

const PAGE = 6

/** A short list of open days. `starts` holds, for each possible start, every day the work takes. */
export default function PickDay({ starts, value, onChange, label }) {
  const id = useId()
  const [count, setCount] = useState(PAGE)
  return (
    <>
      <fieldset className="days">
        <legend>{label}</legend>
        {starts.slice(0, count).map((days) => (
          <label key={days[0]}>
            <input type="radio" name={id} checked={value === days[0]} onChange={() => onChange(days[0])} />
            <span>
              <strong>{weekdayDate(days[0])}</strong>
              {days.length > 1 && <span className="hint">{dayList(days)}</span>}
            </span>
          </label>
        ))}
      </fieldset>
      {count < starts.length && (
        <button type="button" className="quiet" onClick={() => setCount(count + PAGE)}>Show later days</button>
      )}
    </>
  )
}
