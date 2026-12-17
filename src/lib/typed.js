import { formatCents, parseNumber } from './numbers.js'
import { DEPOSIT_CAP_CENTS, RATE_FIELDS } from './painting.js'

// An estimate the contractor writes in their own words. They set the price; we only check it.
export const TYPED_WORK_MAX = 4000
export const TYPED_PRICE = { label: 'Total price', unit: '$', min: 1, max: 1_000_000 }
export const TEMPLATE = `What we’ll do:
-

What’s included:
-

What’s not included:
-
`

/** True if the template still has an empty bullet in it. */
const unfinished = (work) => work.split('\n').some((line) => line.trim() === '-')

/** The same shape priceJob returns, so every screen after this works the same way. */
export function priceTyped(job, rawRates) {
  const jobProblems = []
  const rateProblems = []
  const work = job.typedWork.trim()
  if (!work) jobProblems.push('Describe the work')
  else if (unfinished(work)) jobProblems.push('The work: fill in or delete the empty “-” lines')
  const price = parseNumber(job.typedPrice, TYPED_PRICE)
  if (price.error) jobProblems.push(`Total price: ${price.error.toLowerCase()}`)
  const [deposit, validDays] = ['deposit', 'validDays'].map((key) => {
    const { value, error } = parseNumber(rawRates[key], RATE_FIELDS[key])
    if (error) rateProblems.push(`${RATE_FIELDS[key].label}: ${error.toLowerCase()}`)
    return value
  })
  if (jobProblems.length || rateProblems.length) return { ok: false, typed: true, jobProblems, rateProblems }
  const totalCents = Math.round(price.value * 100)
  return {
    ok: true, typed: true, work, totalCents, validDays, hours: null,
    depositCents: Math.min(Math.floor((totalCents * deposit) / 100), DEPOSIT_CAP_CENTS),
  }
}

/** What the saved deposit and "good for" settings will add to this estimate. */
export const termsText = (price) =>
  `${price.depositCents > 0 ? `It asks for a ${formatCents(price.depositCents)} deposit and is` : 'It’s'} good for ${price.validDays} ${price.validDays === 1 ? 'day' : 'days'}.`

export const savedWhere = (signedIn) => (signedIn
  ? 'This job saves to your account as you type.'
  : 'This job stays on this device and clears when you close this tab. Sign in to keep your jobs.')
