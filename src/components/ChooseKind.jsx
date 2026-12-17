import { JOB_KINDS } from '../lib/storage.js'

/** Switching keeps what was entered the other way, so it's safe to try both. */
export default function ChooseKind({ job, setJob }) {
  return (
    <section className="card"><fieldset>
      <legend>How do you want to write this estimate?</legend>
      <div className="choices">
        {Object.entries(JOB_KINDS).map(([kind, label]) => (
          <label key={kind}>
            <input
              type="radio" name="kind" value={kind} checked={job.kind === kind}
              onChange={() => setJob((old) => ({ ...old, kind }))}
            />
            {label}
          </label>
        ))}
      </div>
    </fieldset></section>
  )
}
