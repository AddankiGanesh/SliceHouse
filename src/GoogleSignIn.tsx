import { useState } from 'react'
import type { FormEvent } from 'react'
import { beginGoogle } from './auth'
import type { AuthDestination } from './auth'

export default function GoogleSignIn({ destination, link = false }: { destination: AuthDestination; link?: boolean }) {
  const [showLink, setShowLink] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function start(password?: string) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await beginGoogle(destination, password)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not open Google sign-in.')
      setBusy(false)
    }
  }

  function linkAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const password = new FormData(event.currentTarget).get('link-password')
    if (typeof password === 'string') void start(password)
  }

  if (link && !showLink) {
    return <button type="button" className="button secondary google-link-toggle" onClick={() => setShowLink(true)}>
      Link Google
    </button>
  }

  return <div className="google-signin">
    {link ? <form className="account-form" onSubmit={linkAccount}>
      <label>Confirm your Slice House password
        <input name="link-password" type="password" autoComplete="current-password" required maxLength={128}/>
      </label>
      <button className="google-button" disabled={busy} type="submit">
        <GoogleIcon/>{busy ? 'Opening Google…' : 'Continue with Google'}
      </button>
      <button className="text-button" disabled={busy} type="button" onClick={() => { setShowLink(false); setError('') }}>Cancel</button>
    </form> : <button className="google-button" type="button" disabled={busy} onClick={() => void start()}>
      <GoogleIcon/>{busy ? 'Opening Google…' : 'Continue with Google'}
    </button>}
    {error && <p className="account-error" role="alert">{error}</p>}
  </div>
}

function GoogleIcon() {
  return <img src={import.meta.env.BASE_URL + 'google-logo.svg'} alt="" width={18} height={18}/>
}
