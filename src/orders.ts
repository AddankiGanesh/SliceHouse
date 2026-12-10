import { csrfHeaders } from './auth'
import { parseAddressErrors } from './checkoutAddress'
import type { Address, AddressErrors } from './checkoutAddress'

type OrderItem = { name: string; description: string; quantity: number; unitPaise: number }
export type Order = {
  orderNumber: string
  placedAt: string
  payment: 'DELIVERY' | 'DEMO'
  subtotalPaise: number
  taxPaise: number
  totalPaise: number
  items: OrderItem[]
}
type Checkout = {
  items: { id: string; quantity: number }[]
  address: Address
  payment: Order['payment']
}

export class OrderApiError extends Error {
  readonly status: number
  readonly fields: AddressErrors
  readonly code?: string
  constructor(message: string, status: number, fields: AddressErrors = {}, code?: string) {
    super(message)
    this.status = status
    this.fields = fields
    this.code = code
  }
}

async function orderResponse<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => null)
  if (response.ok && body) return body as T
  const hint = response.status === 401 ? 'Please sign in again.'
    : response.status === 403 ? 'Your checkout session changed. Please try again.'
    : response.status === 429 ? 'Too many checkout attempts. Please try again later.'
    : 'The order service is unavailable. Please try again.'
  throw new OrderApiError(body?.message ?? hint, response.status, parseAddressErrors(body?.fields), body?.code)
}

export async function submitOrder(checkout: Checkout, attempt: { body: string; key: string } | undefined,
  remember: (attempt: { body: string; key: string }) => void, authenticatorCode?: string): Promise<Order> {
  const body = JSON.stringify(checkout)
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body))
  const suffix = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('')
  const storageKey = 'slice-house-checkout-' + suffix
  let saved: string | null = null
  try { saved = sessionStorage.getItem(storageKey) } catch { /* In-memory retry still works. */ }
  const key = saved ?? (attempt?.body === body ? attempt.key : crypto.randomUUID())
  remember({ body, key })
  try { sessionStorage.setItem(storageKey, key) } catch { /* Storage is optional. */ }
  const response = await fetch('/api/orders', {
    method: 'POST',
    cache: 'no-store',
    headers: {
      'Content-Type': 'application/json', 'Idempotency-Key': key, ...await csrfHeaders(),
      ...(authenticatorCode ? { 'X-Authenticator-Code': authenticatorCode } : {}),
    },
    body,
  }).catch(() => { throw new Error('Could not confirm your order. Retry this checkout to check its status.') })
  const order = await orderResponse<Order>(response)
  try { sessionStorage.removeItem(storageKey) } catch { /* Storage is optional. */ }
  return order
}

export async function orderHistory(before?: number, signal?: AbortSignal) {
  const response = await fetch('/api/orders' + (before ? '?before=' + before : ''), { cache: 'no-store', signal })
  return orderResponse<{ orders: Order[]; next: number | null }>(response)
}
