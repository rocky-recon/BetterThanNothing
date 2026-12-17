// Runs the migrations in a real Postgres (PGlite, in memory) and tries to break in.
// A small stand-in for Supabase provides its roles, default grants, users and auth.uid().
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { before, beforeEach, test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'

const FOLDER = new URL('../supabase/migrations/', import.meta.url)
const MIGRATIONS = readdirSync(FOLDER).sort().map((name) => readFileSync(new URL(name, FOLDER), 'utf8'))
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
  for (const migration of MIGRATIONS) await db.exec(migration)
  await db.exec('create table all_holidays as select * from public.holidays')
})
beforeEach(() => db.exec(`
  truncate auth.users cascade;
  truncate public.holidays;
  insert into public.holidays select * from all_holidays;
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
const save = async (who, id, job) =>
  (await as(who, `select public.save_job($1, $2) as id`, [id, JSON.stringify(job)]))[0].id
const addJob = (who = PAT) => save(who, null, { customer_name: 'Sam', notes: 'Mind the cat' })
const rows = async (table, job) => (await db.query(`select * from public.${table} where job_id = $1 order by id`, [job])).rows
const HOME = { customer_name: 'Sam', street: '12 Main St', city: 'Paso Robles', state: 'CA', zip: '93446' }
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
  assert.deepEqual(Object.keys(await view(token)).sort(), ['approved_at', 'approved_name', 'booked_days',
    'business_name', 'can_book', 'contact', 'customer_address', 'customer_name', 'deposit_cents', 'good_until', 'license', 'notes', 'sent_at', 'status',
    'total_cents', 'work', 'work_days'])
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
  for (const table of ['jobs', 'job_list', 'my_records', 'customer_contacts', 'customer_addresses']) assert.equal((await as(LEE, `select * from public.${table}`)).length, 0)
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
  for (const t of ['contractors', 'jobs', 'quotes', 'job_list', 'booked_days', 'holidays', 'regions',
    'customer_contacts', 'customer_addresses', 'my_records']) {
    await assert.rejects(as(null, `select * from public.${t}`), /permission denied/)
  }
  await assert.rejects(send(null, job), /permission denied/)
  await assert.rejects(save(null, job, HOME), /permission denied/)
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
  await save(PAT, job, { customer_name: 'Changed', street: '9 New St', notes: 'Changed' })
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
  await save(PAT, job, { customer_name: ' ' })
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
  const job = await save(PAT, null, HOME)
  const { token } = await send(PAT, job)
  await save(PAT, job, { ...HOME, customer_name: 'Sam Lee' }) // a second, unsent name row
  assert.equal((await as(PAT, `delete from public.jobs returning id`)).length, 1)
  assert.deepEqual(await view(token), { status: 'not_found' })
  for (const table of ['customer_contacts', 'customer_addresses']) assert.deepEqual(await rows(table, job), [])
})

// ---------------------------------------------------------------- Customer details

test('customer details live in their own tables, and jobs and quotes hold none', async () => {
  const job = await save(PAT, null, HOME)
  await send(PAT, job)
  const columns = (await db.query(`select column_name from information_schema.columns
    where table_schema = 'public' and table_name in ('jobs', 'quotes')`)).rows.map((r) => r.column_name)
  for (const c of ['customer_name', 'customer_address', 'name', 'street', 'city', 'state', 'zip']) assert.ok(!columns.includes(c), c)
  assert.equal((await rows('customer_contacts', job)).length, 1)
  assert.equal((await rows('customer_addresses', job)).length, 1)
  assert.equal((await as(PAT, 'select customer_address from public.job_list'))[0].customer_address, '12 Main St, Paso Robles, CA 93446')
})

test('edits before sending change the same row; after sending they add a new one', async () => {
  const job = await save(PAT, null, HOME)
  await save(PAT, job, { ...HOME, street: '14 Main St' })
  assert.equal((await rows('customer_addresses', job)).length, 1)
  const { token } = await send(PAT, job)
  await save(PAT, job, { ...HOME, customer_name: 'Sam Lee', street: '16 Main St' })
  assert.equal((await rows('customer_contacts', job)).length, 2)
  assert.equal((await rows('customer_addresses', job)).length, 2)
  const quote = await view(token)
  assert.deepEqual([quote.customer_name, quote.customer_address], ['Sam', '14 Main St, Paso Robles, CA 93446'])
  // Even going straight at the tables, what a quote points to can't be changed or deleted.
  assert.equal((await as(PAT, `update public.customer_contacts set name = 'X' where name = 'Sam' returning id`)).length, 0)
  assert.equal((await as(PAT, `update public.customer_addresses set street = 'X' where street = '14 Main St' returning id`)).length, 0)
  await assert.rejects(as(PAT, 'delete from public.customer_contacts'), /permission denied/)
  await assert.rejects(as(PAT, 'delete from public.customer_addresses'), /permission denied/)
  const again = await send(PAT, job)
  assert.equal((await view(again.token)).customer_name, 'Sam Lee')
  await save(PAT, job, { ...HOME, customer_name: 'Sam Lee', street: '16 Main St' }) // nothing changed, so nothing added
  assert.equal((await rows('customer_contacts', job)).length, 2)
  assert.equal((await rows('customer_addresses', job)).length, 2)
})

test('nobody else can read, add or change a customer’s details', async () => {
  const job = await save(PAT, null, HOME)
  for (const t of ['customer_contacts', 'customer_addresses', 'my_records']) {
    assert.equal((await as(LEE, `select * from public.${t}`)).length, 0)
    assert.equal((await as(STRANGER, `select * from public.${t}`)).length, 0)
  }
  await assert.rejects(as(LEE, `insert into public.customer_contacts (job_id, name) values ($1, 'X')`, [job]), /row-level security/)
  await assert.rejects(as(LEE, `insert into public.customer_addresses (job_id, street) values ($1, 'X')`, [job]), /row-level security/)
  await assert.rejects(as(PAT, `insert into public.customer_contacts (job_id, contractor_id, name) values ($1, $2, 'X')`, [job, LEE]),
    /permission denied/)
  assert.equal((await as(LEE, `update public.customer_contacts set name = 'X' returning id`)).length, 0)
  assert.equal((await as(LEE, `update public.customer_addresses set street = 'X' returning id`)).length, 0)
  await assert.rejects(save(LEE, job, { customer_name: 'X' }), /Job not found/)
  await assert.rejects(save(STRANGER, job, { customer_name: 'X' }), /Job not found/)
  assert.equal((await rows('customer_contacts', job))[0].name, 'Sam')
  assert.equal((await rows('customer_addresses', job))[0].street, '12 Main St')
})

test('names and addresses are checked, and a bad save leaves nothing behind', async () => {
  for (const bad of [{ state: 'ca' }, { state: 'CAL' }, { zip: '9344a' }, { zip: '1'.repeat(11) },
    { street: 'x'.repeat(161) }, { city: 'x'.repeat(61) }, { customer_name: 'x'.repeat(81) }]) {
    await assert.rejects(save(PAT, null, { ...HOME, ...bad }), /check constraint/)
  }
  for (const bad of [null, [], 'x']) await assert.rejects(save(PAT, null, bad), /not valid/)
  assert.equal((await db.query('select count(*)::int as n from public.jobs')).rows[0].n, 0)
})

test('my records shows each job in one place, including what the quote went out with', async () => {
  const job = await save(PAT, null, { ...HOME, notes: 'Mind the cat' })
  const { token, code } = await send(PAT, job)
  await approve(token, code, 'Sam Sample')
  await save(PAT, job, { ...HOME, street: '20 Oak St', notes: 'Mind the cat' })
  const [record] = await as(PAT, 'select * from public.my_records')
  assert.equal(record.customer_name, 'Sam')
  assert.deepEqual([record.street, record.city, record.state, record.zip], ['20 Oak St', 'Paso Robles', 'CA', '93446'])
  assert.equal(record.customer_address, '20 Oak St, Paso Robles, CA 93446')
  assert.deepEqual([record.sent_name, record.sent_address], ['Sam', '12 Main St, Paso Robles, CA 93446'])
  assert.deepEqual([record.status, record.approved_name, record.total_cents, record.deposit_cents], ['approved', 'Sam Sample', 58500, 5850])
  assert.deepEqual(record.work, WORK)
  assert.equal(record.notes, 'Mind the cat')
  const [draft] = await as(PAT, 'select * from public.my_records where id = $1', [await save(PAT, null, {})])
  assert.deepEqual([draft.status, draft.customer_name, draft.customer_address, draft.sent_name], ['draft', '', '', null])
})

test('moving to the new tables keeps every name and address a quote went out with', async () => {
  const old = new PGlite()
  await old.exec(SUPABASE_STANDIN)
  for (const migration of MIGRATIONS.slice(0, -1)) await old.exec(migration)
  const [A, B, C] = ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc']
  const quote = (job, name, address, hash, cancelled) => `insert into public.quotes (job_id, contractor_id, business_name, contact,
    license, customer_name, customer_address, notes, work, total_cents, deposit_cents, good_until, token_hash, code_hash, cancelled_at, sent_at)
    values ('${job}', '${PAT}', 'Pat Painting', '', '', '${name}', '${address}', '', '[]', 100, 0, current_date, '\\x0${hash}', '\\x00',
            ${cancelled ? 'now()' : 'null'}, now() - interval '${hash} hours');`
  await old.exec(`
    insert into auth.users values ('${PAT}');
    insert into public.contractors (id) values ('${PAT}');
    insert into public.jobs (id, contractor_id, customer_name, customer_address)
      values ('${A}', '${PAT}', 'Sam', '12 Main St'), ('${B}', '${PAT}', 'Lee', ''), ('${C}', '${PAT}', '', '');
    ${quote(A, 'Sam S', '1 Old Rd', 2, true)}
    ${quote(A, 'Sam', '12 Main St', 1, false)}
  `)
  await old.exec(MIGRATIONS.at(-1))
  const names = async (job) => (await old.query(`select name from public.customer_contacts where job_id = $1 order by id`, [job])).rows.map((r) => r.name)
  const streets = async (job) => (await old.query(`select street from public.customer_addresses where job_id = $1 order by id`, [job])).rows.map((r) => r.street)
  assert.deepEqual([await names(A), await streets(A)], [['Sam S', 'Sam'], ['1 Old Rd', '12 Main St']])
  assert.deepEqual([await names(B), await streets(B)], [['Lee'], []])
  assert.deepEqual([await names(C), await streets(C)], [[], []])
  const sent = (await old.query(`select c.name, a.street from public.quotes q join public.customer_contacts c on c.id = q.contact_id
    join public.customer_addresses a on a.id = q.address_id order by q.sent_at`)).rows
  assert.deepEqual(sent.map((r) => [r.name, r.street]), [['Sam S', '1 Old Rd'], ['Sam', '12 Main St']])
  await old.close()
})

// ---------------------------------------------------------------- Scheduling

const iso = (day) => new Date(day).toISOString().slice(0, 10)
const plus = (day, n) => iso(Date.parse(day) + n * 86_400_000)
const today = async () => iso((await db.query(`select (now() at time zone 'America/Los_Angeles')::date as d`)).rows[0].d)
const EVERY_DAY = '{0,1,2,3,4,5,6}'
const setUp = (who, { workdays = EVERY_DAY, off = '{}', open = '{}', region = 'CA', on = true } = {}) =>
  as(who, `update public.contractors set booking_on = $1, region = $2, workdays = $3, days_off = $4, days_open = $5 where id = $6`,
    [on, region, workdays, off, open, who])
const approved = async (who = PAT, workDays = 1) => {
  const job = await addJob(who)
  const sent = (await as(who, `select * from public.send_quote($1, $2, 58500, 5850, 30, $3)`, [job, JSON.stringify(WORK), workDays]))[0]
  assert.equal(await approve(sent.token, sent.code), 'approved')
  return { job, ...sent }
}
const openDays = async (token) => (await as(null, `select public.open_days($1) as d`, [token]))[0].d
const book = async ({ token, code }, day) => (await as(null, `select public.book_day($1, $2, $3) as r`, [token, code, day]))[0].r
const move = async (who, quote, day) => (await as(who, `select public.set_start_day($1, $2) as r`, [quote, day]))[0].r
const holiday = async (region = 'US') => iso((await db.query(
  `select min(day) as d from public.holidays where region = $1 and day > current_date + 3`, [region])).rows[0].d)
const clearHolidays = () => db.exec('delete from public.holidays')

test('a customer books a day, from tomorrow on', async () => {
  await setUp(PAT)
  const quote = await approved()
  const days = await openDays(quote.token)
  const first = plus(await today(), 1)
  assert.ok(days.length > 60)
  assert.ok(days.every(([day]) => day >= first && day <= plus(first, 89)))
  assert.equal(await book(quote, await today()), 'taken')
  assert.equal(await book(quote, plus(first, 200)), 'taken')
  assert.equal(await book(quote, null), 'taken')
  assert.equal(await book(quote, days[0][0]), 'booked')
  assert.deepEqual((await view(quote.token)).booked_days, days[0])
  const row = (await as(PAT, 'select booked_days from public.job_list where id = $1', [quote.job]))[0]
  assert.deepEqual(row.booked_days.map(iso), days[0])
  assert.equal(await book(quote, days[5][0]), 'booked') // a second try changes nothing
  assert.deepEqual((await view(quote.token)).booked_days, days[0])
})

test('two customers can’t get the same day, but two painters can work it', async () => {
  await setUp(PAT)
  await setUp(LEE)
  const [one, two, other] = [await approved(), await approved(), await approved(LEE)]
  const day = (await openDays(one.token))[3][0]
  assert.equal(await book(one, day), 'booked')
  assert.ok(!(await openDays(two.token)).flat().includes(day))
  assert.equal(await book(two, day), 'taken')
  assert.equal(await book(other, day), 'booked')
})

test('booked days can’t be doubled even if the check is skipped', async () => {
  await setUp(PAT)
  const [one, two] = [await approved(), await approved()]
  await book(one, (await openDays(one.token))[0][0])
  await assert.rejects(db.query(
    'insert into public.booked_days select contractor_id, day, $1 from public.booked_days', [two.quote_id]), /duplicate key/)
})

test('a longer job takes working days in a row and never jumps over another job', async () => {
  await clearHolidays()
  await setUp(PAT)
  const [short, long] = [await approved(), await approved(PAT, 3)]
  const first = plus(await today(), 1)
  const middle = plus(first, 10)
  assert.equal(await book(short, middle), 'booked')
  const starts = (await openDays(long.token)).map(([day]) => day)
  for (const back of [0, 1, 2]) assert.ok(!starts.includes(plus(middle, -back)))
  assert.ok(starts.includes(plus(middle, -3)) && starts.includes(plus(middle, 1)))
  assert.equal(await book(long, plus(middle, 1)), 'booked')
  assert.deepEqual((await view(long.token)).booked_days, [1, 2, 3].map((n) => plus(middle, n)))
})

test('only working days are open, and a long job carries over the weekend', async () => {
  await clearHolidays()
  await setUp(PAT, { workdays: '{1,2,3,4,5}' })
  const days = await openDays((await approved(PAT, 2)).token)
  assert.ok(days.flat().every((day) => ![0, 6].includes(new Date(day).getUTCDay())))
  const friday = days.find(([day]) => new Date(day).getUTCDay() === 5)
  assert.equal(friday[1], plus(friday[0], 3))
})

test('holidays and days off are closed unless the painter says they’re working', async () => {
  await setUp(PAT)
  const { token } = await approved()
  const day = await holiday()
  const has = async (which) => (await openDays(token)).flat().includes(which)
  assert.equal(await has(day), false)
  await setUp(PAT, { open: `{${day}}` })
  assert.equal(await has(day), true)
  await setUp(PAT, { open: `{${day}}`, off: `{${day}}` }) // a day off always wins
  assert.equal(await has(day), false)
})

test('a state holiday closes the day only in that state', async () => {
  const day = plus(await today(), 20)
  await clearHolidays()
  await db.query(`insert into public.holidays values ($1, 'CA', 'Test Day')`, [day])
  const { token } = await approved()
  await setUp(PAT, { region: 'CA' })
  assert.ok(!(await openDays(token)).flat().includes(day))
  await setUp(PAT, { region: 'TX' })
  assert.ok((await openDays(token)).flat().includes(day))
})

test('booking needs an approved quote, the right code and booking turned on', async () => {
  await setUp(PAT)
  const job = await addJob()
  const waiting = await send(PAT, job)
  assert.deepEqual(await openDays(waiting.token), [])
  const day = plus(await today(), 9)
  assert.equal(await book(waiting, day), 'not_found')
  assert.equal(await book({ token: 'nope', code: '123456' }, day), 'not_found')
  const quote = await approved()
  assert.equal(await book({ ...quote, code: wrong(quote.code) }, day), 'wrong_code')
  assert.equal(await book({ ...quote, code: null }, day), 'wrong_code')
  await setUp(PAT, { on: false })
  assert.deepEqual(await openDays(quote.token), [])
  assert.equal(await book(quote, day), 'off')
  for (let i = 0; i < 3; i++) await book({ ...quote, code: wrong(quote.code) }, day)
  await setUp(PAT)
  assert.equal(await book(quote, day), 'locked')
  assert.equal(await move(PAT, quote.quote_id, (await openDays(quote.token))[0][0]), true) // the painter still can
})

test('the painter can move or clear a booking, and a failed move keeps the old day', async () => {
  await clearHolidays()
  await setUp(PAT)
  const [one, two] = [await approved(PAT, 2), await approved()]
  const days = (await openDays(one.token)).map(([day]) => day)
  await book(one, days[0])
  await book(two, days[10])
  assert.equal(await move(PAT, one.quote_id, days[10]), false)
  assert.deepEqual((await view(one.token)).booked_days, [days[0], days[1]])
  assert.equal(await move(PAT, one.quote_id, days[1]), true) // may overlap its own old days
  assert.deepEqual((await view(one.token)).booked_days, [days[1], days[2]])
  assert.equal(await move(PAT, one.quote_id, null), true)
  assert.deepEqual((await view(one.token)).booked_days, [])
})

test('nobody else can see or change a painter’s schedule', async () => {
  await setUp(PAT)
  const quote = await approved()
  const day = (await openDays(quote.token))[0][0]
  await book(quote, day)
  assert.equal((await as(LEE, 'select * from public.booked_days')).length, 0)
  await assert.rejects(move(LEE, quote.quote_id, null), /not found/)
  await assert.rejects(as(LEE, 'select public.my_open_days($1)', [quote.quote_id]), /not found/)
  await assert.rejects(move(null, quote.quote_id, null), /permission denied/)
  for (const sql of ['delete from public.booked_days', 'update public.booked_days set day = day + 1',
    `insert into public.holidays values (current_date, 'US', 'x')`, 'update public.quotes set work_days = 1',
    'select public.open_starts(null)', 'select public.take_days(null, null)', 'select public.starts_json(null)']) {
    await assert.rejects(as(PAT, sql), /permission denied/, sql)
    await assert.rejects(as(null, sql), /permission denied/, sql)
  }
})

test('schedule settings that make no sense are refused', async () => {
  await assert.rejects(setUp(PAT, { region: null }), /check constraint/)
  await assert.rejects(setUp(PAT, { region: 'ZZ' }), /foreign key/)
  await assert.rejects(setUp(PAT, { workdays: '{7}' }), /check constraint/)
  await assert.rejects(setUp(PAT, { off: '{NULL}' }), /check constraint/)
  const job = await addJob()
  for (const days of [0, 31, null]) {
    await assert.rejects(as(PAT, 'select * from public.send_quote($1, $2, 58500, 5850, 30, $3)', [job, JSON.stringify(WORK), days]), /1 to 30/)
  }
  await setUp(PAT, { workdays: '{}' })
  assert.deepEqual(await openDays((await approved()).token), [])
})

// ---------------------------------------------------------------- Typed estimates

const addTyped = (work = ' Swap the panel\nHaul away the old one\n', who = PAT) =>
  save(who, null, { customer_name: 'Sam', notes: 'Old note', kind: 'typed', typed_work: work, typed_price: '585' })

test('a typed estimate sends the saved words, whatever the request says', async () => {
  const { token, code } = await send(PAT, await addTyped(), { work: [{ title: 'Fake', work: 'Fake', size: '' }] })
  const quote = await view(token)
  assert.deepEqual(quote.work, [{ title: '', work: 'Swap the panel\nHaul away the old one', size: '' }])
  assert.equal(quote.notes, '') // written for the measured form, so never sent unseen
  assert.equal(await approve(token, code), 'approved')
})

test('a typed estimate needs words and a business name, but not painting rates', async () => {
  await as(PAT, 'update public.contractors set rates_are_mine = false')
  assert.ok((await send(PAT, await addTyped())).token)
  await assert.rejects(send(PAT, await addJob()), /your own rates/)
  await assert.rejects(send(PAT, await addTyped(' \n\t ')), /Describe the work/)
  await assert.rejects(send(PAT, await addTyped(), { total: 1000, deposit: 101 }), /check constraint/)
  await as(PAT, `update public.contractors set business_name = ''`)
  await assert.rejects(send(PAT, await addTyped()), /business name/)
})

test('typed estimates stay private, sized and of a known kind', async () => {
  const job = await addTyped()
  assert.equal((await as(LEE, 'select typed_work from public.jobs')).length, 0)
  assert.equal((await as(LEE, `update public.jobs set typed_price = '1' returning id`)).length, 0)
  await assert.rejects(send(LEE, job), /Job not found/)
  await assert.rejects(send(null, job), /permission denied/)
  await assert.rejects(as(null, 'select typed_work from public.jobs'), /permission denied/)
  await assert.rejects(addTyped('x'.repeat(4001)), /check constraint/)
  await assert.rejects(as(PAT, `update public.jobs set kind = 'other'`), /check constraint/)
})
