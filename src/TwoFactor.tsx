import { useId, useState } from 'react'
import type { FormEvent } from 'react'
import { authAction, currentAccount } from './auth'
import type { Account } from './auth'

export function AuthenticatorInput({ onChange, value, label = 'Authenticator or recovery code' }: {
  onChange?: (code: string) => void; value?: string; label?: string
}) {
  const id = useId()
  return <label htmlFor={id}>{label}
    <input id={id} name="authenticatorCode" value={value} maxLength={40}
      onChange={event => onChange?.(event.currentTarget.value)} autoComplete="one-time-code"
      autoCapitalize="characters" spellCheck={false} required/>
  </label>
}

export function AuthenticatorSignIn({ onAccount, onBack }: { onAccount: (account: Account) => void; onBack: () => void }) {
  const [remember, setRemember] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const code = String(new FormData(event.currentTarget).get('authenticatorCode') ?? '')
    setBusy(true)
    setError('')
    try {
      await authAction('mfa/verify', { code, remember })
      const account = await currentAccount()
      if (!account) throw new Error('Sign in again to verify your account.')
      onAccount(account)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not verify that code.')
      setBusy(false)
    }
  }

  async function cancel() {
    setBusy(true)
    try { await authAction('mfa/cancel') } catch { /* The next sign-in starts a new attempt. */ }
    onBack()
  }

  return <div className="account-body">
    <h3>Verify your sign-in</h3>
    <p>Enter the current code from your authenticator app or a one-time recovery code.</p>
    <form className="account-form" onSubmit={verify}>
      <AuthenticatorInput/>
      <label className="mfa-remember"><input type="checkbox" checked={remember}
        onChange={event => setRemember(event.currentTarget.checked)}/>Remember this browser for 30 days</label>
      {error && <p className="account-error" role="alert">{error}</p>}
      <button className="button primary wide" type="submit" disabled={busy}>{busy ? 'Please wait…' : 'Verify and sign in'}</button>
      <button className="text-button" type="button" disabled={busy} onClick={() => void cancel()}>Back to sign in</button>
    </form>
  </div>
}

export function AuthenticatorSettings({ account, onAccount }: { account: Account; onAccount: (account: Account) => void }) {
  const [setup, setSetup] = useState<{ secret: string; qr?: string }>()
  const [recovery, setRecovery] = useState<string[]>([])
  const [disabling, setDisabling] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function startSetup() {
    setBusy(true)
    setError('')
    try {
      const response: { secret: string; uri: string } = await (await authAction('mfa/setup')).json()
      let qr: string | undefined
      try { qr = await (await import('qrcode')).toDataURL(response.uri, { width: 196, margin: 2 }) }
      catch { /* The manual setup key is available. */ }
      setSetup({ secret: response.secret, qr })
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not start authenticator setup.')
    } finally {
      setBusy(false)
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const code = String(new FormData(event.currentTarget).get('authenticatorCode') ?? '')
    setBusy(true)
    setError('')
    try {
      if (disabling) {
        await authAction('mfa/disable', { code })
        onAccount({ ...account, mfaEnabled: false })
        setDisabling(false)
      } else {
        const result: { recoveryCodes: string[] } = await (await authAction('mfa/enable', { code })).json()
        onAccount({ ...account, mfaEnabled: true })
        setSetup(undefined)
        setRecovery(result.recoveryCodes)
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not update two-step verification.')
    } finally {
      setBusy(false)
    }
  }

  return <section className="mfa-settings" aria-labelledby="mfa-heading">
    <h3 id="mfa-heading">Two-step verification</h3>
    {recovery.length > 0 ? <>
      <p role="status">Authenticator enabled. Save these recovery codes somewhere private. Each works once.</p>
      <ul className="mfa-recovery-codes">{recovery.map(code => <li key={code}><code>{code}</code></li>)}</ul>
      <button className="button secondary" type="button" onClick={() => setRecovery([])}>Done</button>
    </> : setup || disabling ? <form key={disabling ? 'disable' : 'enable'} className="account-form" onSubmit={save}>
      {setup && <>
        <p>Scan this QR code in your authenticator app, or enter the setup key manually.</p>
        {setup.qr && <img className="mfa-qr" src={setup.qr} width={196} height={196} alt="Authenticator setup QR code"/>}
        <code className="mfa-setup-key">{setup.secret}</code>
      </>}
      {disabling && <p>Enter a fresh code to turn off your authenticator.</p>}
      <AuthenticatorInput label={disabling ? undefined : 'Six-digit authenticator code'}/>
      <button className="button primary" type="submit" disabled={busy}>{busy ? 'Please wait…' : disabling ? 'Turn off verification' : 'Enable authenticator'}</button>
      <button type="button" className="text-button" disabled={busy}
        onClick={() => { setSetup(undefined); setDisabling(false); setError('') }}>Cancel</button>
    </form> : account.mfaEnabled ? <>
      <p>Authenticator enabled for new browsers and checkout.</p>
      <button className="button secondary" type="button" onClick={() => setDisabling(true)}>Turn off two-step verification</button>
    </> : <>
      <p>Use an authenticator app to protect sign-ins and orders.</p>
      <button className="button secondary" type="button" disabled={busy} onClick={() => void startSetup()}>
        {busy ? 'Opening setup…' : 'Set up authenticator'}
      </button>
    </>}
    {error && <p className="account-error" role="alert">{error}</p>}
  </section>
}
