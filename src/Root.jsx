import { Suspense, lazy, useEffect, useState } from 'react'

// Two separate front doors, so a customer's phone never downloads the contractor side.
const App = lazy(() => import('./App.jsx'))
const CustomerQuote = lazy(() => import('./pages/CustomerQuote.jsx'))
const readToken = () => {
  const hash = window.location.hash
  return hash.startsWith('#q/') ? hash.slice(3, 103) || 'missing' : null
}

export default function Root() {
  const [token, setToken] = useState(readToken)
  useEffect(() => {
    const onHash = () => setToken(readToken())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  return (
    <Suspense fallback={<p className="wrap loading" role="status">Loading…</p>}>
      {token ? <CustomerQuote key={token} token={token} /> : <App />}
    </Suspense>
  )
}
