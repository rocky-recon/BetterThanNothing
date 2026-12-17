import { cleanJob, cleanSetup } from './storage.js'

// Translates between the app's shapes and database rows. Rows go through the same checks
// as anything else that was saved. A job goes to save_job, and comes back from my_records.
export const jobToRow = (job) => ({
  customer_name: job.customer.name, street: job.customer.street, city: job.customer.city,
  state: job.customer.state, zip: job.customer.zip,
  home_age: job.homeAge, notes: job.notes, rooms: job.rooms,
  kind: job.kind, typed_work: job.typedWork, typed_price: job.typedPrice,
})
export const rowToJob = (row) => cleanJob({
  customer: { name: row.customer_name, street: row.street, city: row.city, state: row.state, zip: row.zip },
  homeAge: row.home_age, notes: row.notes, rooms: row.rooms,
  kind: row.kind, typedWork: row.typed_work, typedPrice: row.typed_price,
})
export const setupToRow = (setup) => ({
  business_name: setup.business.name, contact: setup.business.contact, license: setup.business.license,
  rates: setup.rates, rates_are_mine: setup.ratesAreMine,
  booking_on: setup.schedule.on, region: setup.schedule.region || null, workdays: setup.schedule.workdays,
  days_off: setup.schedule.daysOff, days_open: setup.schedule.daysOpen,
})
export const rowToSetup = (row) => cleanSetup({
  business: { name: row.business_name, contact: row.contact, license: row.license },
  rates: row.rates, ratesAreMine: row.rates_are_mine,
  schedule: {
    on: row.booking_on, region: row.region, workdays: row.workdays, daysOff: row.days_off, daysOpen: row.days_open,
  },
})
export const isNewAccount = (row) => Object.keys(row.rates).length === 0
export const hasContent = (job) =>
  Boolean(Object.values(job.customer).some(Boolean) || job.notes || job.typedWork || job.typedPrice
    || job.rooms.some((r) => r.name || r.length || r.width))
