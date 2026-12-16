import { ceilQuarter, ceilWhole, formatCents, formatNumber, parseNumber } from './numbers.js'

// Interior painting: the questions, the painter's rates, and the price.
// The painter's own rates set the price. Every line carries the sum behind it.

// Typical opening sizes, in feet. Shown to the painter in the app and the README.
const DOOR = { area: 21, width: 3, frame: 17 } // 3 x 7
const WINDOW = { area: 15, frame: 16 } // 3 x 5
const TRIM_SQFT_PER_FOOT = 0.5

// California: a home-improvement down payment can't be more than $1,000 or 10%, whichever is less.
export const DEPOSIT_CAP_CENTS = 100_000

export const CONDITIONS = {
  good: 'Good: light sanding and dusting',
  fair: 'Fair: nail holes and small cracks',
  rough: 'Rough: peeling or lots of patching',
}

// What the customer reads: the work we'll do, not what's wrong with their walls.
export const PREP_WORK = {
  good: 'light sanding and dusting',
  fair: 'filling nail holes and small cracks, then sanding',
  rough: 'scraping, patching and sanding',
}

export const ROOM_FIELDS = {
  length: { label: 'Length', unit: 'ft', min: 1, max: 200 },
  width: { label: 'Width', unit: 'ft', min: 1, max: 200 },
  height: { label: 'Ceiling height', unit: 'ft', min: 6, max: 30 },
  doors: { label: 'Doors', min: 0, max: 30, whole: true },
  windows: { label: 'Windows', min: 0, max: 50, whole: true },
  coats: { label: 'Coats', min: 1, max: 4, whole: true },
}

export const SURFACES = { walls: 'Walls', ceiling: 'Ceiling', trim: 'Trim' }

// `sample` values are placeholders, not market prices.
export const RATE_GROUPS = [
  {
    title: 'Labor',
    fields: {
      laborPerHour: { label: 'Labor, per hour', unit: '$', min: 1, max: 500, sample: '55' },
      wallSpeed: { label: 'Wall you can paint in an hour, one coat', unit: 'sq ft', min: 10, max: 2000, sample: '150' },
      ceilingSpeed: { label: 'Ceilings, one coat', unit: 'sq ft / hr', min: 10, max: 2000, sample: '120' },
      trimSpeed: { label: 'Trim, one coat', unit: 'ft / hr', min: 5, max: 1000, sample: '60' },
      roomSetup: { label: 'Set up and clean up, per room', unit: 'hr', min: 0, max: 40, sample: '1' },
    },
  },
  {
    title: 'Prep time for every 100 sq ft',
    fields: {
      prepGood: { label: 'Good condition', unit: 'min', min: 0, max: 600, sample: '10' },
      prepFair: { label: 'Fair condition', unit: 'min', min: 0, max: 600, sample: '25' },
      prepRough: { label: 'Rough condition', unit: 'min', min: 0, max: 600, sample: '60' },
    },
  },
  {
    title: 'Paint and supplies',
    fields: {
      wallPaint: { label: 'Wall paint, per gallon', unit: '$', min: 0, max: 500, sample: '45' },
      ceilingPaint: { label: 'Ceiling paint, per gallon', unit: '$', min: 0, max: 500, sample: '35' },
      trimPaint: { label: 'Trim paint, per gallon', unit: '$', min: 0, max: 500, sample: '60' },
      coverage: { label: 'One gallon covers', unit: 'sq ft', min: 50, max: 800, sample: '350' },
      supplies: { label: 'Tape, plastic, rollers, per room', unit: '$', min: 0, max: 1000, sample: '25' },
      materialMarkup: { label: 'Markup on paint and supplies', unit: '%', min: 0, max: 200, sample: '20' },
    },
  },
  {
    title: 'Business',
    fields: {
      profit: { label: 'Overhead and profit', unit: '%', min: 0, max: 200, sample: '25' },
      minimum: { label: 'Smallest job you take', unit: '$', min: 0, max: 50000, sample: '350' },
      deposit: { label: 'Deposit (California allows up to 10%, and no more than $1,000)', unit: '%', min: 0, max: 10, sample: '10' },
      validDays: { label: 'Estimate is good for', unit: 'days', min: 1, max: 365, whole: true, sample: '30' },
    },
  },
]
export const RATE_FIELDS = Object.assign({}, ...RATE_GROUPS.map((g) => g.fields))
/** Asked first. The rest sit under More settings. */
export const MAIN_RATES = ['laborPerHour', 'wallSpeed', 'wallPaint', 'profit', 'minimum']
export const sampleRates = () =>
  Object.fromEntries(Object.entries(RATE_FIELDS).map(([key, f]) => [key, f.sample]))

export const newRoom = (id) => ({
  id, name: '', length: '', width: '', height: '8', doors: '1', windows: '1', coats: '2',
  walls: true, ceiling: false, trim: false, condition: 'good',
})

export const roomTitle = (room, index) => room.name.trim() || `Room ${index + 1}`

function readFields(fields, source, where, problems) {
  const values = {}
  for (const [key, field] of Object.entries(fields)) {
    const result = parseNumber(source[key], field)
    if (result.error) problems.push(`${where}, ${field.label}: ${result.error.toLowerCase()}`)
    else values[key] = result.value
  }
  return values
}

/** Areas and lengths for one room whose numbers have already been checked. */
export function measureRoom(n, surfaces) {
  const perimeter = 2 * (n.length + n.width)
  return {
    walls: surfaces.walls ? perimeter * n.height - n.doors * DOOR.area - n.windows * WINDOW.area : 0,
    ceiling: surfaces.ceiling ? n.length * n.width : 0,
    trim: surfaces.trim
      ? Math.max(0, perimeter - n.doors * DOOR.width) + n.doors * DOOR.frame + n.windows * WINDOW.frame
      : 0,
  }
}

/**
 * Prices a whole job. Never guesses: if any number is missing or out of range it returns
 * the list of problems and no price.
 */
export function priceJob(rooms, rawRates) {
  const rateProblems = []
  const rates = readFields(RATE_FIELDS, rawRates, 'Your rates', rateProblems)
  const jobProblems = []
  if (rooms.length === 0) jobProblems.push('Add at least one room')

  const measured = rooms.map((room, i) => {
    const title = roomTitle(room, i)
    const before = jobProblems.length
    const n = readFields(ROOM_FIELDS, room, title, jobProblems)
    if (!Object.keys(SURFACES).some((s) => room[s])) jobProblems.push(`${title}: pick walls, ceiling or trim`)
    if (jobProblems.length > before) return null
    const size = measureRoom(n, room)
    if (room.walls && size.walls <= 0) {
      jobProblems.push(`${title}: the doors and windows take up more space than the walls`)
      return null
    }
    return { title, size, coats: n.coats, condition: room.condition }
  })

  if (jobProblems.length || rateProblems.length) return { ok: false, jobProblems, rateProblems }

  const sum = (pick) => measured.reduce((total, room) => total + pick(room), 0)
  const perHour = Math.round(rates.laborPerHour * 100)
  const labor = []
  const addLabor = (label, exactHours, detail) => {
    if (exactHours <= 0) return
    const hours = ceilQuarter(exactHours)
    labor.push({
      label, hours, cents: Math.round(hours * perHour),
      detail: `${detail}, rounded up to ${formatNumber(hours)} hr × ${formatCents(perHour)}`,
    })
  }

  const prepRate = { good: rates.prepGood, fair: rates.prepFair, rough: rates.prepRough }
  const paintable = (r) => r.size.walls + r.size.ceiling + r.size.trim * TRIM_SQFT_PER_FOOT
  for (const condition of Object.keys(CONDITIONS)) {
    const area = sum((r) => (r.condition === condition ? paintable(r) : 0))
    addLabor(`Prep, ${condition} condition`, (area / 100) * prepRate[condition] / 60,
      `${formatNumber(area)} sq ft at ${formatNumber(prepRate[condition])} min per 100 sq ft`)
  }

  const materials = []
  const kinds = [
    { key: 'walls', label: 'Walls', paint: 'Wall paint', speed: rates.wallSpeed, unit: 'sq ft', price: rates.wallPaint, sqft: 1 },
    { key: 'ceiling', label: 'Ceilings', paint: 'Ceiling paint', speed: rates.ceilingSpeed, unit: 'sq ft', price: rates.ceilingPaint, sqft: 1 },
    { key: 'trim', label: 'Trim', paint: 'Trim paint', speed: rates.trimSpeed, unit: 'ft', price: rates.trimPaint, sqft: TRIM_SQFT_PER_FOOT },
  ]
  for (const kind of kinds) {
    const coated = sum((r) => r.size[kind.key] * r.coats) // size x coats, e.g. 400 sq ft x 2
    if (coated <= 0) continue
    addLabor(kind.label, coated / kind.speed,
      `${formatNumber(coated)} ${kind.unit} counting every coat ÷ ${formatNumber(kind.speed)} ${kind.unit} per hr`)
    const area = coated * kind.sqft
    const gallons = ceilWhole(area / rates.coverage)
    const each = Math.round(kind.price * 100)
    materials.push({
      label: kind.paint, gallons, cents: gallons * each,
      detail: `${formatNumber(area)} sq ft ÷ ${formatNumber(rates.coverage)} per gallon, rounded up to ${gallons} gal × ${formatCents(each)}`,
    })
  }
  addLabor('Set up and clean up', rates.roomSetup * rooms.length,
    `${rooms.length} ${rooms.length === 1 ? 'room' : 'rooms'} × ${formatNumber(rates.roomSetup)} hr`)

  const suppliesEach = Math.round(rates.supplies * 100)
  materials.push({
    label: 'Supplies', cents: suppliesEach * rooms.length,
    detail: `${rooms.length} ${rooms.length === 1 ? 'room' : 'rooms'} × ${formatCents(suppliesEach)}`,
  })

  const add = (lines) => lines.reduce((total, line) => total + line.cents, 0)
  const percent = (cents, pct) => Math.round((cents * pct) / 100)
  const laborCents = add(labor)
  const materialCents = add(materials)
  const markupCents = percent(materialCents, rates.materialMarkup)
  const costCents = laborCents + materialCents + markupCents
  const profitCents = percent(costCents, rates.profit)
  const workedOutCents = costCents + profitCents
  const minimumCents = Math.round(rates.minimum * 100)
  const totalCents = Math.max(workedOutCents, minimumCents)
  const depositCents = Math.min(Math.floor((totalCents * rates.deposit) / 100), DEPOSIT_CAP_CENTS)

  return {
    ok: true, labor, materials, laborCents, materialCents,
    markupPct: rates.materialMarkup, markupCents, costCents,
    profitPct: rates.profit, profitCents, workedOutCents,
    minimumApplied: minimumCents > workedOutCents, totalCents, depositCents,
    hours: labor.reduce((total, line) => total + line.hours, 0),
    validDays: rates.validDays, rooms: measured,
  }
}
