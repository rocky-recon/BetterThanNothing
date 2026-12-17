import assert from 'node:assert/strict'
import { test } from 'node:test'
import { calendarFile } from '../src/lib/calendar.js'
import { dayKey, dayList, readDay } from '../src/lib/dates.js'
import { rowToSetup, setupToRow } from '../src/lib/records.js'
import { cleanSetup } from '../src/lib/storage.js'

const now = new Date('2026-12-16T12:00:00Z')

test('the calendar file covers each run of days and ends the day after', () => {
  const file = calendarFile({ id: 'x', title: 'Paint', days: ['2026-12-31', '2027-01-01', '2027-01-04'], now })
  assert.equal(file.match(/BEGIN:VEVENT/g).length, 2)
  assert.match(file, /DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270102\r\n/)
  assert.match(file, /DTSTART;VALUE=DATE:20270104\r\nDTEND;VALUE=DATE:20270105\r\n/)
})

test('a name or address can’t add its own lines to the calendar file', () => {
  const file = calendarFile({ id: 'x', title: 'A\r\nEND:VCALENDAR', place: '1 Main St, Apt; 2\rURL:x ' + 'é'.repeat(90), days: ['2027-01-04'], now })
  assert.equal(file.match(/^END:VCALENDAR/gm).length, 1)
  assert.ok(!/^URL:/m.test(file))
  assert.ok(file.includes('1 Main St\\, Apt\\; 2'))
  for (const line of file.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75)
})

test('days read the same in every time zone', () => {
  assert.equal(dayKey(readDay('2027-03-14')), '2027-03-14')
  assert.equal(dayList(['2027-01-15']), 'Friday, January 15')
  assert.equal(dayList(['2027-01-15', '2027-01-18']), 'Fri, Jan 15 and Mon, Jan 18')
})

test('the schedule survives the trip to the database, and junk becomes safe defaults', () => {
  const schedule = { on: true, region: 'CA', workdays: [1, 6], daysOff: ['2027-01-05'], daysOpen: ['2027-02-15'] }
  assert.deepEqual(rowToSetup(setupToRow(cleanSetup({ schedule }))).schedule, schedule)
  const empty = { on: false, region: '', workdays: [1, 2, 3, 4, 5], daysOff: [], daysOpen: [] }
  for (const junk of [null, 'x', { on: true, region: '<b>', daysOff: ['soon', 4], daysOpen: {} }]) {
    assert.deepEqual(cleanSetup({ schedule: junk }).schedule, empty)
  }
  assert.equal(setupToRow(cleanSetup(null)).region, null)
})
