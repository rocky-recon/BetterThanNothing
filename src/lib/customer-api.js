import { API_KEY, API_URL } from '../config.js'

// Everything a customer can do. POST keeps the link's token out of logged web addresses.
async function call(name, args) {
  const response = await fetch(`${API_URL}/rest/v1/rpc/${name}`, {
    method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(15000),
    headers: { apikey: API_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(args),
  })
  if (!response.ok) throw new Error(`Request failed: ${response.status}`)
  return response.json()
}
export const viewQuote = (token) => call('view_quote', { p_token: token })
export const approveQuote = (token, code, name) => call('approve_quote', { p_token: token, p_code: code, p_name: name })
export const openDays = (token) => call('open_days', { p_token: token })
export const bookDay = (token, code, day) => call('book_day', { p_token: token, p_code: code, p_day: day })
