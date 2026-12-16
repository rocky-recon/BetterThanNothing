import { useState } from 'react'
import { TextField } from '../components/Field.jsx'

export default function SignIn({ onSignIn, notice }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (event) => {
    event.preventDefault()
    if (!email.trim() || !password) return setProblem('Enter your email and password.')
    setBusy(true)
    setProblem('')
    try {
      await onSignIn(email.trim(), password)
    } catch (error) {
      setProblem(error.message)
      setBusy(false)
    }
  }
  return (
    <>
      <h1 tabIndex={-1}>Contractor sign-in</h1>
      {notice && <p className="notice" role="status">{notice}</p>}
      <form className="card" onSubmit={submit} noValidate>
        <TextField field={{ label: 'Email', max: 254, type: 'email', autoComplete: 'username' }} value={email} onChange={setEmail} />
        <TextField field={{ label: 'Password', max: 200, type: 'password', autoComplete: 'current-password' }} value={password} onChange={setPassword} />
        <p className="problem" role="alert">{problem}</p>
        <button className="button wide" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <p className="hint">For your customers’ privacy, you’re signed out when you close this tab.</p>
      </form>
      <p>Accounts are by invitation while we test. <a href="#job">Make a quote without an account</a></p>
    </>
  )
}
