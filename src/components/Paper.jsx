import { longDate } from '../lib/dates.js'
import { isTyped } from '../lib/estimate.js'
import { formatCents } from '../lib/numbers.js'

/** The estimate itself. The painter's preview, the printout and the customer's link all use this. */
export default function Paper({ sample, business, license, contact, date, goodUntil, customer, address, lines, notes, totalCents, depositCents }) {
  const typed = isTyped(lines)
  const name = typed ? 'Estimate' : 'Painting estimate'
  return (
    <article className="paper" aria-label={name}>
      {sample && <p className="stamp">SAMPLE ONLY: made with example rates. Not a real price.</p>}
      <header>
        <div>
          <p className="paper-name">{business}</p>
          {contact && <p>{contact}</p>}
          {license && <p>License {license}</p>}
        </div>
        <div>
          <h2>{name}</h2>
          <p>{longDate(date)}</p>
          <p>Good until {longDate(goodUntil)}</p>
        </div>
      </header>
      {(customer || address) && (
        <section>
          <h3>For</h3>
          <p>{customer}</p>
          <p>{address}</p>
        </section>
      )}
      <section>
        <h3>The work</h3>
        {typed ? <p className="notes">{lines[0].work}</p> : (
          <>
            <ul className="work">
              {lines.map((line, i) => (
                <li key={i}><strong>{line.title}</strong><span>{line.work}</span><span>{line.size}</span></li>
              ))}
            </ul>
            <p>Includes labor, paint and supplies.</p>
          </>
        )}
      </section>
      {notes && <section><h3>Notes</h3><p className="notes">{notes}</p></section>}
      <section className="paper-total">
        <p><span>Estimated total</span><strong>{formatCents(totalCents)}</strong></p>
        {depositCents > 0 && <p><span>Deposit to start, part of the total</span><span>{formatCents(depositCents)}</span></p>}
      </section>
      <footer>
        <p>
          This is an estimate, not a contract. {typed
            ? 'Lead or asbestos work is not included unless it’s listed above.'
            : 'Doors, cabinets, repairs beyond the prep listed, and lead or asbestos work are not included.'} Any change to the work or price should be agreed in writing first.
        </p>
      </footer>
    </article>
  )
}
