import assert from 'node:assert/strict'
import { test } from 'node:test'
import { priceJob, sampleRates } from '../src/lib/painting.js'
import { MAX_ROOMS, NOTES_MAX, cleanJob, cleanSetup } from '../src/lib/storage.js'

test('junk in storage becomes a fresh start', () => {
  for (const junk of [null, 'x', 7, [], { rooms: 'x', customer: [], rates: 4 }]) {
    assert.deepEqual(cleanSetup(junk).rates, sampleRates())
    assert.equal(cleanSetup(junk).ratesAreMine, false)
    assert.equal(cleanJob(junk).rooms.length, 1)
  }
})

test('saved values are capped and unknown keys dropped', () => {
  const job = cleanJob({
    notes: 'n'.repeat(5000), extra: 1, homeAge: 'constructor',
    rooms: Array.from({ length: 500 }, () => ({ id: 1, condition: '__proto__', walls: 'yes', evil: 1 })),
  })
  assert.equal(job.notes.length, NOTES_MAX)
  assert.equal(job.extra, undefined)
  assert.equal(job.homeAge, '')
  assert.equal(job.rooms.length, MAX_ROOMS)
  assert.equal(new Set(job.rooms.map((r) => r.id)).size, MAX_ROOMS)
  assert.deepEqual([job.rooms[0].condition, job.rooms[0].walls, job.rooms[0].evil], ['good', true, undefined])
})

test('a saved job comes back with the same price', () => {
  const job = cleanJob({ rooms: [{ length: '14', width: '11', trim: true, condition: 'fair' }] })
  const back = cleanJob(JSON.parse(JSON.stringify(job)))
  assert.deepEqual(back, job)
  assert.equal(priceJob(back.rooms, sampleRates()).ok, true)
})

test('an emptied room list stays empty instead of inventing a room', () => {
  assert.equal(cleanJob({ rooms: [] }).rooms.length, 0)
})
