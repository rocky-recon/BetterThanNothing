import { useEffect, useRef, useState } from 'react'
import Display from '../components/Display.jsx'
import { TextField } from '../components/Field.jsx'
import Paper from '../components/Paper.jsx'
import SkipLink from '../components/SkipLink.jsx'
import { approveQuote, viewQuote } from '../lib/customer-api.js'
import { longDate, readDay } from '../lib/dates.js'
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
      else await onDone()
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
        now, and this isn’t a contract.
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
  const main = useRef(null)
  const status = quote?.status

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
    document.title = 'Your painting quote'
    main.current?.querySelector('h1')?.focus()
  }, [status, failed])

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
            <h1 tabIndex={-1}>You’re all set</h1>
            <p>
              {quote.approved_name} approved this quote on {longDate(new Date(quote.approved_at))}. {quote.business_name} will
              contact you to pick a day{quote.deposit_cents > 0 && ' and arrange the deposit'}.
            </p>
            {quote.contact && <p>Questions? {quote.contact}</p>}
          </section>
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
        {!failed && status === 'open' && <Approve token={token} quote={quote} onDone={load} />}
        {!failed && readable && (
          <button type="button" className="quiet no-print" onClick={() => window.print()}>Print or save a copy</button>
        )}
      </main>
    </>
  )
}
