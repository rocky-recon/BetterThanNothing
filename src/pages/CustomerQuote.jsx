import { useEffect, useRef, useState } from 'react'
import BookDay from '../components/BookDay.jsx'
import Display from '../components/Display.jsx'
import { TextField } from '../components/Field.jsx'
import Paper from '../components/Paper.jsx'
import SkipLink from '../components/SkipLink.jsx'
import { saveCalendar } from '../lib/calendar.js'
import { approveQuote, viewQuote } from '../lib/customer-api.js'
import { dayList, longDate, readDay } from '../lib/dates.js'
import { isTyped } from '../lib/estimate.js'
import { formatCents } from '../lib/numbers.js'

const OFFLINE = 'That didn’t go through. Check your connection and try again.'

function Message({ title, children }) {
  return <section className="card"><h1 tabIndex={-1}>{title}</h1>{children}</section>
}

function Approve({ token, quote, onDone }) {
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const maker = quote.business_name

  const submit = async (event) => {
    event.preventDefault()
    const digits = code.replace(/\D/g, '')
    if (!name.trim()) return setProblem('Type your name.')
    if (digits.length !== 6) return setProblem('The code is 6 numbers.')
    setBusy(true)
    setProblem('')
    try {
      const result = await approveQuote(token, digits, name)
      if (result === 'wrong_code') setProblem(`That code isn’t right. Check it with ${maker}. After 5 wrong tries this quote locks.`)
      else await onDone(digits)
    } catch {
      setProblem(OFFLINE)
    }
    setBusy(false)
  }
  return (
    <form className="card no-print" onSubmit={submit} noValidate>
      <h2>Ready to go ahead?</h2>
      <p>
        Approving tells {maker} you want this work for {formatCents(quote.total_cents)}. You won’t be charged
        now, and this isn’t a contract.{quote.can_book && ' Next, you’ll pick your start day.'}
      </p>
      <TextField field={{ label: 'Your name', max: 80, autoComplete: 'name' }} value={name} onChange={setName} />
      <TextField
        field={{ label: `6-digit code from ${maker}`, max: 10, inputMode: 'numeric' }} value={code} onChange={setCode}
      />
      <p className="problem" role="alert">{problem}</p>
      <button className="button wide" disabled={busy}>{busy ? 'Sending…' : 'Approve this quote'}</button>
      <p className="hint">No code, or have a question? Ask {maker}{quote.contact && `: ${quote.contact}`}</p>
    </form>
  )
}

export default function CustomerQuote({ token }) {
  const [quote, setQuote] = useState(null)
  const [failed, setFailed] = useState(false)
  const [code, setCode] = useState('') // only in memory, never saved
  const main = useRef(null)
  const status = quote?.status
  const booked = quote?.booked_days ?? []
  const isBooked = booked.length > 0

  const load = async () => {
    try {
      setQuote(await viewQuote(token))
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }
  useEffect(() => {
    let current = true
    viewQuote(token).then((q) => current && setQuote(q), () => current && setFailed(true))
    return () => { current = false }
  }, [token])
  useEffect(() => {
    document.title = 'Your quote'
    main.current?.querySelector('h1')?.focus()
  }, [status, failed, isBooked])

  const callMaker = quote?.business_name && (
    <p>Please contact <strong>{quote.business_name}</strong>{quote.contact && `: ${quote.contact}`}</p>
  )
  const readable = status === 'open' || status === 'approved'
  return (
    <>
      <SkipLink />
      <header className="top no-print">
        <div className="wrap top-row"><span className="brand">Better Than Nothing</span><Display /></div>
      </header>
      <main ref={main} className="wrap" tabIndex={-1}>
        {!quote && !failed && <p className="loading" role="status">Getting your quote…</p>}
        {failed && (
          <Message title="We couldn’t load your quote">
            <p>{OFFLINE}</p>
            <button type="button" className="button" onClick={load}>Try again</button>
          </Message>
        )}
        {!failed && status === 'not_found' && (
          <Message title="This link doesn’t work">
            <p>Part of it may be missing. Open it again from the message your contractor sent, or ask them for a new one.</p>
          </Message>
        )}
        {!failed && status === 'cancelled' && <Message title="This quote was replaced or canceled">{callMaker}</Message>}
        {!failed && status === 'expired' && <Message title="This quote has expired">{callMaker}</Message>}
        {!failed && status === 'locked' && (
          <Message title="This quote is locked"><p>There were too many wrong codes.</p>{callMaker}</Message>
        )}
        {!failed && status === 'approved' && (
          <section className="card good no-print">
            <h1 tabIndex={-1}>{isBooked ? 'You’re booked' : quote.can_book ? 'Approved. Now pick a day' : 'You’re all set'}</h1>
            {isBooked && <p className="booked"><strong>{dayList(booked)}</strong></p>}
            <p>
              {quote.approved_name} approved this quote on {longDate(new Date(quote.approved_at))}.{' '}
              {(isBooked || quote.can_book)
                ? quote.deposit_cents > 0 && `${quote.business_name} will contact you about the deposit.`
                : `${quote.business_name} will contact you to pick a day${quote.deposit_cents > 0 ? ' and arrange the deposit' : ''}.`}
            </p>
            {isBooked && (
              <button
                type="button" className="button secondary"
                onClick={() => saveCalendar({ id: 'painting', days: booked, title: `${isTyped(quote.work) ? 'Work' : 'Painting'} by ${quote.business_name}`, place: quote.customer_address })}
              >Add to my calendar</button>
            )}
            {quote.contact && <p>{isBooked ? 'Need a different day?' : 'Questions?'} {quote.contact}</p>}
          </section>
        )}
        {!failed && status === 'approved' && !isBooked && quote.can_book && (
          <BookDay token={token} quote={quote} knownCode={code} onDone={load} />
        )}
        {!failed && status === 'open' && (
          <div className="stack no-print">
            <h1 tabIndex={-1}>Your quote from {quote.business_name}</h1>
            <p className="lead">Read it over, then approve it at the bottom.</p>
          </div>
        )}
        {!failed && readable && (
          <Paper
            business={quote.business_name} contact={quote.contact} license={quote.license}
            date={new Date(quote.sent_at)} goodUntil={readDay(quote.good_until)}
            customer={quote.customer_name} address={quote.customer_address} lines={quote.work} notes={quote.notes}
            totalCents={quote.total_cents} depositCents={quote.deposit_cents}
          />
        )}
        {!failed && status === 'open' && <Approve token={token} quote={quote} onDone={(used) => { setCode(used); return load() }} />}
        {!failed && readable && (
          <button type="button" className="quiet no-print" onClick={() => window.print()}>Print or save a copy</button>
        )}
      </main>
    </>
  )
}
