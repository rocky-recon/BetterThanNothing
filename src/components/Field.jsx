import { useId } from 'react'
import { parseNumber } from '../lib/numbers.js'

/** A number box. An empty box stays quiet here; the Estimate page lists what's missing. */
export function NumberField({ field, value, onChange }) {
  const id = useId()
  const { error, blank } = parseNumber(value, field)
  const problem = error && !blank ? error : null
  return (
    <div className="field">
      <label htmlFor={id}>
        {field.label}{field.unit && <span className="unit"> ({field.unit})</span>}
      </label>
      <input
        id={id} type="text" inputMode={field.whole ? 'numeric' : 'decimal'} autoComplete="off" maxLength={12}
        value={value} onChange={(e) => onChange(e.target.value)}
        aria-invalid={problem ? true : undefined} aria-describedby={problem ? `${id}-problem` : undefined}
      />
      {problem && <p className="problem" id={`${id}-problem`}>{problem}</p>}
    </div>
  )
}

export function TextField({ field, value, onChange, placeholder }) {
  const id = useId()
  return (
    <div className="field">
      <label htmlFor={id}>{field.label}</label>
      <input
        id={id} type={field.type ?? 'text'} inputMode={field.inputMode} maxLength={field.max} autoComplete={field.autoComplete ?? 'off'}
        placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)}
      />
    </div>
  )
}

export function SelectField({ label, options, value, onChange }) {
  const id = useId()
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        {Object.entries(options).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
      </select>
    </div>
  )
}
