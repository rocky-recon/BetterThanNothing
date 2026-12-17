import { useEffect, useId, useRef } from 'react'
import ChooseKind from '../components/ChooseKind.jsx'
import { NumberField, SelectField, TextField } from '../components/Field.jsx'
import { CONDITIONS, ROOM_FIELDS, SURFACES, newRoom, roomTitle } from '../lib/painting.js'
import { CUSTOMER_FIELDS, HOME_AGES, MAX_ROOMS, NOTES_MAX } from '../lib/storage.js'
import { savedWhere } from '../lib/typed.js'
import TypedJob from './TypedJob.jsx'

function Room({ room, index, onChange, onRemove }) {
  const title = roomTitle(room, index)
  const headingId = useId()
  return (
    <section className="card" aria-labelledby={headingId}>
      <div className="card-head">
        <h2 id={headingId} tabIndex={-1}>{title}</h2>
        <button type="button" className="quiet" onClick={onRemove} aria-label={`Remove ${title}`}>Remove</button>
      </div>
      <TextField
        field={{ label: 'Room name', max: 60 }} placeholder="Living room"
        value={room.name} onChange={(v) => onChange({ name: v })}
      />
      <div className="grid">
        {Object.entries(ROOM_FIELDS).map(([key, field]) => (
          <NumberField key={key} field={field} value={room[key]} onChange={(v) => onChange({ [key]: v })} />
        ))}
      </div>
      <fieldset>
        <legend>What are you painting?</legend>
        <div className="checks">
          {Object.entries(SURFACES).map(([key, label]) => (
            <label key={key} className="check">
              <input type="checkbox" checked={room[key]} onChange={(e) => onChange({ [key]: e.target.checked })} />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      <SelectField
        label="Condition of the surfaces" options={CONDITIONS}
        value={room.condition} onChange={(v) => onChange({ condition: v })}
      />
    </section>
  )
}

function RoomsJob({ job, setJob, signedIn, onClear }) {
  const notesId = useId()
  const roomList = useRef(null)
  const addButton = useRef(null)
  const moveFocus = useRef(null)
  const change = (changes) => setJob((old) => ({ ...old, ...changes }))

  // After adding a room go to it; after removing one, don't leave the keyboard user nowhere.
  useEffect(() => {
    if (moveFocus.current === 'added') roomList.current.lastElementChild.querySelector('h2').focus()
    if (moveFocus.current === 'removed') addButton.current.focus()
    moveFocus.current = null
  }, [job.rooms.length])

  const addRoom = () => {
    moveFocus.current = 'added'
    setJob((old) => ({ ...old, rooms: [...old.rooms, newRoom(Math.max(0, ...old.rooms.map((r) => r.id)) + 1)] }))
  }
  const changeRoom = (id, changes) =>
    setJob((old) => ({ ...old, rooms: old.rooms.map((r) => (r.id === id ? { ...r, ...changes } : r)) }))
  const removeRoom = (room, index) => {
    if (!window.confirm(`Remove ${roomTitle(room, index)} and its measurements?`)) return
    moveFocus.current = 'removed'
    setJob((old) => ({ ...old, rooms: old.rooms.filter((r) => r.id !== room.id) }))
  }

  return (
    <>
      <p className="lead">Interior painting. Use decimals for inches: 12 ft 6 in is 12.5.</p>

      <div ref={roomList}>
        {job.rooms.map((room, i) => (
          <Room
            key={room.id} room={room} index={i}
            onChange={(changes) => changeRoom(room.id, changes)} onRemove={() => removeRoom(room, i)}
          />
        ))}
      </div>
      <button
        ref={addButton} type="button" className="button secondary wide"
        onClick={addRoom} disabled={job.rooms.length >= MAX_ROOMS}
      >
        Add a room
      </button>

      <section className="card">
        <h2>Customer and home</h2>
        {Object.entries(CUSTOMER_FIELDS).map(([key, field]) => (
          <TextField
            key={key} field={field} value={job.customer[key]}
            onChange={(v) => change({ customer: { ...job.customer, [key]: v } })}
          />
        ))}
        <SelectField
          label="When was the home built?" options={HOME_AGES}
          value={job.homeAge} onChange={(v) => change({ homeAge: v })}
        />
        {(job.homeAge === 'before' || job.homeAge === 'unsure') && (
          <p className="notice" role="status">
            Homes built before 1978 may have lead paint. Federal rules usually require a lead-safe certified
            contractor for paid work that disturbs it. Check before you sand or scrape. Lead-safe work isn’t
            in this price.
          </p>
        )}
        <div className="field">
          <label htmlFor={notesId}>Notes for the customer</label>
          <textarea
            id={notesId} rows={4} maxLength={NOTES_MAX} value={job.notes}
            onChange={(e) => change({ notes: e.target.value })}
          />
        </div>
        <p className="hint">{savedWhere(signedIn)}</p>
      </section>

      <a className="button secondary wide" href="#costs">See my costs (private)</a>
      <button type="button" className="quiet" onClick={onClear}>{signedIn ? 'Delete this job' : 'Clear and start a new job'}</button>
    </>
  )
}

export default function Job(props) {
  const { job, setJob } = props
  const typed = job.kind === 'typed'
  // The choice stays put when the form under it changes, so keyboard users don't lose their place.
  return (
    <>
      <h1 tabIndex={-1}>{typed ? 'Write your estimate' : 'Measure the job'}</h1>
      <ChooseKind job={job} setJob={setJob} />
      {typed ? <TypedJob {...props} /> : <RoomsJob {...props} />}
    </>
  )
}
