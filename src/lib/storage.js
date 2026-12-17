import { TYPED_WORK_MAX } from './typed.js'
import { CONDITIONS, RATE_FIELDS, ROOM_FIELDS, SURFACES, newRoom, sampleRates } from './painting.js'

// Two separate places, on purpose:
// - The painter's business details and rates stay on the device (localStorage).
// - The customer's details last only until the tab closes (sessionStorage), so a lost or
//   borrowed phone doesn't hold a pile of customers' names and addresses.
// Whatever comes back is treated as untrusted: size-capped, then copied field by field.
const SETUP_KEY = 'better-than-nothing:setup:v1'
const JOB_KEY = 'better-than-nothing:job:v1'
const OPEN_KEY = 'better-than-nothing:open-job:v1'
const MAX_SAVED = 100_000
export const MAX_ROOMS = 40

export const BUSINESS_FIELDS = {
  name: { label: 'Business name', max: 80, autoComplete: 'organization' },
  contact: { label: 'Phone or email', max: 80 },
  license: { label: 'Contractor license number', max: 30 },
}
// The database keeps the name and the address in separate tables, and the address in parts,
// so the street can be removed later while the city and ZIP stay.
export const CUSTOMER_FIELDS = {
  name: { label: 'Customer name', max: 80 },
  street: { label: 'Street address', max: 160 },
  city: { label: 'City', max: 60 },
  zip: { label: 'ZIP code', max: 10, inputMode: 'numeric' },
}
export const STATES = {
  '': 'Choose one', AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado',
  CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho',
  IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland',
  MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska',
  NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina',
  ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island',
  SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia',
  WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
}
/** Only digits, spaces and dashes, like the database allows. */
export const cleanZip = (zip) => zip.replace(/[^0-9 -]/g, '')
/** "12 Main St, Paso Robles, CA 93446", leaving out what's blank. The database writes it the same way. */
export const addressLine = ({ street, city, state, zip }) =>
  [street.trim(), city.trim(), [state, zip.trim()].filter(Boolean).join(' ')].filter(Boolean).join(', ')
export const NOTES_MAX = 600
export const JOB_KINDS = { rooms: 'Measure the rooms', typed: 'Type it myself' }
export const MAX_DAYS_OFF = 366
export const HOME_AGES = { '': 'Choose one', after: '1978 or later', before: 'Before 1978', unsure: 'Not sure' }

const text = (value, max, fallback = '') => (typeof value === 'string' ? value.slice(0, max) : fallback)
const object = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {})
const pick = (fields, saved) =>
  Object.fromEntries(Object.entries(fields).map(([key, f]) => [key, text(object(saved)[key], f.max)]))
const oneOf = (options, value, fallback) => (Object.hasOwn(options, value) ? value : fallback)

/** A job saved before the address was split kept it on one line, so that line becomes the street. */
function cleanCustomer(saved) {
  const old = object(saved)
  const customer = pick(CUSTOMER_FIELDS, old.street === undefined && typeof old.address === 'string' ? { ...old, street: old.address } : old)
  return { ...customer, zip: cleanZip(customer.zip), state: oneOf(STATES, old.state, '') }
}

const days = (list) => [...new Set((Array.isArray(list) ? list : [])
  .filter((day) => typeof day === 'string' && /^\d{4}-\d\d-\d\d/.test(day))
  .map((day) => day.slice(0, 10)))].sort().slice(-MAX_DAYS_OFF)
/** Weekday 0 is Sunday. `daysOpen` lists the holidays this person works. */
function cleanSchedule(saved) {
  const { on, region, workdays, daysOff, daysOpen } = object(saved)
  const place = typeof region === 'string' && /^[A-Z]{2}$/.test(region) ? region : ''
  return {
    on: on === true && place !== '', region: place, daysOff: days(daysOff), daysOpen: days(daysOpen),
    workdays: Array.isArray(workdays) ? [0, 1, 2, 3, 4, 5, 6].filter((n) => workdays.includes(n)) : [1, 2, 3, 4, 5],
  }
}

export function cleanSetup(saved) {
  const { business, rates, ratesAreMine, schedule } = object(saved)
  const samples = sampleRates()
  return {
    business: pick(BUSINESS_FIELDS, business),
    rates: Object.fromEntries(
      Object.keys(RATE_FIELDS).map((key) => [key, text(object(rates)[key], 12, samples[key])]),
    ),
    ratesAreMine: ratesAreMine === true,
    schedule: cleanSchedule(schedule),
  }
}

export function cleanJob(saved) {
  const { customer, homeAge, notes, rooms, kind, typedWork, typedPrice } = object(saved)
  const list = Array.isArray(rooms) ? rooms.slice(0, MAX_ROOMS) : [{}]
  return {
    customer: cleanCustomer(customer),
    kind: oneOf(JOB_KINDS, kind, 'rooms'),
    typedWork: text(typedWork, TYPED_WORK_MAX),
    typedPrice: text(typedPrice, 12),
    homeAge: oneOf(HOME_AGES, homeAge, ''),
    notes: text(notes, NOTES_MAX),
    rooms: list.map((item, i) => {
      const blank = newRoom(i + 1)
      const room = object(item)
      return {
        ...blank,
        name: text(room.name, 60),
        ...Object.fromEntries(Object.keys(ROOM_FIELDS).map((k) => [k, text(room[k], 12, blank[k])])),
        ...Object.fromEntries(
          Object.keys(SURFACES).map((k) => [k, typeof room[k] === 'boolean' ? room[k] : blank[k]]),
        ),
        condition: oneOf(CONDITIONS, room.condition, blank.condition),
      }
    }),
  }
}

function load(getStore, key, clean) {
  try {
    const raw = getStore().getItem(key)
    return clean(raw && raw.length <= MAX_SAVED ? JSON.parse(raw) : null)
  } catch {
    return clean(null) // storage blocked or damaged: start fresh
  }
}

function save(getStore, key, value) {
  try {
    getStore().setItem(key, JSON.stringify(value))
  } catch {
    // Blocked or full. storageWorks() has already warned the user.
  }
}

// Passed as functions because just touching window.localStorage can throw when storage is blocked.
const local = () => window.localStorage
const session = () => window.sessionStorage

/** Some private-browsing modes block storage. Find out up front so we can say so. */
export function storageWorks() {
  try {
    for (const store of [local(), session()]) {
      store.setItem('better-than-nothing:test', '1')
      store.removeItem('better-than-nothing:test')
    }
    return true
  } catch {
    return false
  }
}

export const loadSetup = () => load(local, SETUP_KEY, cleanSetup)
export const saveSetup = (setup) => save(local, SETUP_KEY, setup)
export const loadJob = () => load(session, JOB_KEY, cleanJob)
// Just the id, so a reload comes back to the same job. The job itself stays in the account.
export const loadOpenJob = () =>
  load(session, OPEN_KEY, (id) => (typeof id === 'string' && /^[0-9a-f-]{36}$/.test(id) ? id : null))
export const saveOpenJob = (id) => save(session, OPEN_KEY, id)
export const saveJob = (job) => save(session, JOB_KEY, job)
