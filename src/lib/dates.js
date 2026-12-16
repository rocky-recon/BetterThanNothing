export const longDate = (date) => date.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })
export const addDays = (date, days) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)
/** "2027-01-15" as that day here, not midnight in London (which shows as the day before). */
export const readDay = (text) => {
  const [year, month, day] = text.slice(0, 10).split('-').map(Number)
  return new Date(year, month - 1, day)
}
