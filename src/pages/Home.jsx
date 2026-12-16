export default function Home({ ratesAreMine }) {
  return (
    <>
      <h1 tabIndex={-1}>Painting quotes without the paperwork</h1>
      <p className="lead">Measure the rooms, get a price, and hand over a clean estimate, right from your phone.</p>

      <section className="card">
        <h2>I’m a contractor</h2>
        {ratesAreMine ? (
          <>
            <p>Your rates are saved on this device.</p>
            <a className="button wide" href="#job">Make a quote</a>
            <a className="quiet" href="#rates">Change my rates</a>
          </>
        ) : (
          <>
            <p>Start with five numbers, like your hourly rate. Then price your first job.</p>
            <a className="button wide" href="#rates">Set up my rates</a>
            <a className="button secondary wide" href="#job">Try it with sample rates</a>
          </>
        )}
      </section>

      <section className="card">
        <h2>I have a quote</h2>
        <p>
          Soon your contractor will send you a private link where you can approve the quote, pick a day and pay
          the deposit. You won’t need an account. Until then, please contact your contractor directly.
        </p>
      </section>

      <section className="notice">
        <h2>We’re building the database</h2>
        <p>
          Sign-in, saved jobs and customer links are on the way. For now the app holds one job at a time on this
          device, and the job clears when you close the tab. Save the estimate as a PDF before you go.
        </p>
      </section>
    </>
  )
}
