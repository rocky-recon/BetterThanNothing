import { useEffect, useState } from 'react'
import DaysOff from '../components/DaysOff.jsx'
import { SelectField } from '../components/Field.jsx'
import PickDay from '../components/PickDay.jsx'
import { getHolidays, getRegions, listJobs, myOpenDays, setStartDay } from '../lib/api.js'
import { saveCalendar } from '../lib/calendar.js'
import { addDays, dayKey, dayList, shortDate } from '../lib/dates.js'

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const weekday = (day) => new Date(`${day}T00:00:00Z`).getUTCDay()
const customerOf = (job) => job.customer_name.trim() || 'Customer'
const withItem = (list, item, add) => (add ? [...new Set([...list, item])].sort() : list.filter((x) => x !== item))

function Booking({ job, closed, onMoved }) {
  const [starts, setStarts] = useState(null)
  const [day, setDay] = useState('')
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const booked = job.booked_days
  const clash = booked.filter(closed)

  const run = async (action) => {
    setBusy(true)
    setProblem('')
    try {
      await action()
    } catch (error) {
      setProblem(error.message)
    }
    setBusy(false)
  }
  const look = async () => { setDay(''); setStarts(await myOpenDays(job.quote_id)) }
  const save = (next) => run(async () => {
    if (!(await setStartDay(job.quote_id, next))) {
      await look()
      setProblem('That day was just taken. Pick another.')
      return
    }
    setStarts(null)
    await onMoved()
  })
  const clear = () => {
    if (window.confirm(`Take ${customerOf(job)} off the schedule? If customer booking is on, they can pick a new day from their link.`)) save(null)
  }

  return (
    <li>
      <h3>{customerOf(job)}</h3>
      <p>{booked.length ? dayList(booked) : `Takes ${job.work_days} work ${job.work_days === 1 ? 'day' : 'days'}`}</p>
      {job.customer_address && <p className="hint">{job.customer_address}</p>}
      {clash.length > 0 && (
        <p className="notice">You’re off on {clash.map(shortDate).join(', ')}, but this job is still booked. Move it or plan to work.</p>
      )}
      <p className="problem" role="alert">{problem}</p>
      {starts ? (
        <>
          {starts.length > 0
            ? <PickDay starts={starts} value={day} onChange={setDay} label="Start on" />
            : <p>You have no open days in the next 90 days. Check your working days and days off.</p>}
          <div className="actions">
            {starts.length > 0 && <button type="button" className="button" disabled={busy || !day} onClick={() => save(day)}>Save this day</button>}
            <button type="button" className="quiet" onClick={() => setStarts(null)}>Never mind</button>
            {booked.length > 0 && <button type="button" className="quiet" disabled={busy} onClick={clear}>Take it off the schedule</button>}
          </div>
          <p className="hint">Let your customer know. We don’t send them a message.</p>
        </>
      ) : (
        <div className="actions">
          <button type="button" className="quiet" disabled={busy} onClick={() => run(look)}>{booked.length ? 'Change the day' : 'Pick a day'}</button>
          {booked.length > 0 && (
            <button
              type="button" className="quiet"
              onClick={() => saveCalendar({ id: job.quote_id, days: booked, title: `Paint: ${customerOf(job)}`, place: job.customer_address })}
            >Add to my calendar</button>
          )}
        </div>
      )}
    </li>
  )
}

export default function Schedule({ schedule, setSchedule }) {
  const [jobs, setJobs] = useState(null)
  const [regions, setRegions] = useState(null)
  const [holidays, setHolidays] = useState([])
  const [problem, setProblem] = useState('')
  const [today] = useState(() => dayKey(new Date()))
  const { on, region, workdays, daysOff, daysOpen } = schedule

  useEffect(() => {
    let current = true
    Promise.all([listJobs(), getRegions()]).then(([rows, places]) => {
      if (!current) return
      setJobs(rows)
      setRegions(places)
    }, (error) => current && setProblem(error.message))
    return () => { current = false }
  }, [])
  useEffect(() => {
    if (!region) return undefined
    let current = true
    getHolidays(region, today, dayKey(addDays(new Date(), 365)))
      .then((rows) => current && setHolidays(rows), (error) => current && setProblem(error.message))
    return () => { current = false }
  }, [region, today])

  const reload = async () => setJobs(await listJobs())
  const change = (changes) => setSchedule((old) => ({ ...old, ...changes }))
  const shown = region ? holidays.filter((h) => workdays.includes(weekday(h.day))) : []
  const closed = (day) => daysOff.includes(day) || !workdays.includes(weekday(day))
    || (holidays.some((h) => h.day === day) && !daysOpen.includes(day))

  const approved = (jobs ?? []).filter((job) => job.status === 'approved')
  const needsDay = approved.filter((job) => job.booked_days.length === 0)
  const coming = approved.filter((job) => job.booked_days.at(-1) >= today)
    .sort((a, b) => (a.booked_days[0] < b.booked_days[0] ? -1 : 1))
  const list = (rows) => (
    <ul className="bookings">{rows.map((job) => <Booking key={job.id} job={job} closed={closed} onMoved={reload} />)}</ul>
  )

  return (
    <>
      <h1 tabIndex={-1}>Schedule</h1>
      <p className="problem" role="alert">{problem}</p>
      {!jobs && !problem && <p role="status">Loading your schedule…</p>}
      {needsDay.length > 0 && <section className="card good"><h2>Needs a start day</h2>{list(needsDay)}</section>}
      {jobs && (
        <section className="card">
          <h2>Coming up</h2>
          {coming.length ? list(coming) : <p>Nothing booked yet. Approved jobs show up here.</p>}
        </section>
      )}
      {regions && (
        <section className="card">
          <h2>When you work</h2>
          <SelectField
            label="Your state" value={region}
            options={{ '': 'Choose one', ...Object.fromEntries(regions.map((r) => [r.code, r.name])) }}
            onChange={(code) => { setHolidays([]); change({ region: code, on: on && code !== '' }) }}
          />
          <fieldset>
            <legend>Working days</legend>
            <div className="checks">
              {[1, 2, 3, 4, 5, 6, 0].map((n) => (
                <label className="check" key={n}>
                  <input type="checkbox" checked={workdays.includes(n)} onChange={(e) => change({ workdays: withItem(workdays, n, e.target.checked) })} />
                  {WEEKDAYS[n]}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="check">
            <input type="checkbox" checked={on} disabled={!region} onChange={(e) => change({ on: e.target.checked })} />
            Let customers pick their start day
          </label>
          <p className="hint">
            {region
              ? 'After approving a quote, your customer picks from your open days, from tomorrow to 90 days out. You get one job per day.'
              : 'Choose your state first, so we know your holidays.'}
          </p>
          {on && workdays.length === 0 && <p className="notice">Tick at least one working day, or customers won’t see any open days.</p>}
        </section>
      )}
      {shown.length > 0 && (
        <details className="card">
          <summary>Holidays off: {shown.filter((h) => !daysOpen.includes(h.day)).length} in the next year</summary>
          <p className="hint">Untick any you work. If one is missing, add it under Days off.</p>
          {shown.map((h) => (
            <label className="check" key={h.day}>
              <input type="checkbox" checked={!daysOpen.includes(h.day)} onChange={(e) => change({ daysOpen: withItem(daysOpen, h.day, !e.target.checked) })} />
              <span>{h.name} <span className="hint">{shortDate(h.day)}</span></span>
            </label>
          ))}
        </details>
      )}
      {regions && <DaysOff days={daysOff.filter((day) => day >= today)} today={today} onChange={(days) => change({ daysOff: days })} />}
    </>
  )
}
