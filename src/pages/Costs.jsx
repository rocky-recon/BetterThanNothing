import Problems from '../components/Problems.jsx'
import { formatCents, formatNumber } from '../lib/numbers.js'

function Lines({ title, lines, total }) {
  return (
    <section className="card">
      <h2>{title}</h2>
      <dl className="lines">
        {lines.map((line) => (
          <div key={line.label}>
            <dt>{line.label}<span className="detail">{line.detail}</span></dt>
            <dd>{formatCents(line.cents)}</dd>
          </div>
        ))}
        <div className="sum"><dt>{title} total</dt><dd>{formatCents(total)}</dd></div>
      </dl>
    </section>
  )
}

export default function Costs({ price }) {
  return (
    <>
      <h1 tabIndex={-1}>My costs and profit</h1>
      <p className="lead">Keep this screen to yourself. The customer’s estimate shows only the work, the total and the deposit.</p>
      {!price.ok ? <Problems price={price} /> : (
        <>
          <Lines title="Labor" lines={price.labor} total={price.laborCents} />
          <Lines title="Paint and supplies" lines={price.materials} total={price.materialCents} />
          <section className="card">
            <h2>Job price</h2>
            <dl className="lines">
              <div><dt>Labor<span className="detail">{formatNumber(price.hours)} hours</span></dt><dd>{formatCents(price.laborCents)}</dd></div>
              <div><dt>Paint and supplies</dt><dd>{formatCents(price.materialCents)}</dd></div>
              <div><dt>Markup on paint and supplies<span className="detail">{formatNumber(price.markupPct)}%</span></dt><dd>{formatCents(price.markupCents)}</dd></div>
              <div><dt>Overhead and profit<span className="detail">{formatNumber(price.profitPct)}% of {formatCents(price.costCents)}</span></dt><dd>{formatCents(price.profitCents)}</dd></div>
              {price.minimumApplied && (
                <div><dt>Raised to your smallest job price</dt><dd>{formatCents(price.totalCents - price.workedOutCents)}</dd></div>
              )}
              <div className="sum grand"><dt>Total</dt><dd>{formatCents(price.totalCents)}</dd></div>
            </dl>
          </section>
          <p className="hint">
            Walls leave out 21 sq ft per door and 15 sq ft per window. Trim means baseboards plus door and window
            frames. Doors themselves aren’t included.
          </p>
        </>
      )}
      <a className="button secondary wide" href="#job">Back to the job</a>
    </>
  )
}
