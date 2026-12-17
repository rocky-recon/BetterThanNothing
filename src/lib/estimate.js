import { formatNumber } from './numbers.js'
import { PREP_WORK, SURFACES } from './painting.js'

// Turns a priced job into what the customer reads. No costs, rates or profit belong here.
export function workLines(price) {
  // A line with no title tells the estimate these are the contractor's own words.
  if (price.typed) return [{ title: '', work: price.work, size: '' }]
  return price.rooms.map((room) => {
    const surfaces = Object.keys(SURFACES).filter((key) => room.size[key] > 0).map((key) => SURFACES[key].toLowerCase())
    const coats = `${room.coats} ${room.coats === 1 ? 'coat' : 'coats'}`
    return {
      title: room.title,
      work: `Paint ${new Intl.ListFormat('en-US').format(surfaces)}, ${coats}. Prep: ${PREP_WORK[room.condition]}.`,
      size: [
        room.size.walls > 0 && `${formatNumber(Math.round(room.size.walls))} sq ft of walls`,
        room.size.ceiling > 0 && `${formatNumber(Math.round(room.size.ceiling))} sq ft of ceiling`,
        room.size.trim > 0 && `${formatNumber(Math.round(room.size.trim))} ft of trim`,
      ].filter(Boolean).join(', '),
    }
  })
}
export const isTyped = (lines) => lines.length === 1 && lines[0].title === ''
