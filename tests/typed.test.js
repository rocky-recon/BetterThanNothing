import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isTyped, workLines } from '../src/lib/estimate.js'
import { priceJob, sampleRates } from '../src/lib/painting.js'
import { hasContent, jobToRow, rowToJob } from '../src/lib/records.js'
import { cleanJob } from '../src/lib/storage.js'
import { TEMPLATE, TYPED_WORK_MAX, priceTyped } from '../src/lib/typed.js'

const typed = (typedWork, typedPrice) => cleanJob({ kind: 'typed', typedWork, typedPrice })
const price = (work, amount, rates = {}) => priceTyped(typed(work, amount), { ...sampleRates(), ...rates })

test('the contractor’s own price is used as typed', () => {
  const made = price('  Swap the panel  ', '$2,450.50')
  assert.deepEqual([made.ok, made.totalCents, made.depositCents, made.validDays], [true, 245050, 24505, 30])
  assert.deepEqual(workLines(made), [{ title: '', work: 'Swap the panel', size: '' }])
  assert.equal(isTyped(workLines(made)), true)
})

test('the deposit never passes the legal limit', () => {
  assert.equal(price('Big job', '50000').depositCents, 100000)
  assert.equal(price('Job', '99.99').depositCents, 999)
  assert.equal(price('Job', '500', { deposit: '0' }).depositCents, 0)
})

test('nothing unfinished gets a price', () => {
  for (const [work, amount] of [['', '100'], [' \n ', '100'], [TEMPLATE, '100'], ['Work', ''], ['Work', '0'], ['Work', 'about 500'], ['Work', '-5']]) {
    const made = price(work, amount)
    assert.equal(made.ok, false, `${work} ${amount}`)
    assert.equal(made.jobProblems.length, 1)
    assert.equal(made.totalCents, undefined)
  }
  assert.equal(price('Work', '100', { validDays: '' }).rateProblems.length, 1)
})

test('broken painting rates don’t stop a typed estimate', () => {
  assert.equal(price('Work', '100', { laborPerHour: '' }).ok, true)
})

test('typed work survives saving, is capped, and switching keeps the rooms', () => {
  const job = { ...cleanJob({ rooms: [{ length: '12', width: '10' }] }), kind: 'typed', typedWork: 'Line 1\nLine 2', typedPrice: '900' }
  assert.deepEqual(rowToJob(jobToRow(job)), job)
  assert.equal(priceJob(job.rooms, sampleRates()).ok, true)
  assert.equal(typed('x'.repeat(9000), '1').typedWork.length, TYPED_WORK_MAX)
  assert.equal(cleanJob({ kind: 'constructor' }).kind, 'rooms')
  assert.equal(hasContent(typed('Work', '')), true)
  assert.equal(hasContent(cleanJob(null)), false)
})

test('a measured estimate is never mistaken for a typed one', () => {
  const measured = priceJob(cleanJob({ rooms: [{ length: '12', width: '10' }] }).rooms, sampleRates())
  assert.equal(isTyped(workLines(measured)), false)
})
