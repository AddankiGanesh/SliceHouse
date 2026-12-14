import { noteServiceIssue } from './serviceAvailability'

type Action = 'PAGE_VIEW' | 'CLICK' | 'FORM_SUBMIT' | 'OPTION_CHANGE' | 'CART_ADD' | 'CART_REMOVE'
  | 'CART_OPEN' | 'CHECKOUT_OPEN' | 'COUPONS_OPEN' | 'COUPON_APPLY' | 'MENU_SEARCH' | 'CATEGORY_SELECT'
  | 'API_FAILED' | 'PAYMENT_FAILED' | 'RUNTIME_ERROR'

type Source = 'STOREFRONT' | 'ACCOUNT' | 'LOCATION' | 'RECOVERY' | 'ORDER_HISTORY' | 'AUTH_API'
  | 'ORDER_API' | 'ADDRESS_API' | 'PAYMENT' | 'BROWSER' | 'ROOT' | 'TWO_FACTOR' | 'GOOGLE_SIGN_IN'

type EventFields = { requestId?: string; status?: number; script?: string; line?: number }
type BrowserEvent = EventFields & { action: Action; source: Source; page: string }

export const supportReference = window.crypto?.randomUUID?.()
const idPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
const events: BrowserEvent[] = []
const batchSize = 12
let flushTimer: number | undefined
let searchTimer: number | undefined

function page() {
  const hash = window.location.hash.replace(/^#\/?/, '')
  if (hash.startsWith('reset-password=')) return 'RESET_PASSWORD'
  if (hash === 'offers' || hash === 'deals' || hash.startsWith('deals/')) return 'DEALS'
  return hash === 'menu' || hash === 'builder' ? hash.toUpperCase() : 'HOME'
}

function flush() {
  window.clearTimeout(flushTimer)
  flushTimer = undefined
  if (!events.length) return
  const batch = events.splice(0, batchSize)
  // A failed diagnostic upload must never interrupt checkout or generate another log upload.
  void fetch('/api/browser-events', {
    method: 'POST', credentials: 'omit', keepalive: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ traceId: supportReference, events: batch }),
  }).catch(() => {})
}

export function recordBrowserEvent(action: Action, source: Source, fields: EventFields = {}) {
  if (!supportReference) return
  events.push({ action, source, page: page(), ...fields })
  if (events.length >= batchSize) flush()
  else flushTimer ??= window.setTimeout(flush, 750)
}

function controlSource(control: Element): Source {
  if (control.closest('.recovery-panel')) return 'RECOVERY'
  if (control.closest('[aria-labelledby="location-title"], .address-editor, .fulfillment-modes, .store-picker, .address-list')) return 'LOCATION'
  if (control.closest('.order-history')) return 'ORDER_HISTORY'
  if (control.closest('.mfa-sign-in, .mfa-settings')) return 'TWO_FACTOR'
  if (control.closest('.google-signin, .google-link-toggle')) return 'GOOGLE_SIGN_IN'
  if (control.closest('.account-entry')) return 'ACCOUNT'
  return 'STOREFRONT'
}

export function startBrowserEvents() {
  recordBrowserEvent('PAGE_VIEW', 'STOREFRONT')
  window.addEventListener('hashchange', () => recordBrowserEvent('PAGE_VIEW', 'STOREFRONT'))
  window.addEventListener('pagehide', flush)
  window.addEventListener('error', event => {
    if (!event.filename) {
      recordBrowserEvent('RUNTIME_ERROR', 'BROWSER')
      return
    }
    const scriptUrl = new URL(event.filename, window.location.href)
    if (scriptUrl.origin !== window.location.origin) return
    const filename = scriptUrl.pathname.split('/').pop()
    const script = filename && /^[A-Za-z][A-Za-z0-9_-]{0,95}\.(js|jsx|ts|tsx)$/.test(filename) ? filename : undefined
    const line = Number.isInteger(event.lineno) && event.lineno > 0 && event.lineno <= 1_000_000 ? event.lineno : undefined
    recordBrowserEvent('RUNTIME_ERROR', 'BROWSER', { script, line })
  })
  window.addEventListener('unhandledrejection', () => recordBrowserEvent('RUNTIME_ERROR', 'BROWSER'))
  document.addEventListener('click', event => {
    if (!event.isTrusted || !(event.target instanceof Element)) return
    const control = event.target.closest('button, a[href], summary, [role="button"]')
    if (control && !control.hasAttribute('data-log-action')) recordBrowserEvent('CLICK', controlSource(control))
  }, true)
  document.addEventListener('submit', event => {
    if (event.target instanceof Element) recordBrowserEvent('FORM_SUBMIT', controlSource(event.target))
  }, true)
  document.addEventListener('change', event => {
    if (event.target instanceof Element && event.target.matches('select, input[type="checkbox"], input[type="radio"]')) {
      recordBrowserEvent('OPTION_CHANGE', controlSource(event.target))
    }
  }, true)
  document.addEventListener('input', event => {
    if (!(event.target instanceof Element) || !event.target.matches('.menu-search input')) return
    window.clearTimeout(searchTimer)
    searchTimer = window.setTimeout(() => recordBrowserEvent('MENU_SEARCH', 'STOREFRONT'), 500)
  }, true)
}

export async function apiFetch(path: string, init?: RequestInit) {
  const headers = new Headers(init?.headers)
  if (supportReference) headers.set('X-SliceHouse-Trace', supportReference)
  const source: Source = path.startsWith('/api/auth/') ? 'AUTH_API' : path.startsWith('/api/orders') ? 'ORDER_API' : 'ADDRESS_API'
  const timeout = AbortSignal.timeout(15_000)
  const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout
  try {
    const response = await fetch(path, { ...init, headers, signal })
    if ([502, 503, 504].includes(response.status)) noteServiceIssue()
    if (response.status >= 400 && !(path === '/api/auth/me' && response.status === 401)) {
      const id = response.headers.get('X-Request-Id')
      recordBrowserEvent('API_FAILED', source, { status: response.status, requestId: id && idPattern.test(id) ? id : undefined })
    }
    return response
  } catch (error) {
    if (!init?.signal?.aborted) {
      recordBrowserEvent('API_FAILED', source)
      noteServiceIssue()
    }
    throw error
  }
}
