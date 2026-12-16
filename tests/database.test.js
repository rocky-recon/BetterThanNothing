// Runs the migration in a real Postgres (PGlite, in memory) and tries to break in.
// A small stand-in for Supabase provides its roles, default grants, users and auth.uid().
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { before, beforeEach, test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'

const MIGRATION = readFileSync(new URL('../supabase/migrations/20261216120000_quotes.sql', import.meta.url), 'utf8')
const PAT = '11111111-1111-4111-8111-111111111111' // painter
const LEE = '22222222-2222-4222-8222-222222222222' // another painter
const STRANGER = '33333333-3333-4333-8333-333333333333' // has an account, was never added

const SUPABASE_STANDIN = `
  create role anon nologin;
  create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', '')::uuid
  $$;
  grant usage on schema auth, public to anon, authenticated;
  grant execute on all functions in schema auth to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;
`
let db
before(async () => {
  db = new PGlite()
  await db.exec(SUPABASE_STANDIN)
  await db.exec(MIGRATION)
})
beforeEach(() => db.exec(`
  truncate auth.users cascade;
  insert into auth.users values ('${PAT}'), ('${LEE}'), ('${STRANGER}');
  insert into public.contractors (id, business_name, contact, rates_are_mine)
    values ('${PAT}', 'Pat Painting', '555-0100', true), ('${LEE}', 'Lee Painting', '555-0101', true);
`))

/** Runs one query as a signed-in person, or as a customer with no account (null). Changes are kept. */
const as = (sub, sql, params = []) => db.transaction(async (tx) => {
  await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(sub ? { sub } : {})])
  await tx.exec(`set local role ${sub ? 'authenticated' : 'anon'}`)
  return (await tx.query(sql, params)).rows
})
const addJob = async (who = PAT) =>
  (await as(who, `insert into public.jobs (customer_name, notes) values ('Sam', 'Mind the cat') returning id`))[0].id
const WORK = [{ title: 'Hall', work: 'Paint walls, 2 coats', size: '316 sq ft' }]
const send = async (who, job, { work = WORK, total = 58500, deposit = 5850, days = 30 } = {}) =>
  (await as(who, `select * from public.send_quote($1, $2, $3, $4, $5)`, [job, JSON.stringify(work), total, deposit, days]))[0]
const view = async (token) => (await as(null, `select public.view_quote($1) as q`, [token]))[0].q
const approve = async (token, code, name = 'Sam') =>
  (await as(null, `select public.approve_quote($1, $2, $3) as r`, [token, code, name]))[0].r
const status = async (job) => (await as(PAT, `select status from public.job_list where id = $1`, [job]))[0].status
const wrong = (code) => (code === '000000' ? '111111' : '000000')

test('draft to approved, start to finish', async () => {
  const job = await addJob()
  assert.equal(await status(job), 'draft')
  const { token, code } = await send(PAT, job)
  assert.match(token, /^[0-9a-f]{64}$/)
  assert.match(code, /^\d{6}$/)
  assert.equal(await status(job), 'sent')
  const quote = await view(token)
  assert.equal(quote.status, 'open')
  assert.equal(quote.total_cents, 58500)
  assert.deepEqual(quote.work, WORK)
  assert.equal(await approve(token, code, '  Sam Sample '), 'approved')
  assert.equal(await status(job), 'approved')
  assert.equal((await view(token)).approved_name, 'Sam Sample')
})

test('the customer view never includes rates, hashes or ids', async () => {
  const { token } = await send(PAT, await addJob())
  assert.deepEqual(Object.keys(await view(token)).sort(), ['approved_at', 'approved_name', 'business_name', 'contact',
    'customer_address', 'customer_name', 'deposit_cents', 'good_until', 'license', 'notes', 'sent_at', 'status',
    'total_cents', 'work'])
})

test('costs can’t be slipped into the work list', async () => {
  const job = await addJob()
  for (const work of [[{ ...WORK[0], profit: 11700 }], [{ title: 'x' }], [{ ...WORK[0], size: 4 }], [], {}, ['x'], null]) {
    await assert.rejects(send(PAT, job, { work }), /work list/)
  }
})

test('one painter can’t see, change, send or cancel another’s work', async () => {
  const job = await addJob()
  const { quote_id } = await send(PAT, job)
  for (const table of ['jobs', 'job_list']) assert.equal((await as(LEE, `select * from public.${table}`)).length, 0)
  assert.equal((await as(LEE, `select id from public.quotes`)).length, 0)
  assert.equal((await as(LEE, `select * from public.contractors`)).length, 1)
  assert.equal((await as(LEE, `update public.jobs set notes = 'x' returning id`)).length, 0)
  assert.equal((await as(LEE, `delete from public.jobs returning id`)).length, 0)
  await assert.rejects(send(LEE, job), /Job not found/)
  assert.equal((await as(LEE, `select public.cancel_quote($1) as r`, [quote_id]))[0].r, false)
  await assert.rejects(as(LEE, `insert into public.jobs (contractor_id) values ('${PAT}')`), /permission denied/)
})

test('an account that was never added can do nothing', async () => {
  const job = await addJob()
  await assert.rejects(addJob(STRANGER), /foreign key|row-level security/)
  await assert.rejects(as(STRANGER, `insert into public.contractors (id) values ('${STRANGER}')`), /permission denied/)
  assert.equal((await as(STRANGER, `select * from public.jobs`)).length, 0)
  await assert.rejects(send(STRANGER, job), /Job not found/)
})

test('visitors can’t reach tables or painter functions, and hashes are hidden from painters', async () => {
  const job = await addJob()
  await send(PAT, job)
  for (const t of ['contractors', 'jobs', 'quotes', 'job_list']) {
    await assert.rejects(as(null, `select * from public.${t}`), /permission denied/)
  }
  await assert.rejects(send(null, job), /permission denied/)
  await assert.rejects(as(null, `select public.cancel_quote('${job}')`), /permission denied/)
  await assert.rejects(as(PAT, `select code_hash from public.quotes`), /permission denied/)
  await assert.rejects(as(PAT, `select token_hash from public.quotes`), /permission denied/)
  await assert.rejects(as(PAT, `update public.quotes set approved_at = now()`), /permission denied/)
})

test('five wrong codes lock the quote, even for the right code', async () => {
  const job = await addJob()
  const { token, code } = await send(PAT, job)
  for (let i = 0; i < 4; i++) assert.equal(await approve(token, wrong(code)), 'wrong_code')
  assert.equal(await approve(token, wrong(code)), 'locked')
  assert.equal(await approve(token, code), 'locked')
  assert.equal(await status(job), 'locked')
  const again = await send(PAT, job) // a fresh link works again
  assert.equal(await approve(again.token, again.code), 'approved')
})

test('a missing code or name never approves', async () => {
  const { token, code } = await send(PAT, await addJob())
  assert.equal(await approve(token, null), 'wrong_code')
  assert.equal(await approve(token, code, '  '), 'name_needed')
  assert.equal(await approve(token, code, null), 'name_needed')
  for (const guess of ['', null, 'x', token.slice(1)]) {
    assert.deepEqual(await view(guess), { status: 'not_found' })
    assert.equal(await approve(guess, code), 'not_found')
  }
})

test('sending again or canceling kills the old link and hides the customer’s details', async () => {
  const job = await addJob()
  const first = await send(PAT, job)
  const second = await send(PAT, job)
  assert.deepEqual(Object.keys(await view(first.token)).sort(), ['business_name', 'contact', 'status'])
  assert.equal(await approve(first.token, first.code), 'cancelled')
  assert.equal((await as(PAT, `select public.cancel_quote($1) as r`, [second.quote_id]))[0].r, true)
  assert.equal(await approve(second.token, second.code), 'cancelled')
  assert.equal(await status(job), 'draft')
})

test('an expired quote can’t be approved', async () => {
  const job = await addJob()
  const { token, code, quote_id } = await send(PAT, job, { days: 1 })
  assert.equal((await view(token)).status, 'open')
  await db.query(`update public.quotes set good_until = (now() at time zone 'America/Los_Angeles')::date - 1 where id = $1`, [quote_id])
  assert.equal((await view(token)).status, 'expired')
  assert.equal(await approve(token, code), 'expired')
  assert.equal(await status(job), 'expired')
})

test('an approved quote is final', async () => {
  const job = await addJob()
  const { token, code, quote_id } = await send(PAT, job)
  await approve(token, code)
  await as(PAT, `update public.jobs set customer_name = 'Changed', notes = 'Changed' where id = $1`, [job])
  await as(PAT, `update public.contractors set business_name = 'Changed'`)
  const quote = await view(token)
  assert.deepEqual([quote.customer_name, quote.notes, quote.business_name], ['Sam', 'Mind the cat', 'Pat Painting'])
  await assert.rejects(send(PAT, job), /already approved/)
  assert.equal((await as(PAT, `select public.cancel_quote($1) as r`, [quote_id]))[0].r, false)
  assert.equal((await as(PAT, `delete from public.jobs returning id`)).length, 0)
})

test('won’t send with sample rates, missing names or a deposit over the limit', async () => {
  const job = await addJob()
  for (const bad of [{ deposit: 5851 }, { total: 5_000_000, deposit: 100_001 }, { total: 0, deposit: 0 }, { deposit: -1 }]) {
    await assert.rejects(send(PAT, job, bad), /violates check constraint/)
  }
  for (const days of [0, 366, null]) await assert.rejects(send(PAT, job, { days }), /1 to 365/)
  await as(PAT, `update public.jobs set customer_name = ' '`)
  await assert.rejects(send(PAT, job), /customer's name/)
  await as(PAT, `update public.contractors set business_name = ''`)
  await assert.rejects(send(PAT, job), /business name/)
  await as(PAT, `update public.contractors set rates_are_mine = false`)
  await assert.rejects(send(PAT, job), /your own rates/)
})

test('oversized or wrong-shaped jobs are refused', async () => {
  for (const rooms of [{}, 'x', Array(41).fill({}), [{ name: 'x'.repeat(20001) }]]) {
    await assert.rejects(as(PAT, `insert into public.jobs (rooms) values ($1)`, [JSON.stringify(rooms)]), /check constraint/)
  }
})

test('a job with no approval can be deleted, and its customer details go with it', async () => {
  const { token } = await send(PAT, await addJob())
  assert.equal((await as(PAT, `delete from public.jobs returning id`)).length, 1)
  assert.deepEqual(await view(token), { status: 'not_found' })
})
