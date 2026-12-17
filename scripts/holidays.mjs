// Prints the holiday rows used by the database: node scripts/holidays.mjs 2026 2036
// Federal holidays apply everywhere ('US'), plus each state's own main ones. Checked against
// Nager.Date, the date-holidays package and California's official 2026 list.
import { pathToFileURL } from 'node:url'

const [SUN, MON, TUE, , THU, FRI, SAT] = [0, 1, 2, 3, 4, 5, 6]
const on = (month, day) => (year) => new Date(Date.UTC(year, month - 1, day))
const nth = (n, weekday, month) => (year) => {
  const first = on(month, 1)(year)
  return on(month, 1 + ((weekday - first.getUTCDay() + 7) % 7) + (n - 1) * 7)(year)
}
const last = (weekday, month) => (year) => {
  const end = on(month + 1, 0)(year)
  return on(month, end.getUTCDate() - ((end.getUTCDay() - weekday + 7) % 7))(year)
}
const shift = (rule, days) => (year) => new Date(rule(year).getTime() + days * 86_400_000)
/** Easter Sunday, by the standard (Meeus/Jones/Butcher) method. */
const easter = (y) => {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100
  const d = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30
  const e = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - d - (c % 4)) % 7
  const n = d + e - 7 * Math.floor((a + 11 * d + 22 * e) / 451) + 114
  return on(Math.floor(n / 31), (n % 31) + 1)(y)
}

// A federal holiday on a Saturday is observed on Friday, and one on a Sunday on Monday.
// Both days are listed, because some painters work weekends.
const FEDERAL_DATES = [
  ['New Year’s Day', on(1, 1)], ['Juneteenth', on(6, 19)], ['Independence Day', on(7, 4)],
  ['Veterans Day', on(11, 11)], ['Christmas Day', on(12, 25)],
]
const EVERYWHERE = [
  ['Martin Luther King Jr. Day', nth(3, MON, 1)], ['Presidents’ Day', nth(3, MON, 2)], ['Memorial Day', last(MON, 5)],
  ['Labor Day', nth(1, MON, 9)], ['Columbus Day or Indigenous Peoples’ Day', nth(2, MON, 10)],
  ['Thanksgiving Day', nth(4, THU, 11)],
  // Not federal, but a state holiday or common day off in most places.
  ['Day after Thanksgiving', shift(nth(4, THU, 11), 1)],
]
const BY_STATE = [
  ['Good Friday', shift(easter, -2), 'CT DE HI IN KY LA NC ND NJ TN'],
  ['Lincoln’s Birthday', on(2, 12), 'CT IL MO NY'],
  ['Mardi Gras', shift(easter, -47), 'LA'],
  ['Town Meeting Day', nth(1, TUE, 3), 'VT'],
  ['Prince Kūhiō Day', on(3, 26), 'HI'],
  ['Seward’s Day', last(MON, 3), 'AK'],
  ['Farmworkers Day', on(3, 31), 'CA'],
  ['Emancipation Day', on(4, 16), 'DC'],
  ['Patriots’ Day', nth(3, MON, 4), 'MA ME'],
  ['Arbor Day', last(FRI, 4), 'NE'],
  ['Truman Day', on(5, 8), 'MO'],
  ['King Kamehameha Day', on(6, 11), 'HI'],
  ['West Virginia Day', on(6, 20), 'WV'],
  ['Pioneer Day', on(7, 24), 'UT'],
  ['Victory Day', nth(2, MON, 8), 'RI'],
  ['Bennington Battle Day', on(8, 16), 'VT'],
  ['Statehood Day', nth(3, FRI, 8), 'HI'],
  ['Frances Xavier Cabrini Day', nth(1, MON, 10), 'CO'],
  ['Alaska Day', on(10, 18), 'AK'],
  ['Nevada Day', last(FRI, 10), 'NV'],
]

export function holidays(from, to) {
  const rows = new Map()
  const add = (date, region, name) => {
    const day = date.toISOString().slice(0, 10)
    const same = rows.get(day + region) // two can share a day, like Hawaii on March 26, 2027
    rows.set(day + region, [day, region, same ? `${same[2]} and ${name}` : name])
  }
  for (let year = from; year <= to; year++) {
    for (const [name, rule] of FEDERAL_DATES) {
      const day = rule(year)
      add(day, 'US', name)
      if (day.getUTCDay() === SAT) add(shift(() => day, -1)(), 'US', `${name} (observed)`)
      if (day.getUTCDay() === SUN) add(shift(() => day, 1)(), 'US', `${name} (observed)`)
    }
    for (const [name, rule] of EVERYWHERE) add(rule(year), 'US', name)
    for (const [name, rule, states] of BY_STATE) for (const state of states.split(' ')) add(rule(year), state, name)
  }
  return [...rows.values()].sort((a, b) => (a[0] + a[1] < b[0] + b[1] ? -1 : 1))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [from, to] = process.argv.slice(2).map(Number)
  console.log(holidays(from, to).map(([day, region, name]) => `  ('${day}', '${region}', '${name}')`).join(',\n') + ';')
}
