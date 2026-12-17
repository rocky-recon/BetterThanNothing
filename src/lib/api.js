import { createClient } from '@supabase/supabase-js'
import { API_KEY, API_URL } from '../config.js'
import { jobToRow, setupToRow } from './records.js'
import { storageWorks } from './storage.js'

// Contractor side only. The customer's page uses lib/customer-api.js and never loads this.
//
// The sign-in is kept per tab (sessionStorage). Every project on rocky-recon.github.io shares one
// localStorage, so a sign-in kept there could be read by a problem in any of those pages.
const canStore = storageWorks()
const supabase = createClient(API_URL, API_KEY, {
  auth: { storage: canStore ? window.sessionStorage : undefined, persistSession: canStore, detectSessionInUrl: false },
})

const OFFLINE = 'That didn’t go through. Check your connection and try again.'
function unwrap({ data, error }) {
  if (!error) return data
  // P0001 is a message our own database functions wrote for people to read.
  throw new Error(error.code === 'P0001' ? `${error.message}.` : OFFLINE)
}

// Each reason gets its own words, so people can fix it themselves. Supabase checks the password
// before it says an account isn't confirmed, so these never reveal whether an email has an account.
const WRONG_PASSWORD = 'That email and password don’t match. Check for a typo, or ask the person who invited you to reset your password.'
const SIGN_IN_PROBLEMS = {
  invalid_credentials: WRONG_PASSWORD,
  email_not_confirmed: 'Your password is right, but this account isn’t confirmed yet. Ask the person who invited you to confirm it.',
  over_request_rate_limit: 'Too many tries. Wait a few minutes, then try again.',
}
export async function signIn(email, password) {
  const { error } = await supabase.auth.signInWithPassword({ email, password })
  if (!error) return
  if (SIGN_IN_PROBLEMS[error.code]) throw new Error(SIGN_IN_PROBLEMS[error.code])
  if (error.status === 429) throw new Error(SIGN_IN_PROBLEMS.over_request_rate_limit)
  throw new Error(error.status === 400 ? WRONG_PASSWORD : OFFLINE)
}
export const signOut = () => supabase.auth.signOut({ scope: 'local' })
export const hasSession = async () => Boolean((await supabase.auth.getSession()).data.session)
export function onSignedOut(callback) {
  const { data } = supabase.auth.onAuthStateChange((event) => { if (event === 'SIGNED_OUT') callback() })
  return () => data.subscription.unsubscribe()
}
export async function changePassword(password) {
  const { error } = await supabase.auth.updateUser({ password })
  if (error) throw new Error(error.status === 422 ? 'Pick a different, stronger password.' : OFFLINE)
}

/** This person's contractor record, or null if they were never added. */
export const getContractor = async () => unwrap(await supabase.from('contractors').select('*').maybeSingle())

const mustChangeOne = (rows) => { if (rows.length !== 1) throw new Error(OFFLINE) }
export async function saveSetupRow(setup) {
  const id = (await supabase.auth.getSession()).data.session?.user.id
  mustChangeOne(unwrap(await supabase.from('contractors').update(setupToRow(setup)).eq('id', id).select('id')))
}
export const listRecords = async () =>
  unwrap(await supabase.from('my_records').select('*').order('updated_at', { ascending: false }).limit(200))
export const listJobs = async () =>
  unwrap(await supabase.from('job_list').select('*').order('updated_at', { ascending: false }).limit(200))
const JOB_COLUMNS = 'customer_name, street, city, state, zip, home_age, notes, rooms, kind, typed_work, typed_price'
export const getJob = async (id) => unwrap(await supabase.from('my_records').select(JOB_COLUMNS).eq('id', id).maybeSingle())
// One call saves the job and its customer's name and address together. It answers with the job's id.
export const addJob = async (job) => unwrap(await supabase.rpc('save_job', { p_id: null, p_job: jobToRow(job) }))
export async function saveJobRow(id, job) {
  if (unwrap(await supabase.rpc('save_job', { p_id: id, p_job: jobToRow(job) })) !== id) throw new Error(OFFLINE)
}
export async function deleteJob(id) {
  const rows = unwrap(await supabase.from('jobs').delete().eq('id', id).select('id'))
  if (rows.length !== 1) throw new Error('Approved jobs are kept as a record, so this one can’t be deleted.')
}

export const getQuote = async (jobId) => unwrap(await supabase.from('quotes')
  .select('id, total_cents, sent_at, good_until, approved_at, approved_name, wrong_codes, work_days')
  .eq('job_id', jobId).is('cancelled_at', null).maybeSingle())
export const sendQuote = async (jobId, { work, totalCents, depositCents, validDays, workDays }) =>
  unwrap(await supabase.rpc('send_quote', {
    p_job: jobId, p_work: work, p_total_cents: totalCents, p_deposit_cents: depositCents, p_valid_days: validDays,
    p_work_days: workDays,
  }).single())
export const cancelQuote = async (id) => unwrap(await supabase.rpc('cancel_quote', { p_quote: id }))

export const getRegions = async () => unwrap(await supabase.from('regions').select('code, name').order('name'))
/** Holidays everyone has plus the state's own, one row per day. */
export async function getHolidays(region, from, to) {
  const rows = unwrap(await supabase.from('holidays').select('day, name').in('region', ['US', region])
    .gte('day', from).lte('day', to).order('day'))
  const byDay = new Map()
  for (const { day, name } of rows) byDay.set(day, byDay.has(day) ? `${byDay.get(day)} and ${name}` : name)
  return [...byDay].map(([day, name]) => ({ day, name }))
}
/** For each day this job could start, all the days it would take. */
export const myOpenDays = async (quoteId) => unwrap(await supabase.rpc('my_open_days', { p_quote: quoteId }))
/** False if the day was taken. A null day clears the booking. */
export const setStartDay = async (quoteId, day) =>
  unwrap(await supabase.rpc('set_start_day', { p_quote: quoteId, p_day: day }))
