import { useEffect, useMemo, useRef, useState } from 'react'
import Home from './pages/Home.jsx'
import Job from './pages/Job.jsx'
import Costs from './pages/Costs.jsx'
import Estimate from './pages/Estimate.jsx'
import Rates from './pages/Rates.jsx'
import { formatCents } from './lib/numbers.js'
import { priceJob } from './lib/painting.js'
import { cleanJob, loadJob, loadSetup, saveJob, saveSetup, storageWorks } from './lib/storage.js'

const PAGES = { home: 'Home', rates: 'My rates', job: 'Job', estimate: 'Estimate', costs: 'My costs' }
// Costs stays out of the menu: the painter often shows this screen to the customer.
const MENU = ['rates', 'job', 'estimate']
const readPage = () => {
  const page = window.location.hash.slice(1)
  return Object.hasOwn(PAGES, page) ? page : 'home'
}

export default function App() {
  const [page, setPage] = useState(readPage)
  const [job, setJob] = useState(loadJob)
  const [setup, setSetup] = useState(loadSetup)
  const [saves] = useState(storageWorks)
  const main = useRef(null)
  const firstPage = useRef(page)
  const price = useMemo(() => priceJob(job.rooms, setup.rates), [job.rooms, setup.rates])

  useEffect(() => {
    const onHash = () => setPage(readPage())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  useEffect(() => {
    saveJob(job)
    saveSetup(setup)
  }, [job, setup])

  // On a page change, start at the top and tell screen readers where they are.
  useEffect(() => {
    document.title = `${PAGES[page]} | Better Than Nothing`
    if (firstPage.current === page) return
    firstPage.current = null
    window.scrollTo(0, 0)
    main.current?.querySelector('h1')?.focus({ preventScroll: true })
  }, [page])

  const startOver = () => {
    if (!window.confirm('Clear this job and start a new one? Your rates and business details stay.')) return
    setJob(cleanJob(null))
    window.location.hash = 'job'
  }

  const status = price.ok
    ? formatCents(price.totalCents)
    : price.rateProblems.length ? 'Check your rates' : 'Add measurements'

  return (
    <>
      <header className="top no-print">
        <div className="wrap">
          <a className="brand" href="#home">Better Than Nothing</a>
          {page !== 'home' && (
            <nav aria-label="Main">
              {MENU.map((key) => (
                <a key={key} href={`#${key}`} aria-current={page === key ? 'page' : undefined}>{PAGES[key]}</a>
              ))}
            </nav>
          )}
        </div>
      </header>

      <main ref={main} className="wrap">
        {!saves && (
          <p className="notice no-print" role="status">
            This browser isn’t saving your work. It will be lost if you close or reload this page.
          </p>
        )}
        {!setup.ratesAreMine && page !== 'rates' && page !== 'home' && (
          <p className="notice no-print">
            These prices use sample rates, not yours. <a href="#rates">Enter your rates</a>
          </p>
        )}
        {page === 'home' && <Home ratesAreMine={setup.ratesAreMine} />}
        {page === 'job' && <Job job={job} setJob={setJob} onStartOver={startOver} />}
        {page === 'costs' && <Costs price={price} />}
        {page === 'estimate' && <Estimate job={job} setup={setup} price={price} />}
        {page === 'rates' && <Rates setup={setup} setSetup={setSetup} />}
      </main>

      {page === 'job' && (
        <div className="total-bar no-print">
          <div className="wrap">
            <p>Job price <strong>{status}</strong></p>
            <a className="button" href="#estimate">See the estimate</a>
          </div>
        </div>
      )}
    </>
  )
}
