import { cleanJob, cleanSetup } from './storage.js'

// Translates between the app's shapes and database rows. Rows go through the same checks
// as anything else that was saved.
export const jobToRow = (job) => ({
  customer_name: job.customer.name, customer_address: job.customer.address,
  home_age: job.homeAge, notes: job.notes, rooms: job.rooms,
})
export const rowToJob = (row) => cleanJob({
  customer: { name: row.customer_name, address: row.customer_address },
  homeAge: row.home_age, notes: row.notes, rooms: row.rooms,
})
export const setupToRow = (setup) => ({
  business_name: setup.business.name, contact: setup.business.contact, license: setup.business.license,
  rates: setup.rates, rates_are_mine: setup.ratesAreMine,
})
export const rowToSetup = (row) => cleanSetup({
  business: { name: row.business_name, contact: row.contact, license: row.license },
  rates: row.rates, ratesAreMine: row.rates_are_mine,
})
export const isNewAccount = (row) => Object.keys(row.rates).length === 0
export const hasContent = (job) =>
  Boolean(job.customer.name || job.customer.address || job.notes || job.rooms.some((r) => r.name || r.length || r.width))
