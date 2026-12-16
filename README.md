# Better Than Nothing

Painting estimates from a phone. Measure each room, see exactly how the price adds up, then print a clean
estimate or save it as a PDF. Built with React and Vite. Interior painting is the first trade.

## How it works
1. **My rates:** five main numbers first, with the rest under More settings. The app starts with made-up sample
   rates and stamps every estimate "sample only" until the painter confirms their own.
2. **Job:** room sizes, doors, windows, coats, surfaces and condition.
3. **Estimate:** what the customer gets: the work, the total, the deposit and the date it's good until.
4. **My costs:** the sum behind every line. It's private, so it's linked from the Job page, not the menu.

## Status
The database is being built. Next: contractor sign-in and saved jobs, then a private customer link to approve the
quote, pick a day and pay the deposit. Until then the app holds one job at a time, in the browser.

## Pricing rules
- All money is whole cents. Hours round up to a quarter hour; paint rounds up to whole gallons for the whole job.
- Walls leave out 21 sq ft per door and 15 sq ft per window. Trim is baseboards (less 3 ft per door) plus 17 ft
  of frame per door and 16 ft per window, counted as half a square foot of paint per foot.
- If a number is missing or impossible, the app lists what to fix and shows no price.
- The deposit is limited to California's rule for home improvement: 10% or $1,000, whichever is less.
- It produces an estimate, not a contract.

## Privacy and security
- No accounts, no tracking, no outside files. The live page's Content-Security-Policy blocks all network calls
  from the app (`connect-src 'none'`).
- Rates and business details stay in this browser. Customer details clear when the tab closes.
- Saved data is size-capped and checked field by field when it's read back.
- On GitHub Pages, every project under the same username shares one browser storage area. Before this app holds
  saved customers or photos, it should move to its own domain.

## Database (written and tested, not connected to the app yet)
`supabase/migrations` holds the Postgres tables and rules for saved jobs and customer links.
- An account alone gives no access: the project owner adds each contractor. Contractors see only their own rows.
- Customers need no account. Their link carries a random token, and only its hash is stored. Approving also takes a
  6-digit code the contractor gives them separately; five wrong tries lock the quote.
- A sent quote is a frozen copy with no costs, rates or profit in it. An approved quote can't be changed or replaced.
- `tests/database.test.js` runs all of this in a real Postgres and tries to break in.

## Run it
Needs Node 24 or newer.

    npm install
    npm run dev
    npm test

The pricing lives in `src/lib/painting.js` and is covered by `tests/painting.test.js`, including a room worked
out by hand.
