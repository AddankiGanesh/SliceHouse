import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { authAction, mfaPending, normalizeAccountPhone } from './auth'
import type { Account, AuthDestination } from './auth'
import GoogleSignIn from './GoogleSignIn'
import { ForgotPassword } from './PasswordRecovery'
import { AuthenticatorSignIn } from './TwoFactor'

type Mode = 'login' | 'register' | 'verify'

export default function AccountForm({ onAccount, onBack, googleEnabled, destination = 'profile', initialMfa = false }: {
  onAccount: (account: Account, registered?: boolean) => void
  onBack?: () => void
  googleEnabled: boolean
  destination?: AuthDestination
  initialMfa?: boolean
}) {
  const [authenticating, setAuthenticating] = useState(initialMfa)
  const [recovering, setRecovering] = useState(false)
  const [mode, setMode] = useState<Mode>('login')
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [showPassword, setShowPassword] = useState(false)

  useEffect(() => {
    let active = true
    void mfaPending().then(pending => { if (active && pending) setAuthenticating(true) }).catch(() => {})
    return () => { active = false }
  }, [])

  function switchMode(next: Mode) {
    setError('')
    setShowPassword(false)
    setMode(next)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>
    if (mode === 'register') {
      const { firstName, lastName } = data
      const phone = normalizeAccountPhone(data.phone)
      data.name = [firstName.trim(), lastName.trim()].filter(Boolean).join(' ')
      if (!firstName.trim() || data.name.length > 100) {
        setError('Enter your first name and keep your full name within 100 characters.')
        event.currentTarget.querySelector<HTMLInputElement>('[name="firstName"]')?.focus()
        return
      }
      if (!phone) {
        setError('Enter a mobile number with 10 to 15 digits.')
        event.currentTarget.querySelector<HTMLInputElement>('[name="phone"]')?.focus()
        return
      }
      data.phone = phone
      delete data.firstName
      delete data.lastName
    }
    setBusy(true)
    setError('')
    try {
      const response = await authAction(mode, data)
      if (mode === 'register') switchMode('verify')
      else {
        const result: Account | { mfaRequired: true } = await response.json()
        if ('mfaRequired' in result) setAuthenticating(true)
        else onAccount(result, mode === 'verify')
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Something went wrong. Try again.')
    } finally {
      setBusy(false)
    }
  }

  if (authenticating) return <AuthenticatorSignIn onAccount={onAccount} onBack={() => setAuthenticating(false)}/>

  if (recovering) return <ForgotPassword initialEmail={email} onBack={() => setRecovering(false)}/>

  return <div className="account-body account-entry">
    {onBack && <button className="text-button" type="button" onClick={onBack} disabled={busy}>Back to cart</button>}
    <h3>{mode === 'verify' ? 'Check your email' : mode === 'register' ? 'Create your account' : 'Sign in'}</h3>
    {mode === 'verify' && <p>If this email can be registered, a six-digit code was sent to <strong>{email}</strong>. It expires in 10 minutes.</p>}
    <form key={mode} className="account-form" onSubmit={submit}>
      {mode === 'register' && <>
        <label>First name<input autoComplete="given-name" name="firstName" required maxLength={100}/></label>
        <label>Last name (optional)<input autoComplete="family-name" name="lastName" maxLength={100}/></label>
      </>}
      {mode !== 'verify' && <>
        <label>Email address<input autoComplete="username" name="email" type="email" value={email}
          onChange={event => setEmail(event.target.value)} required maxLength={254}/></label>
        {mode === 'register' && <label>Phone number
          <input autoComplete="tel" name="phone" type="tel" required maxLength={32}/>
        </label>}
        <label>Password
          <input name="password" type={showPassword ? 'text' : 'password'} required maxLength={128}
            minLength={mode === 'register' ? 15 : undefined} autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
            aria-describedby={mode === 'register' ? 'account-password-help' : undefined}/>
        </label>
        {mode === 'register' && <small id="account-password-help">Use at least 15 characters.</small>}
        <button className="text-button account-password-toggle" type="button"
          onClick={() => setShowPassword(value => !value)}>{showPassword ? 'Hide password' : 'Show password'}</button>
      </>}
      {mode === 'verify' && <label>Verification code<input name="code" autoComplete="one-time-code"
        inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required/></label>}
      {error && <p className="account-error" role="alert">{error}</p>}
      <button className="button primary wide" type="submit" disabled={busy}>
        {busy ? 'Please wait…' : mode === 'verify' ? 'Verify and sign in' : mode === 'register' ? 'Send verification code' : 'Sign in'}
      </button>
    </form>
    {googleEnabled && mode !== 'verify' && !busy && <GoogleSignIn destination={destination}/>}
    <div className="account-alternatives">
      {mode === 'login' && <button className="text-button" type="button" disabled={busy} onClick={() => setRecovering(true)}>Forgot password?</button>}
      {mode !== 'login' && <button className="text-button" disabled={busy} onClick={() => switchMode('login')}>Sign in instead</button>}
      {mode !== 'register' && <button className="text-button" disabled={busy} onClick={() => switchMode('register')}>
        {mode === 'verify' ? 'Request a new code' : 'Create an account'}
      </button>}
    </div>
  </div>
}
