import { useState } from 'react'
import { TextField } from './Field.jsx'
import { changePassword } from '../lib/api.js'

export default function Password() {
  const [password, setPassword] = useState('')
  const [problem, setProblem] = useState('')
  const [done, setDone] = useState('')
  const submit = async (event) => {
    event.preventDefault()
    setDone('')
    if (password.length < 12) return setProblem('Use at least 12 characters. A few random words work well.')
    setProblem('')
    try {
      await changePassword(password)
      setPassword('')
      setDone('Password changed.')
    } catch (error) {
      setProblem(error.message)
    }
  }
  return (
    <form className="card" onSubmit={submit} noValidate>
      <h2>Change your password</h2>
      <p className="hint">If someone else set up your account, pick a new password only you know.</p>
      <TextField field={{ label: 'New password', max: 200, type: 'password', autoComplete: 'new-password' }} value={password} onChange={setPassword} />
      <p className="problem" role="alert">{problem}</p>
      <button className="button secondary">Change password</button>
      <p role="status">{done}</p>
    </form>
  )
}
