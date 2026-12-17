import { useEffect, useMemo, useRef, useState } from 'react'
import Display from './components/Display.jsx'
import Password from './components/Password.jsx'
import SendQuote from './components/SendQuote.jsx'
import SkipLink from './components/SkipLink.jsx'
import * as api from './lib/api.js'
import { workLines } from './lib/estimate.js'
import { formatCents } from './lib/numbers.js'
import { priceJob } from './lib/painting.js'
import { hasContent, isNewAccount, rowToJob, rowToSetup } from './lib/records.js'
import { priceTyped } from './lib/typed.js'
import { createSaver } from './lib/saver.js'
import {
  cleanJob, loadJob, loadOpenJob, loadSetup, saveJob, saveOpenJob, saveSetup, storageWorks,
} from './lib/storage.js'
import Costs from './pages/Costs.jsx'
import Estimate from './pages/Estimate.jsx'
import Home from './pages/Home.jsx'
import Job from './pages/Job.jsx'
import Jobs from './pages/Jobs.jsx'
import Rates from './pages/Rates.jsx'
import Records from './pages/Records.jsx'
import Schedule from './pages/Schedule.jsx'
import SignIn from './pages/SignIn.jsx'

const PAGES = {
  home: 'Home', signin: 'Sign in', jobs: 'My jobs', rates: 'My rates', job: 'Job', estimate: 'Estimate', costs: 'My costs',
  schedule: 'Schedule', records: 'My records',
}
const NEEDS_JOB = ['job', 'estimate', 'costs']
const NOT_ADDED = 'Your account isn’t set up as a contractor yet. Ask the person who invited you.'
const readPage = () => {
  const page = window.location.hash.slice(1)
  return Object.hasOwn(PAGES, page) ? page : 'home'
}
const goTo = (page) => { window.location.hash = page }

// Signed out, everything lives in this browser. Signed in, it lives in the contractor's account
// and nothing about a customer is written to this browser.
export default function App() {
  const [page, setPage] = useState(readPage)
  const [account, setAccount] = useState('checking') // checking, out or in
  const [notice, setNotice] = useState('')
  const [job, setJobState] = useState(loadJob)
  const [setup, setSetupState] = useState(loadSetup)
  const [jobId, setJobId] = useState(null)
  const [sent, setSent] = useState({}) // links and codes made in this visit, by job
  const [unsavedJob, setUnsavedJob] = useState(null)
  const [saveStatus, setSaveStatus] = useState('saved')
  const [saver] = useState(() => createSaver({
    save: (key, value) => (key === 'setup' ? api.saveSetupRow(value) : api.saveJobRow(key, value)),
    onStatus: setSaveStatus,
  }))
  const [saves] = useState(storageWorks)
  const main = useRef(null)
  const firstPage = useRef(page)
  const latest = useRef({ job, setup }) // so quick edits in a row never build on an old copy
  const price = useMemo(
    () => (job.kind === 'typed' ? priceTyped(job, setup.rates) : priceJob(job.rooms, setup.rates)),
    [job, setup.rates],
  )
  const signedIn = account === 'in'

  const showJob = (next) => { latest.current.job = next; setJobState(next) }
  const showSetup = (next) => { latest.current.setup = next; setSetupState(next) }
  const editJob = (update) => {
    const next = update(latest.current.job)
    showJob(next)
    if (signedIn) saver.schedule(jobId, next)
    else saveJob(next)
  }
  const editSetup = (update) => {
    const next = update(latest.current.setup)
    showSetup(next)
    if (signedIn) saver.schedule('setup', next)
    else saveSetup(next)
  }

  const closeAccount = () => {
    saver.forget()
    saveOpenJob(null)
    setJobId(null)
    setSent({})
    setUnsavedJob(null)
    showJob(loadJob())
    showSetup(loadSetup())
    setAccount('out')
  }
  /** Loads the signed-in contractor. Returns false if they were never added. */
  const openAccount = async () => {
    const row = await api.getContractor()
    if (!row) {
      await api.signOut()
      return false
    }
    // Setup typed before the first sign-in carries over, so nobody enters their rates twice.
    const fresh = isNewAccount(row)
    showSetup(fresh ? loadSetup() : rowToSetup(row))
    if (fresh) saver.schedule('setup', latest.current.setup)
    const started = loadJob()
    setUnsavedJob(hasContent(started) ? started : null)
    const open = loadOpenJob()
    const openRow = open && await api.getJob(open)
    if (openRow) {
      showJob(rowToJob(openRow))
      setJobId(open)
    }
    setAccount('in')
    return true
  }

  // Runs once: pick up a sign-in from before a reload, and notice if it ends.
  const start = useRef({ openAccount, closeAccount })
  useEffect(() => {
    const { openAccount: open, closeAccount: close } = start.current
    const stop = api.onSignedOut(() => close())
    api.hasSession()
      .then(async (found) => {
        if (!found) setAccount('out')
        else if (!(await open())) setNotice(NOT_ADDED)
      })
      .catch(() => {
        setNotice('We couldn’t reach your account. Check your connection and sign in again.')
        setAccount('out')
      })
    const onHash = () => setPage(readPage())
    window.addEventListener('hashchange', onHash)
    return () => { stop(); window.removeEventListener('hashchange', onHash) }
  }, [])

  useEffect(() => {
    if (saveStatus === 'saved') return undefined
    const warn = (event) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [saveStatus])

  let view = page
  if (signedIn && (page === 'signin' || (NEEDS_JOB.includes(page) && !jobId))) view = 'jobs'
  if (!signedIn && ['jobs', 'schedule', 'records'].includes(page)) view = 'signin'

  if (view === 'costs' && price.typed) view = 'job' // there's nothing worked out to show

  // On a page change, start at the top and tell screen readers where they are.
  useEffect(() => {
    document.title = `${PAGES[view]} | Better Than Nothing`
    if (firstPage.current === view) return
    firstPage.current = null
    window.scrollTo(0, 0)
    main.current?.querySelector('h1')?.focus({ preventScroll: true })
  }, [view])

  const signIn = async (email, password) => {
    setNotice('')
    await api.signIn(email, password)
    if (!(await openAccount())) throw new Error(NOT_ADDED)
    goTo('jobs')
  }
  const signOut = async () => {
    if (!(await saver.flush()) && !window.confirm('Some changes haven’t saved. Sign out and lose them?')) return
    await api.signOut()
    goTo('home')
  }
  const openJob = async (id) => {
    await saver.flush()
    const row = await api.getJob(id)
    if (!row) throw new Error('That job is no longer there.')
    showJob(rowToJob(row))
    setJobId(id)
    saveOpenJob(id)
    goTo('job')
  }
  const newJob = async (first = cleanJob(null)) => openJob(await api.addJob(first))
  const dropUnsaved = () => { saveJob(cleanJob(null)); setUnsavedJob(null) }
  const keepUnsaved = async () => { await newJob(unsavedJob); dropUnsaved() }
  const clearJob = async () => {
    if (!signedIn) {
      if (window.confirm('Clear this job and start a new one? Your rates and business details stay.')) editJob(() => cleanJob(null))
      return
    }
    if (!window.confirm('Delete this job and any link you sent for it? This can’t be undone.')) return
    try {
      await api.deleteJob(jobId)
      saver.forget(jobId)
      saveOpenJob(null)
      setJobId(null)
      goTo('jobs')
    } catch (error) {
      window.alert(error.message)
    }
  }
  const sendQuote = async (workDays) => {
    if (!(await saver.flush())) throw new Error('Your latest changes haven’t saved. Check your connection and try again.')
    const made = await api.sendQuote(jobId, {
      work: workLines(price), totalCents: price.totalCents, depositCents: price.depositCents, validDays: price.validDays,
      workDays,
    })
    setSent((old) => ({ ...old, [jobId]: made }))
  }

  const signedInMenu = jobId ? ['jobs', 'job', 'estimate', 'schedule', 'rates'] : ['jobs', 'schedule', 'rates']
  const menu = signedIn ? signedInMenu : ['rates', 'job', 'estimate']
  const noTotal = price.rateProblems?.length ? 'Check your rates' : price.typed ? 'Not finished yet' : 'Add measurements'

  return (
    <>
      <SkipLink />
      <header className="top no-print">
        <div className="wrap">
          <div className="top-row">
            <a className="brand" href="#home">Better Than Nothing</a>
            {signedIn && saveStatus !== 'error' && <span className="hint">{saveStatus === 'saved' ? 'Saved' : 'Saving…'}</span>}
            {account === 'out' && view !== 'signin' && view !== 'home' && <a className="quiet" href="#signin">Sign in</a>}
            <Display />
          </div>
          {view !== 'home' && view !== 'signin' && account !== 'checking' && (
            <nav aria-label="Main">
              {menu.map((key) => (
                <a key={key} href={`#${key}`} aria-current={view === key ? 'page' : undefined}>{PAGES[key]}</a>
              ))}
            </nav>
          )}
        </div>
      </header>

      <main ref={main} className="wrap" tabIndex={-1}>
        {account === 'checking' ? <p className="loading" role="status">Loading…</p> : (
          <>
            {signedIn && saveStatus === 'error' && (
              <p className="notice no-print" role="alert">
                Your last changes haven’t saved. <button type="button" className="quiet" onClick={() => saver.flush()}>Try again</button>
              </p>
            )}
            {!signedIn && !saves && (
              <p className="notice no-print" role="status">
                This browser isn’t saving your work. It will be lost if you close or reload this page.
              </p>
            )}
            {!setup.ratesAreMine && !price.typed && NEEDS_JOB.includes(view) && (
              <p className="notice no-print">
                These prices use sample rates, not yours. <a href="#rates">Enter your rates</a>
              </p>
            )}
            {view === 'home' && <Home signedIn={signedIn} ratesAreMine={setup.ratesAreMine} />}
            {view === 'signin' && <SignIn onSignIn={signIn} notice={notice} />}
            {view === 'jobs' && (
              <Jobs
                onOpen={openJob} onNew={() => newJob()} onSignOut={signOut}
                unsavedJob={unsavedJob} onKeep={keepUnsaved} onDiscard={dropUnsaved}
              />
            )}
            {view === 'records' && <Records onOpen={openJob} />}
            {view === 'job' && <Job key={jobId} job={job} setJob={editJob} price={price} signedIn={signedIn} onClear={clearJob} />}
            {view === 'costs' && <Costs price={price} />}
            {view === 'estimate' && (
              <Estimate job={job} setup={setup} price={price}>
                {signedIn && (
                  <SendQuote
                    key={jobId} jobId={jobId} setup={setup} job={job} hours={price.hours}
                    sent={sent[jobId]} onSend={sendQuote}
                  />
                )}
              </Estimate>
            )}
            {view === 'schedule' && (
              <Schedule
                schedule={setup.schedule}
                setSchedule={(update) => editSetup((old) => ({ ...old, schedule: update(old.schedule) }))}
              />
            )}
            {view === 'rates' && (
              <Rates setup={setup} setSetup={editSetup} signedIn={signedIn}>{signedIn && <Password />}</Rates>
            )}
          </>
        )}
      </main>

      {view === 'job' && account !== 'checking' && (
        <div className="total-bar no-print">
          <div className="wrap">
            <p>Job price <strong>{price.ok ? formatCents(price.totalCents) : noTotal}</strong></p>
            <a className="button" href="#estimate">See the estimate</a>
          </div>
        </div>
      )}
    </>
  )
}
