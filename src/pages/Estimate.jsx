import { useState } from 'react'
import Problems from '../components/Problems.jsx'
import { formatCents, formatNumber } from '../lib/numbers.js'
import { PREP_WORK, SURFACES } from '../lib/painting.js'

const longDate = (date) => date.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })
const addDays = (date, days) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)

const work = (room) => {
  const surfaces = Object.keys(SURFACES).filter((key) => room.size[key] > 0).map((key) => SURFACES[key].toLowerCase())
  return `Paint ${new Intl.ListFormat('en-US').format(surfaces)}, ${room.coats} ${room.coats === 1 ? 'coat' : 'coats'}. Prep: ${PREP_WORK[room.condition]}.`
}
const size = (room) => [
  room.size.walls > 0 && `${formatNumber(Math.round(room.size.walls))} sq ft of walls`,
  room.size.ceiling > 0 && `${formatNumber(Math.round(room.size.ceiling))} sq ft of ceiling`,
  room.size.trim > 0 && `${formatNumber(Math.round(room.size.trim))} ft of trim`,
].filter(Boolean).join(', ')

export default function Estimate({ job, setup, price }) {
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
        <h1 tabIndex={-1}>Check it, then print it</h1>
        <p className="lead">To get a PDF, choose “Save as PDF” in the print window.</p>
        {!business.name.trim() && <p className="notice">Your business name is missing. <a href="#rates">Add it</a></p>}
        {!customer.name.trim() && <p className="notice">The customer’s name is missing. <a href="#job">Add it</a></p>}
        <button type="button" className="button wide" onClick={() => window.print()}>Print or save as PDF</button>
      </div>

      <article className="paper" aria-label="Estimate for the customer">
        {!ratesAreMine && <p className="stamp">SAMPLE ONLY: made with example rates. Not a real price.</p>}
        <header>
          <div>
            <p className="paper-name">{business.name.trim() || 'Your business name'}</p>
            {business.contact.trim() && <p>{business.contact}</p>}
            {business.license.trim() && <p>License {business.license}</p>}
          </div>
          <div>
            <h2>Painting estimate</h2>
            <p>{longDate(today)}</p>
            <p>Good until {longDate(addDays(today, price.validDays))}</p>
          </div>
        </header>
        {(customer.name.trim() || customer.address.trim()) && (
          <section>
            <h3>For</h3>
            <p>{customer.name}</p>
            <p>{customer.address}</p>
          </section>
        )}
        <section>
          <h3>The work</h3>
          <ul className="work">
            {price.rooms.map((room, i) => (
              <li key={i}><strong>{room.title}</strong><span>{work(room)}</span><span>{size(room)}</span></li>
            ))}
          </ul>
          <p>Includes labor, paint and supplies.</p>
        </section>
        {job.notes.trim() && <section><h3>Notes</h3><p className="notes">{job.notes}</p></section>}
        <section className="paper-total">
          <p><span>Estimated total</span><strong>{formatCents(price.totalCents)}</strong></p>
          {price.depositCents > 0 && <p><span>Deposit to start, part of the total</span><span>{formatCents(price.depositCents)}</span></p>}
        </section>
        <footer>
          <p>
            This is an estimate, not a contract. Doors, cabinets, repairs beyond the prep listed, and lead or
            asbestos work are not included. Any change to the work or price should be agreed in writing first.
          </p>
        </footer>
      </article>
    </>
  )
}
