import { useEffect, useState } from 'react'
import { cancelQuote, getQuote } from '../lib/api.js'
import { longDate, readDay } from '../lib/dates.js'
import { formatCents, formatNumber, parseNumber } from '../lib/numbers.js'
import { NumberField } from './Field.jsx'

const WORK_DAYS = { label: 'Work days this job takes', min: 1, max: 30, whole: true }

function Copy({ text }) {
  const [copied, setCopied] = useState('')
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied('Copied')
    } catch {
      setCopied('Press and hold the link to copy it')
    }
  }
  return (
    <>
      <button type="button" className="button secondary" onClick={copy}>Copy message</button>
      <span role="status">{copied}</span>
    </>
  )
}

/** `sent` holds the link and code just after sending. The database only keeps scrambled copies. */
export default function SendQuote({ jobId, setup, job, hours, sent, onSend }) {
  const [quote, setQuote] = useState(undefined) // undefined: still loading, null: nothing sent
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const [typedDays, setTypedDays] = useState(null) // null until the painter changes our guess
  const typed = job.kind === 'typed'
  const guess = Math.min(30, Math.max(1, Math.ceil(hours / 8)))
  const days = typedDays ?? String(quote?.work_days ?? guess)
  useEffect(() => {
    let current = true
    getQuote(jobId).then((q) => current && setQuote(q), (error) => current && setProblem(error.message))
    return () => { current = false }
  }, [jobId])

  const run = async (action) => {
    setBusy(true)
    setProblem('')
    try {
      await action()
      setQuote(await getQuote(jobId))
    } catch (error) {
      setProblem(error.message)
    }
    setBusy(false)
  }
  const send = () => {
    const { value: workDays, error } = parseNumber(days, WORK_DAYS)
    if (error) return setProblem('Enter how many work days this job takes, from 1 to 30.')
    if (quote && !window.confirm('Make a new link? The one you sent before will stop working.')) return
    run(() => onSend(workDays))
  }
  const cancel = () => {
    if (window.confirm('Cancel this quote? The customer’s link will stop working.')) run(() => cancelQuote(quote.id))
  }

  if (quote?.approved_at) {
    return (
      <section className="card good">
        <h2>Approved</h2>
        <p>
          {quote.approved_name} approved {formatCents(quote.total_cents)} on {longDate(new Date(quote.approved_at))}.
          See or set the start day on your <a href="#schedule">Schedule</a>. Changes you make here don’t change what they approved.
        </p>
      </section>
    )
  }

  const missing = [
    !typed && !setup.ratesAreMine && ['#rates', 'Confirm your rates'],
    !setup.business.name.trim() && ['#rates', 'Add your business name'],
    !job.customer.name.trim() && ['#job', 'Add the customer’s name'],
  ].filter(Boolean)
  const ready = quote !== undefined && missing.length === 0
  const link = sent && `${window.location.origin}${window.location.pathname}#q/${sent.token}`
  const message = sent && `Here’s your ${typed ? '' : 'painting '}quote from ${setup.business.name.trim()}: ${link}`
  const showLink = sent && quote && sent.quote_id === quote.id

  return (
    <section className="card">
      <h2>Send to your customer</h2>
      {quote && (
        <p>
          Sent {longDate(new Date(quote.sent_at))} for {formatCents(quote.total_cents)}, good
          until {longDate(readDay(quote.good_until))}. {quote.wrong_codes >= 5
            ? 'It’s locked after 5 wrong codes, so send a new link.'
            : 'Changes you make here don’t reach your customer until you send a new link.'}
        </p>
      )}
      {showLink && (
        <>
          <div>
            <h3>1. Text or email this link</h3>
            <p className="link">{link}</p>
            <div className="actions">
              {navigator.share && (
                <button type="button" className="button" onClick={() => navigator.share({ text: message }).catch(() => {})}>Share link</button>
              )}
              <Copy text={message} />
            </div>
          </div>
          <div>
            <h3>2. Tell them this code on a call or in person</h3>
            <p className="code">{sent.code}</p>
            <p className="hint">Don’t put the code in the same message. It’s how we know your customer is the one approving.</p>
          </div>
          <p className="notice">You can’t look these up later. If you lose them, send a new link.</p>
        </>
      )}
      {quote === null && ready && <p>They’ll get a private link to read and approve it. They won’t see your costs or profit.</p>}
      {missing.length > 0 && (
        <>
          <p>Before you can send it:</p>
          <ul>{missing.map(([href, text]) => <li key={text}><a href={href}>{text}</a></li>)}</ul>
        </>
      )}
      <p className="problem" role="alert">{problem}</p>
      {ready && (
        <>
          <NumberField field={WORK_DAYS} value={days} onChange={setTypedDays} />
          <p className="hint">
            {!typed && `This job has ${formatNumber(hours)} hours of work, so one person at 8 hours a day needs ${guess} ${guess === 1 ? 'day' : 'days'}. `}
            {setup.schedule.on
              ? 'Your customer picks the start day after they approve.'
              : <>Want customers to pick their own start day? <a href="#schedule">Set up your schedule</a></>}
          </p>
        </>
      )}
      {ready && (
        <button type="button" className={`button wide ${showLink ? 'secondary' : ''}`} disabled={busy} onClick={send}>
          {busy ? 'Working…' : quote ? 'Send a new link' : 'Make the link'}
        </button>
      )}
      {quote && <button type="button" className="quiet" disabled={busy} onClick={cancel}>Cancel this quote</button>}
    </section>
  )
}
