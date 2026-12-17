import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readDay } from '../src/lib/dates.js'
import { newRoom } from '../src/lib/painting.js'
import { hasContent, jobToRow, rowToJob, rowToSetup, setupToRow } from '../src/lib/records.js'
import { createSaver } from '../src/lib/saver.js'
import { cleanJob, cleanSetup } from '../src/lib/storage.js'

const setUp = (save) => {
  const status = []
  return { status, saver: createSaver({ save, delay: 5, onStatus: (s) => status.push(s) }) }
}
const pause = (ms) => new Promise((done) => setTimeout(done, ms))

test('quick edits become one save of the newest', async () => {
  const saved = []
  const { saver, status } = setUp(async (key, value) => saved.push([key, value]))
  for (const n of [1, 2, 3]) saver.schedule('a', n)
  await pause(40)
  assert.deepEqual(saved, [['a', 3]])
  assert.equal(status.at(-1), 'saved')
})

test('saving with nothing to save doesn’t block later saves', async () => {
  const saved = []
  const { saver } = setUp(async (key, value) => saved.push(value))
  assert.equal(await saver.flush(), true)
  saver.schedule('a', 1)
  await pause(40)
  assert.deepEqual(saved, [1])
})

test('an edit made during a save is saved after it, never at the same time', async () => {
  const saved = []
  let active = 0
  const { saver } = setUp(async (key, value) => {
    assert.equal(++active, 1)
    await pause(10)
    active--
    saved.push(value)
  })
  saver.schedule('a', 1)
  const first = saver.flush()
  await pause(2)
  saver.schedule('a', 2)
  saver.schedule('b', 3)
  assert.equal(await first, true)
  assert.deepEqual(saved, [1, 2, 3])
})

test('a failed save is reported and kept for another try', async () => {
  let online = false
  const saved = []
  const { saver, status } = setUp(async (key, value) => {
    if (!online) throw new Error('offline')
    saved.push(value)
  })
  saver.schedule('a', 1)
  assert.equal(await saver.flush(), false)
  assert.equal(status.at(-1), 'error')
  online = true
  assert.equal(await saver.flush(), true)
  assert.deepEqual(saved, [1])
})

test('jobs and setups survive the trip to the database and back', () => {
  const job = cleanJob({ customer: { name: 'Sam', street: '1 A St', city: 'Paso Robles', state: 'CA', zip: '93446' }, homeAge: 'before', notes: 'Hi', rooms: [{ ...newRoom(1), length: '12' }] })
  assert.deepEqual(rowToJob(jobToRow(job)), job)
  const setup = cleanSetup({ business: { name: 'Pat' }, rates: { profit: '30' }, ratesAreMine: true })
  assert.deepEqual(rowToSetup(setupToRow(setup)), setup)
  assert.equal(hasContent(cleanJob(null)), false)
  assert.equal(hasContent(job), true)
})

test('a good-until day stays the same day in every time zone', () => {
  for (const text of ['2027-01-15', '2027-01-15T00:00:00.000Z']) assert.equal(readDay(text).getDate(), 15)
})
