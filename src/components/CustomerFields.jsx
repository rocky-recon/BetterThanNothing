import { SelectField, TextField } from './Field.jsx'
import { CUSTOMER_FIELDS, STATES, cleanZip } from '../lib/storage.js'

/** Who the work is for and where: the name, then the address in parts. */
export default function CustomerFields({ customer, onChange }) {
  const field = (key) => (
    <TextField
      field={CUSTOMER_FIELDS[key]} value={customer[key]}
      onChange={(v) => onChange({ ...customer, [key]: key === 'zip' ? cleanZip(v) : v })}
    />
  )
  return (
    <>
      {field('name')}
      {field('street')}
      <div className="grid">
        {field('city')}
        <SelectField label="State" options={STATES} value={customer.state} onChange={(v) => onChange({ ...customer, state: v })} />
        {field('zip')}
      </div>
    </>
  )
}
