export const longDate = (date) => date.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })
export const addDays = (date, days) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)
/** "2027-01-15" as that day here, not midnight in London (which shows as the day before). */
export const readDay = (text) => {
  const [year, month, day] = text.slice(0, 10).split('-').map(Number)
  return new Date(year, month - 1, day)
}
/** That day as "2027-01-15", in this device's time. */
export const dayKey = (date) =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((n) => String(n).padStart(2, '0')).join('-')
const show = (options) => (day) => readDay(day).toLocaleDateString('en-US', options)
/** "Friday, January 15" */
export const weekdayDate = show({ weekday: 'long', month: 'long', day: 'numeric' })
/** "Fri, Jan 15" */
export const shortDate = show({ weekday: 'short', month: 'short', day: 'numeric' })
/** Each day the work takes, or first to last when there are many. */
export function dayList(days) {
  if (days.length === 1) return weekdayDate(days[0])
  if (days.length > 4) return `${days.length} work days, ${shortDate(days[0])} to ${shortDate(days.at(-1))}`
  return new Intl.ListFormat('en-US').format(days.map(shortDate))
}
