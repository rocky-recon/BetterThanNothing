import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DEPOSIT_CAP_CENTS, MAIN_RATES, RATE_FIELDS, newRoom, priceJob, sampleRates } from '../src/lib/painting.js'
import { ceilQuarter, parseNumber } from '../src/lib/numbers.js'

const room = (changes = {}) => ({ ...newRoom(1), length: '12', width: '10', ...changes })
const rates = (changes = {}) => ({ ...sampleRates(), ...changes })

test('matches a room worked out by hand', () => {
  // Walls: 2 x (12 + 10) x 8 = 352, less a door (21) and a window (15) = 316 sq ft.
  // Prep: 316 / 100 x 10 min = 0.527 hr -> 0.75. Walls: 632 / 150 = 4.21 -> 4.25. Setup: 1.
  // Labor: 6 hr x $55 = $330. Paint: 632 / 350 -> 2 gal x $45 = $90. Supplies $25.
  // Markup: 20% of $115 = $23. Cost $468. Profit 25% = $117. Total $585. Deposit $58.50.
  const price = priceJob([room()], rates())
  assert.equal(price.ok, true)
  assert.equal(price.hours, 6)
  assert.equal(price.laborCents, 33000)
  assert.equal(price.materialCents, 11500)
  assert.equal(price.markupCents, 2300)
  assert.equal(price.profitCents, 11700)
  assert.equal(price.totalCents, 58500)
  assert.equal(price.depositCents, 5850)
})

test('ceiling and trim, worked out by hand', () => {
  // Ceiling 120 sq ft. Trim: 44 - 3 + 17 + 16 = 74 ft = 37 sq ft of paint.
  const { rooms, labor, materials } = priceJob([room({ walls: false, ceiling: true, trim: true })], rates())
  assert.deepEqual(rooms[0].size, { walls: 0, ceiling: 120, trim: 74 })
  const hours = Object.fromEntries(labor.map((l) => [l.label, l.hours]))
  assert.equal(hours.Ceilings, 2) // 240 / 120
  assert.equal(hours.Trim, 2.5) // 148 / 60 = 2.47
  assert.equal(hours.Walls, undefined)
  assert.deepEqual(materials.map((m) => m.gallons), [1, 1, undefined])
})

test('every line adds up to the total', () => {
  const price = priceJob(
    [room({ ceiling: true, condition: 'rough' }), room({ length: '17.5', trim: true, coats: '3', condition: 'fair' })],
    rates({ laborPerHour: '61.35', materialMarkup: '17.5', profit: '22.5' }),
  )
  const lines = [...price.labor, ...price.materials].reduce((t, l) => t + l.cents, 0)
  assert.equal(lines + price.markupCents + price.profitCents, price.totalCents)
  assert.ok([...price.labor, ...price.materials].every((l) => Number.isInteger(l.cents)))
})

test('paint is bought for the whole job, not rounded up in every room', () => {
  const small = room({ length: '5', width: '5', coats: '1' }) // 124 sq ft
  const price = priceJob([small, small], rates())
  assert.equal(price.materials[0].gallons, 1)
})

test('small jobs go up to the minimum', () => {
  const price = priceJob([room()], rates({ minimum: '900' }))
  assert.equal(price.minimumApplied, true)
  assert.equal(price.totalCents, 90000)
})

test('the deposit never passes 10% or $1,000', () => {
  const big = priceJob(Array.from({ length: 30 }, () => room({ length: '30', width: '30' })), rates())
  assert.ok(big.totalCents > 1_000_000)
  assert.equal(big.depositCents, DEPOSIT_CAP_CENTS)
  assert.equal(priceJob([room()], rates({ deposit: '11' })).ok, false)
})

test('gives no price when anything is missing or impossible', () => {
  const bad = [
    [], [room({ length: '' })], [room({ width: '-4' })], [room({ height: '1e3' })], [room({ doors: '1.5' })],
    [room({ walls: false })], [room({ length: '3', width: '3', doors: '5' })],
  ]
  for (const rooms of bad) {
    const price = priceJob(rooms, rates())
    assert.equal(price.ok, false)
    assert.equal(price.totalCents, undefined)
    assert.ok(price.jobProblems.length > 0)
  }
  assert.equal(priceJob([room()], rates({ laborPerHour: 'abc' })).rateProblems.length, 1)
})

test('the main rates are real fields, each listed once', () => {
  assert.equal(new Set(MAIN_RATES).size, 5)
  for (const key of MAIN_RATES) assert.ok(Object.hasOwn(RATE_FIELDS, key))
})

test('reads numbers the way people type them', () => {
  const limits = { min: 0, max: 5000 }
  assert.equal(parseNumber(' $1,250.50 ', limits).value, 1250.5)
  assert.equal(parseNumber('12.', limits).value, 12)
  assert.equal(parseNumber('.5', limits).value, 0.5)
  for (const raw of ['', '.', '12ft', 'NaN', 'Infinity', '0x10', '9999', null]) assert.ok(parseNumber(raw, limits).error)
  assert.equal(ceilQuarter(7), 7)
  assert.equal(ceilQuarter(0.1 + 0.2 + 0.2), 0.5)
})
