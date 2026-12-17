import { useEffect, useState } from 'react'
import { bookDay, openDays } from '../lib/customer-api.js'
import { TextField } from './Field.jsx'
import PickDay from './PickDay.jsx'

const OFFLINE = 'That didn’t go through. Check your connection and try again.'

/** The customer picks a start day. `knownCode` is the code they just approved with, so they don't type it twice. */
export default function BookDay({ token, quote, knownCode, onDone }) {
  const [starts, setStarts] = useState(null)
  const [day, setDay] = useState('')
  const [typed, setTyped] = useState('')
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const maker = quote.business_name
  const ask = `Ask ${maker}${quote.contact && `: ${quote.contact}`}`

  const look = async () => {
    try {
      setStarts(await openDays(token))
      setProblem('')
    } catch {
      setProblem(OFFLINE)
    }
  }
  useEffect(() => {
    let current = true
    openDays(token).then((list) => current && setStarts(list), () => current && setProblem(OFFLINE))
    return () => { current = false }
  }, [token])

  const submit = async (event) => {
    event.preventDefault()
    const digits = knownCode || typed.replace(/\D/g, '')
    if (!day) return setProblem('Pick a day first.')
    if (digits.length !== 6) return setProblem('The code is 6 numbers.')
    setBusy(true)
    setProblem('')
    try {
      const result = await bookDay(token, digits, day)
      if (result === 'wrong_code') setProblem(`That code isn’t right. Check it with ${maker}.`)
      else if (result === 'locked') setProblem(`There were too many wrong codes. ${maker} can book the day for you.`)
      else if (result === 'taken') {
        setDay('')
        await look()
        setProblem('Someone just took that day. Please pick another.')
      } else await onDone()
    } catch {
      setProblem(OFFLINE)
    }
    setBusy(false)
  }
  return (
    <form className="card no-print" onSubmit={submit} noValidate>
      <h2>Pick your start day</h2>
      <p>The work takes about {quote.work_days} work {quote.work_days === 1 ? 'day' : 'days'}.</p>
      {!starts && !problem && <p role="status">Finding open days…</p>}
      {!starts && problem && <button type="button" className="button secondary" onClick={look}>Try again</button>}
      {starts?.length === 0 && <p>There are no open days right now. {ask}</p>}
      {starts?.length > 0 && (
        <>
          <PickDay starts={starts} value={day} onChange={setDay} label="Open days" />
          {!knownCode && (
            <TextField field={{ label: `6-digit code from ${maker}`, max: 10, inputMode: 'numeric' }} value={typed} onChange={setTyped} />
          )}
        </>
      )}
      <p className="problem" role="alert">{problem}</p>
      {starts?.length > 0 && (
        <>
          <button className="button wide" disabled={busy}>{busy ? 'Booking…' : 'Book this day'}</button>
          <p className="hint">None of these work? {ask}</p>
        </>
      )}
    </form>
  )
}
