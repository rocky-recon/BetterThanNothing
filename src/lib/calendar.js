import { addDays, dayKey, readDay } from './dates.js'

// Makes a calendar file (.ics) in the browser. Nothing is sent to a calendar company.
const escapeText = (text) => text.replace(/[\\;,]/g, '\\$&').replace(/\r\n|\r|\n/g, '\\n')
const stamp = (day) => day.replaceAll('-', '')
/** Calendar lines may be at most 75 bytes; longer ones continue after a line break and a space. */
function fold(line) {
  const parts = ['']
  let bytes = 0
  for (const letter of line) {
    const size = new TextEncoder().encode(letter).length
    if (bytes + size > 73) { parts.push(''); bytes = 0 }
    parts[parts.length - 1] += letter
    bytes += size
  }
  return parts.join('\r\n ')
}

/** Days next to each other become one event, so a job over a weekend shows as two. */
export function calendarFile({ id, days, title, place = '', now = new Date() }) {
  const blocks = []
  for (const day of days) {
    const block = blocks.at(-1)
    if (block && dayKey(addDays(readDay(block.last), 1)) === day) block.last = day
    else blocks.push({ first: day, last: day })
  }
  const made = now.toISOString().replace(/[-:]|\.\d+/g, '')
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Better Than Nothing//EN',
    ...blocks.flatMap(({ first, last }) => [
      'BEGIN:VEVENT', `UID:${id}-${first}@better-than-nothing`, `DTSTAMP:${made}`,
      `DTSTART;VALUE=DATE:${stamp(first)}`, `DTEND;VALUE=DATE:${stamp(dayKey(addDays(readDay(last), 1)))}`,
      `SUMMARY:${escapeText(title)}`, ...(place ? [`LOCATION:${escapeText(place)}`] : []), 'END:VEVENT',
    ]), 'END:VCALENDAR', ''].map(fold).join('\r\n')
}

export function saveCalendar(details) {
  const url = URL.createObjectURL(new Blob([calendarFile(details)], { type: 'text/calendar' }))
  const link = Object.assign(document.createElement('a'), { href: url, download: 'painting.ics' })
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
