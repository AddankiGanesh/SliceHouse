import { csrfHeaders } from './auth'
import { checkoutProof } from './checkoutDevice'
import { parseAddressErrors } from './checkoutAddress'
import type { Address, AddressErrors } from './checkoutAddress'

type OrderItem = { productId: string | null; name: string; description: string; quantity: number; unitPaise: number }
export type Bill = {
  coupon: string | null
  discountPaise: number
  deliveryPaise: number
  subtotalPaise: number
  taxPaise: number
  totalPaise: number
}

export type Quote = Bill & {
  unavailable: Record<string, string>
  birthdayMissing: boolean
  couponError: string | null
}

export type Order = Bill & {
  orderNumber: string
  placedAt: string
  payment: 'DELIVERY' | 'AT_STORE' | 'DEMO'
  items: OrderItem[]
  destination?: { mode: 'DELIVERY' | 'DINE_IN'; storeId: string | null; name: string; street: string; city: string; pin: string }
}
export type OrderLocation =
  | { fulfillment?: 'DELIVERY'; address: Address; savedAddressId?: never }
  | { fulfillment: 'DELIVERY'; savedAddressId: string; address?: never }
  | { fulfillment: 'DINE_IN'; storeId: string }

type Checkout = {
  coupon?: string
  expectedTotalPaise: number
  items: { id: string; quantity: number }[]
  payment: Order['payment']
} & OrderLocation

export class OrderApiError extends Error {
  readonly status: number
  readonly fields: AddressErrors
  constructor(message: string, status: number, fields: AddressErrors = {}) {
    super(message)
    this.status = status
    this.fields = fields
  }
}

export async function orderResponse<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => null)
  if (response.ok && body) return body as T
  const hint = response.status === 401 ? 'Please sign in again.'
    : response.status === 403 ? 'Your checkout session changed. Please try again.'
    : response.status === 429 ? 'Too many checkout attempts. Please try again later.'
    : 'The order service is unavailable. Please try again.'
  throw new OrderApiError(body?.message ?? hint, response.status, parseAddressErrors(body?.fields))
}

export async function submitOrder(checkout: Checkout, attempt: { body: string; key: string } | undefined,
  remember: (attempt: { body: string; key: string }) => void): Promise<Order> {
  const body = JSON.stringify(checkout)
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body))
  const suffix = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('')
  const storageKey = 'slice-house-checkout-' + suffix
  let saved: string | null = null
  try { saved = sessionStorage.getItem(storageKey) } catch { /* In-memory retry still works. */ }
  const key = saved ?? (attempt?.body === body ? attempt.key : crypto.randomUUID())
  remember({ body, key })
  try { sessionStorage.setItem(storageKey, key) } catch { /* Storage is optional. */ }
  const headers = { 'Content-Type': 'application/json', 'Idempotency-Key': key, ...await csrfHeaders() }
  const { challenge } = await orderResponse<{ challenge: string }>(
    await fetch('/api/orders/challenge', { method: 'POST', cache: 'no-store', headers, body }),
  )
  const proof = await checkoutProof(challenge)
  const response = await fetch('/api/orders', {
    method: 'POST',
    cache: 'no-store',
    headers: { ...headers, ...proof },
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

export async function quoteOrder(items: Checkout['items'], fulfillment: 'DELIVERY' | 'DINE_IN', coupon: string, signal: AbortSignal) {
  return orderResponse<Quote>(await fetch('/api/orders/quote', {
    method: 'POST', signal, cache: 'no-store',
    headers: { 'Content-Type': 'application/json', ...await csrfHeaders() },
    body: JSON.stringify({ items, fulfillment, coupon }),
  }))
}

export async function reorder(orderNumber: string, signal: AbortSignal) {
  return orderResponse<{ items: OrderItem[]; skipped: string[] }>(await fetch('/api/orders/' + encodeURIComponent(orderNumber) + '/reorder', { cache: 'no-store', signal }))
}
