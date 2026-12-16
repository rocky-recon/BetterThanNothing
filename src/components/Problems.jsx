/** Shown in place of a price, so nobody ever sees a number built on missing measurements. */
export default function Problems({ price }) {
  return (
    <section className="card">
      <h2>No price yet</h2>
      {price.jobProblems.length > 0 && (
        <>
          <p>Finish these on the <a href="#job">Job page</a>:</p>
          <ul>{price.jobProblems.map((p, i) => <li key={i}>{p}</li>)}</ul>
        </>
      )}
      {price.rateProblems.length > 0 && (
        <>
          <p>Fix these on the <a href="#rates">My rates page</a>:</p>
          <ul>{price.rateProblems.map((p, i) => <li key={i}>{p}</li>)}</ul>
        </>
      )}
    </section>
  )
}
