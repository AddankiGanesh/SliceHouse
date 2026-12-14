import { useState } from 'react'
import type { FormEvent } from 'react'
import { authAction } from './auth'

export const resetLinkPrefix = '#reset-password='

export function ForgotPassword({ initialEmail = '', onBack }: { initialEmail?: string; onBack: () => void }) {
  const [email, setEmail] = useState(initialEmail)
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await authAction('password/forgot', { email })
      setSent(true)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not request a reset link.')
    } finally {
      setBusy(false)
    }
  }

  return <div className="account-body recovery-panel">
    <h3>{sent ? 'Check your email' : 'Forgot your password?'}</h3>
    {sent ? <p role="status">If this email has a Slice House password account, we sent a reset link. It expires in 20 minutes.</p>
      : <form className="account-form" onSubmit={submit}>
        <label>Email address<input type="email" autoComplete="email" maxLength={254}
          required value={email} onChange={event => setEmail(event.target.value)}/></label>
        {error && <p role="alert" className="account-error">{error}</p>}
        <button className="button primary wide" type="submit" disabled={busy}>{busy ? 'Sending…' : 'Send reset link'}</button>
      </form>}
    <div className="account-alternatives">
      <button className="text-button" type="button" disabled={busy} onClick={onBack}>Back to sign in</button>
    </div>
  </div>
}

export function ResetPassword({ token, onDone }: { token: string; onDone: () => void }) {
  const [busy, setBusy] = useState(false)
  const [complete, setComplete] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [requesting, setRequesting] = useState(false)
  const [error, setError] = useState('')
  const validLink = /^[A-Za-z0-9_-]{43}$/.test(token)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    const password = String(values.get('password') ?? '')
    if (password !== values.get('confirmation')) {
      setError('The passwords don’t match.')
      return
    }
    setBusy(true)
    setError('')
    try {
      await authAction('password/reset', { token, password })
      setComplete(true)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not reset your password.')
    } finally {
      setBusy(false)
    }
  }

  if (requesting) return <ForgotPassword onBack={onDone}/>

  return <div className="account-body recovery-panel">
    <h3>{complete ? 'Password updated' : 'Choose a new password'}</h3>
    {complete ? <>
      <p role="status">Your existing sessions have ended. Sign in with your new password.</p>
      <button className="button primary" type="button" onClick={onDone}>Back to sign in</button>
    </> : <>
      {validLink ? <form className="account-form" onSubmit={submit}>
        <label>New password<input name="password" type={showPassword ? 'text' : 'password'}
          autoComplete="new-password" minLength={15} maxLength={128} required aria-describedby="reset-password-help"/></label>
        <small id="reset-password-help">Use at least 15 characters.</small>
        <label>Confirm new password<input name="confirmation" type={showPassword ? 'text' : 'password'}
          autoComplete="new-password" minLength={15} maxLength={128} required/></label>
        <button className="text-button account-password-toggle" type="button"
          onClick={() => setShowPassword(visible => !visible)}>{showPassword ? 'Hide passwords' : 'Show passwords'}</button>
        {error && <p role="alert" className="account-error">{error}</p>}
        <button className="button primary wide" type="submit" disabled={busy}>{busy ? 'Updating…' : 'Reset password'}</button>
      </form> : <p role="alert" className="account-error">This reset link is invalid. Request a new link.</p>}
      <div className="account-alternatives">
        <button className="text-button" type="button" disabled={busy} onClick={() => setRequesting(true)}>Request a new link</button>
      </div>
    </>}
  </div>
}
