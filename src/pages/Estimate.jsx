import { useState } from 'react'
import Paper from '../components/Paper.jsx'
import Problems from '../components/Problems.jsx'
import { addDays } from '../lib/dates.js'
import { workLines } from '../lib/estimate.js'
import { addressLine } from '../lib/storage.js'

/** `children` is the send-to-customer card, shown only to signed-in contractors. */
export default function Estimate({ job, setup, price, children }) {
  const [today] = useState(() => new Date())
  const { business, ratesAreMine } = setup
  const { customer } = job
  if (!price.ok) {
    return (
      <>
        <h1 tabIndex={-1}>Estimate</h1>
        <Problems price={price} />
      </>
    )
  }
  return (
    <>
      <div className="stack no-print">
        <h1 tabIndex={-1}>{children ? 'Check it, then send it' : 'Check it, then print it'}</h1>
        {children}
        {!children && !business.name.trim() && <p className="notice">Your business name is missing. <a href="#rates">Add it</a></p>}
        {!children && !customer.name.trim() && <p className="notice">The customer’s name is missing. <a href="#job">Add it</a></p>}
        <button type="button" className={`button wide ${children ? 'secondary' : ''}`} onClick={() => window.print()}>Print or save as PDF</button>
        <p className="hint">To get a PDF, choose “Save as PDF” in the print window.</p>
      </div>
      <Paper
        sample={!ratesAreMine && !price.typed} business={business.name.trim() || 'Your business name'}
        contact={business.contact.trim()} license={business.license.trim()}
        date={today} goodUntil={addDays(today, price.validDays)}
        customer={customer.name.trim()} address={addressLine(customer)}
        lines={workLines(price)} notes={price.typed ? '' : job.notes.trim()}
        totalCents={price.totalCents} depositCents={price.depositCents}
      />
    </>
  )
}
