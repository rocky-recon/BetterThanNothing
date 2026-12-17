import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { holidays } from '../scripts/holidays.mjs'

const find = (year, name, region = 'US') => holidays(year, year).filter((h) => h[2].startsWith(name) && h[1] === region).map((h) => h[0])

test('moving holidays land on the right day', () => {
  assert.deepEqual(find(2026, 'Thanksgiving'), ['2026-11-26'])
  assert.deepEqual(find(2027, 'Memorial Day'), ['2027-05-31'])
  assert.deepEqual(find(2027, 'Good Friday', 'NJ'), ['2027-03-26'])
  assert.deepEqual(find(2026, 'Farmworkers', 'CA'), ['2026-03-31'])
  assert.deepEqual(find(2026, 'Farmworkers', 'TX'), [])
})

test('a weekend holiday lists the real day and the weekday it’s observed', () => {
  assert.deepEqual(find(2027, 'Christmas'), ['2027-12-24', '2027-12-25'])
  assert.deepEqual(find(2027, 'Independence'), ['2027-07-04', '2027-07-05'])
  assert.deepEqual(find(2028, 'New Year'), ['2027-12-31', '2028-01-01'])
})

test('holidays that share a day become one row, and the database has the same list', () => {
  const rows = holidays(2026, 2036)
  assert.equal(new Set(rows.map((r) => r[0] + r[1])).size, rows.length)
  assert.ok(rows.some((r) => r[0] === '2027-03-26' && r[1] === 'HI' && r[2].includes(' and ')))
  const sql = readFileSync(new URL('../supabase/migrations/20261216180000_schedule.sql', import.meta.url), 'utf8')
  for (const [day, region, name] of rows) assert.ok(sql.includes(`('${day}', '${region}', '${name}')`), day + region)
})
