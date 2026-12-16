# Better Than Nothing

Painting estimates from a phone. Measure each room, see exactly how the price adds up, then print a clean
estimate or save it as a PDF. Built with React and Vite. Interior painting is the first trade.

## How it works
1. **My rates:** five main numbers first, with the rest under More settings. The app starts with made-up sample
   rates and stamps every estimate "sample only" until the painter confirms their own.
2. **Job:** room sizes, doors, windows, coats, surfaces and condition.
3. **Estimate:** what the customer gets: the work, the total, the deposit and the date it's good until.
4. **My costs:** the sum behind every line. It's private, so it's linked from the Job page, not the menu.

## Two ways in
- **Contractors** sign in to save jobs and send quotes. Without an account they can still price one job and print it.
- **Customers** open a private link, read the quote and approve it with a 6-digit code. No account needed.

## Status
Next: picking a day, then paying the deposit (Stripe test mode first).

## Pricing rules
- All money is whole cents. Hours round up to a quarter hour; paint rounds up to whole gallons for the whole job.
- Walls leave out 21 sq ft per door and 15 sq ft per window. Trim is baseboards (less 3 ft per door) plus 17 ft
  of frame per door and 16 ft per window, counted as half a square foot of paint per foot.
- If a number is missing or impossible, the app lists what to fix and shows no price.
- The deposit is limited to California's rule for home improvement: 10% or $1,000, whichever is less.
- It produces an estimate, not a contract.

## Accessibility
The Display button (also on the customer's quote page) has the same choices as SLO Drip: device, dark, light or high
contrast colors, three text sizes, easier-to-read text and reduced motion. Device settings are followed by default.
There's a skip link, visible focus, labels on every field, 44px touch targets and no meaning carried by color alone.
Printed estimates look the same whatever the settings.

## Privacy and security
- No tracking and no outside files. The live page's Content-Security-Policy lets it talk only to its own database.
- Signed out, rates stay in this browser and customer details clear when the tab closes. Signed in, customer details
  are never written to the browser.
- The sign-in lasts only as long as the tab. Every project under the same github.io name shares one storage area, so
  a longer sign-in should wait until this app has its own domain.
- Saved data is size-capped and checked field by field when it's read back.
- The page refuses to run inside another site's frame.

## Database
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
