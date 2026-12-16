import { useEffect, useState } from 'react'
import { cancelQuote, getQuote } from '../lib/api.js'
import { longDate, readDay } from '../lib/dates.js'
import { formatCents } from '../lib/numbers.js'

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
export default function SendQuote({ jobId, setup, job, sent, onSend }) {
  const [quote, setQuote] = useState(undefined) // undefined: still loading, null: nothing sent
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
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
    if (quote && !window.confirm('Make a new link? The one you sent before will stop working.')) return
    run(onSend)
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
          Contact them to pick a day. Changes you make here don’t change what they approved.
        </p>
      </section>
    )
  }

  const missing = [
    !setup.ratesAreMine && ['#rates', 'Confirm your rates'],
    !setup.business.name.trim() && ['#rates', 'Add your business name'],
    !job.customer.name.trim() && ['#job', 'Add the customer’s name'],
  ].filter(Boolean)
  const ready = quote !== undefined && missing.length === 0
  const link = sent && `${window.location.origin}${window.location.pathname}#q/${sent.token}`
  const message = sent && `Here’s your painting quote from ${setup.business.name.trim()}: ${link}`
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
        <button type="button" className={`button wide ${showLink ? 'secondary' : ''}`} disabled={busy} onClick={send}>
          {busy ? 'Working…' : quote ? 'Send a new link' : 'Make the link'}
        </button>
      )}
      {quote && <button type="button" className="quiet" disabled={busy} onClick={cancel}>Cancel this quote</button>}
    </section>
  )
}
