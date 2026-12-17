export default function Home({ signedIn, ratesAreMine }) {
  return (
    <>
      <h1 tabIndex={-1}>Painting quotes without the paperwork</h1>
      <p className="lead">Measure the rooms or type your own estimate, then send a quote. Your customer approves it and picks a start day from their phone.</p>

      <section className="card">
        <h2>I’m a contractor</h2>
        {signedIn ? (
          <a className="button wide" href="#jobs">Go to my jobs</a>
        ) : (
          <>
            <a className="button wide" href="#signin">Sign in</a>
            <a className="button secondary wide" href={ratesAreMine ? '#job' : '#rates'}>Try it without an account</a>
            <p className="hint">Without an account you can price one job at a time and print it. Accounts are by invitation while we test.</p>
          </>
        )}
      </section>

      <section className="card">
        <h2>I have a quote</h2>
        <p>Open the link your contractor sent you. You don’t need an account. If you can’t find it, ask them to send a new one.</p>
      </section>

      <section className="notice">
        <h2>We’re still building</h2>
        <p>Paying the deposit online is next. For now, your contractor will arrange it with you.</p>
      </section>
    </>
  )
}
