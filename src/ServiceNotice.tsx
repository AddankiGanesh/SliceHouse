import type { ServiceAvailability } from './serviceAvailability'
import { supportReference } from './browserEvents'

export function ServiceNotice({ service, checking, check }: ServiceAvailability) {
  const planned = service.state === 'ready' && !!service.startsAt
  if (service.state === 'ready' && !planned) return null
  const formatter = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
  const start = service.startsAt ? new Date(service.startsAt) : undefined
  const reopenDate = service.resumesAt ? new Date(service.resumesAt) : undefined
  const reopening = reopenDate && Number.isFinite(reopenDate.getTime())
    ? formatter.format(reopenDate)
    : null
  const title = planned ? 'Scheduled maintenance' : service.state === 'offline' ? 'You’re offline'
    : service.state === 'maintenance' ? 'The kitchen is taking a short break' : 'Ordering is temporarily unavailable'
  const detail = planned && start && Number.isFinite(start.getTime()) ? `Ordering will pause at ${formatter.format(start)} in your local time.`
    : service.state === 'offline' ? 'Reconnect to the internet to sign in or place an order.'
    : reopening ? `We expect ordering to reopen around ${reopening} in your local time.`
    : 'We don’t have a reopening time yet. You can keep browsing and check again shortly.'
  return <aside className="service-notice" aria-label="Ordering status">
    <div role="status"><strong>{title}</strong><p>{detail}</p></div>
    {!planned && <button type="button" className="button secondary" disabled={checking} onClick={() => void check()}>
      {checking ? 'Checking…' : 'Check again'}
    </button>}
  </aside>
}

export function StorefrontFallback() {
  return <main className="storefront-fallback">
    <div>
      <p className="eyebrow"><span/> Slice House</p>
      <h1>The page didn’t load</h1>
      <p>Reload to get back to the menu. If you had already approved a payment, check its status in checkout before paying again.</p>
      <button type="button" className="button primary" onClick={() => window.location.reload()}>Reload Slice House</button>
      {supportReference && <small>Support reference {supportReference}</small>}
    </div>
  </main>
}
