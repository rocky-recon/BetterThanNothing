import { useState } from 'react'
import { NumberField, TextField } from '../components/Field.jsx'
import { parseNumber } from '../lib/numbers.js'
import { MAIN_RATES, RATE_FIELDS, RATE_GROUPS, sampleRates } from '../lib/painting.js'
import { BUSINESS_FIELDS } from '../lib/storage.js'

const moreGroups = RATE_GROUPS.map(({ title, fields }) => ({
  title, keys: Object.keys(fields).filter((key) => !MAIN_RATES.includes(key)),
}))

export default function Rates({ setup, setSetup, signedIn, children }) {
  // Never hide a number that's stopping the price.
  const [moreOpen, setMoreOpen] = useState(() =>
    moreGroups.some((g) => g.keys.some((key) => parseNumber(setup.rates[key], RATE_FIELDS[key]).error)))
  const change = (changes) => setSetup((old) => ({ ...old, ...changes }))
  const reset = () => {
    if (window.confirm('Replace all your rates with the sample rates?')) change({ rates: sampleRates(), ratesAreMine: false })
  }
  const rateField = (key) => (
    <NumberField
      key={key} field={RATE_FIELDS[key]} value={setup.rates[key]}
      onChange={(v) => change({ rates: { ...setup.rates, [key]: v } })}
    />
  )
  return (
    <>
      <h1 tabIndex={-1}>My rates</h1>
      <p className="lead">
        These are made-up samples until you change them. Everything saves {signedIn ? 'to your account' : 'on this device'} as you type.
      </p>
      <section className="card">
        <h2>The five that matter most</h2>
        <div className="grid">{MAIN_RATES.map(rateField)}</div>
      </section>
      <section className="card">
        <h2>Your business</h2>
        {Object.entries(BUSINESS_FIELDS).map(([key, field]) => (
          <TextField
            key={key} field={field} value={setup.business[key]}
            onChange={(v) => change({ business: { ...setup.business, [key]: v } })}
          />
        ))}
      </section>
      <details className="card" open={moreOpen} onToggle={(e) => setMoreOpen(e.currentTarget.open)}>
        <summary>More settings: prep, ceilings, trim, supplies and deposit</summary>
        {moreGroups.map((group) => (
          <section className="group" key={group.title}>
            <h2>{group.title}</h2>
            <div className="grid">{group.keys.map(rateField)}</div>
          </section>
        ))}
      </details>
      <section className="card">
        <label className="check">
          <input type="checkbox" checked={setup.ratesAreMine} onChange={(e) => change({ ratesAreMine: e.target.checked })} />
          These are my rates, and I’ve looked over More settings
        </label>
        <p className="hint">Until you tick this, estimates are marked “sample only”.</p>
      </section>
      <a className="button wide" href={signedIn ? '#jobs' : '#job'}>{signedIn ? 'Back to my jobs' : 'Next: measure the job'}</a>
      <button type="button" className="quiet" onClick={reset}>Go back to sample rates</button>
      {children}
    </>
  )
}
