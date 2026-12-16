import { NumberField, TextField } from '../components/Field.jsx'
import { RATE_GROUPS, sampleRates } from '../lib/painting.js'
import { BUSINESS_FIELDS } from '../lib/storage.js'

export default function Rates({ setup, setSetup }) {
  const change = (changes) => setSetup((old) => ({ ...old, ...changes }))
  const reset = () => {
    if (window.confirm('Replace all your rates with the sample rates?')) change({ rates: sampleRates(), ratesAreMine: false })
  }
  return (
    <>
      <h1 tabIndex={-1}>My rates</h1>
      <p className="lead">
        The numbers below are made-up samples until you change them. Everything saves on this device as you type.
      </p>
      <section className="card">
        <h2>Your business</h2>
        {Object.entries(BUSINESS_FIELDS).map(([key, field]) => (
          <TextField
            key={key} field={field} value={setup.business[key]}
            onChange={(v) => change({ business: { ...setup.business, [key]: v } })}
          />
        ))}
      </section>
      {RATE_GROUPS.map((group) => (
        <section className="card" key={group.title}>
          <h2>{group.title}</h2>
          <div className="grid">
            {Object.entries(group.fields).map(([key, field]) => (
              <NumberField
                key={key} field={field} value={setup.rates[key]}
                onChange={(v) => change({ rates: { ...setup.rates, [key]: v } })}
              />
            ))}
          </div>
        </section>
      ))}
      <section className="card">
        <label className="check">
          <input type="checkbox" checked={setup.ratesAreMine} onChange={(e) => change({ ratesAreMine: e.target.checked })} />
          I’ve checked every number and these are my rates
        </label>
        <p className="hint">Until you tick this, estimates are marked “sample only”.</p>
      </section>
      <button type="button" className="quiet" onClick={reset}>Go back to sample rates</button>
    </>
  )
}
