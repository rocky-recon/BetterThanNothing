// Turns what someone typed into a number we trust, or a plain-English problem.
// Form state keeps the raw text, so typing "12." never jumps around under the user's thumb.

/** @returns {{ value: number } | { error: string, blank?: boolean }} */
export function parseNumber(raw, { min, max, whole = false }) {
  const text = String(raw ?? '').trim().replace(/^\$/, '').replace(/,/g, '')
  if (text === '') return { error: 'Enter a number', blank: true }
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(text)) return { error: 'Use numbers only, like 12.5' }
  const value = Number(text)
  if (whole && !Number.isInteger(value)) return { error: 'Use a whole number' }
  if (value < min || value > max) return { error: `Use a number from ${min} to ${max}` }
  return { value }
}

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
/** Money is always whole cents; it only becomes dollars here, for display. */
export const formatCents = (cents) => usd.format(cents / 100)

const plain = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 })
export const formatNumber = (n) => plain.format(n)

/** Round up to the next quarter hour. The tiny nudge stops 7.000000001 becoming 7.25. */
export const ceilQuarter = (hours) => Math.ceil(hours * 4 - 1e-9) / 4
export const ceilWhole = (n) => Math.ceil(n - 1e-9)
