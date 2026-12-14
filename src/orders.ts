import { apiFetch } from './browserEvents'
import { csrfHeaders } from './auth'
import { checkoutProof } from './checkoutDevice'
import { parseAddressErrors } from './checkoutAddress'
import { payWithRazorpay } from './razorpayCheckout'
import type { PaymentInstructions, RazorpayMode } from './razorpayCheckout'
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
  razorpayMode?: RazorpayMode | null
  razorpayTest?: boolean
}

export type Order = Bill & {
  orderNumber: string
  placedAt: string
  payment: 'DELIVERY' | 'AT_STORE' | 'DEMO' | 'RAZORPAY'
  razorpayMode?: RazorpayMode | null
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
  razorpayMode?: RazorpayMode
} & OrderLocation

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

export async function orderResponse<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => null)
  if (response.ok && body) return body as T
  const hint = response.status === 401 ? 'Please sign in again.'
    : response.status === 403 ? 'Your checkout session changed. Please try again.'
    : response.status === 429 ? 'Too many checkout attempts. Please try again later.'
    : 'We couldn’t reach ordering. Please try again when service is available.'
  throw new OrderApiError(body?.message ?? hint, response.status, parseAddressErrors(body?.fields), body?.code)
}

export async function submitOrder(checkout: Checkout, accountEmail: string, attempt: { body: string; key: string } | undefined,
  remember: (attempt: { body: string; key: string }) => void, popup: (opened: boolean) => void,
  onPendingPayment: (number: string, checkoutStorageKey: string) => void): Promise<Order> {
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
    await apiFetch('/api/orders/challenge', { method: 'POST', cache: 'no-store', headers, body }),
  )
  const proof = await checkoutProof(challenge)
  const response = await apiFetch('/api/orders', {
    method: 'POST',
    cache: 'no-store',
    headers: { ...headers, ...proof },
    body,
  }).catch(() => { throw new Error('Could not confirm your order. Retry this checkout to check its status.') })
  const result = await orderResponse<Order | PaymentInstructions>(response)
  let order: Order
  if ('pendingOrder' in result) {
    if ((result.razorpayMode ?? 'test') !== (checkout.razorpayMode ?? 'test')) {
      throw new OrderApiError('The Razorpay mode changed. Reopen checkout to review your payment options.', 409)
    }
    onPendingPayment(result.pendingOrder, storageKey)
    order = await finishPayment(result, accountEmail, popup)
  } else {
    order = result
  }
  try { sessionStorage.removeItem(storageKey) } catch { /* Storage is optional. */ }
  return order
}

async function finishPayment(instructions: PaymentInstructions, email: string, popup: (opened: boolean) => void) {
  const confirmation = await payWithRazorpay(instructions, email, popup)
  return orderResponse<Order>(await apiFetch('/api/orders/' + encodeURIComponent(instructions.pendingOrder) + '/confirm-payment', {
    method: 'POST', cache: 'no-store',
    headers: { 'Content-Type': 'application/json', ...await csrfHeaders() },
    body: JSON.stringify(confirmation),
  }).catch(() => { throw new Error('We couldn’t confirm your payment. Check its status before paying again.') }))
}

export async function checkPayment(number: string) {
  return orderResponse<Order>(await apiFetch('/api/orders/' + encodeURIComponent(number) + '/check-payment', {
    method: 'POST', cache: 'no-store', headers: await csrfHeaders(),
  }))
}

export async function resumePayment(number: string, email: string, popup: (opened: boolean) => void) {
  const result = await orderResponse<Order | PaymentInstructions>(await apiFetch('/api/orders/' + encodeURIComponent(number) + '/resume-payment', {
    method: 'POST', cache: 'no-store', headers: await csrfHeaders(),
  }))
  return 'pendingOrder' in result ? finishPayment(result, email, popup) : result
}

export async function orderHistory(before?: number, signal?: AbortSignal) {
  const response = await apiFetch('/api/orders' + (before ? '?before=' + before : ''), { cache: 'no-store', signal })
  const history = await orderResponse<{ orders: Order[]; next: number | null }>(response)
  if (!Array.isArray(history.orders)) throw new OrderApiError('We couldn’t load your orders. Please try again.', response.status)
  return history
}

export async function quoteOrder(items: Checkout['items'], fulfillment: 'DELIVERY' | 'DINE_IN', coupon: string, signal: AbortSignal) {
  return orderResponse<Quote>(await apiFetch('/api/orders/quote', {
    method: 'POST', signal, cache: 'no-store',
    headers: { 'Content-Type': 'application/json', ...await csrfHeaders() },
    body: JSON.stringify({ items, fulfillment, coupon }),
  }))
}

export async function reorder(orderNumber: string, signal: AbortSignal) {
  return orderResponse<{ items: OrderItem[]; skipped: string[] }>(await apiFetch('/api/orders/' + encodeURIComponent(orderNumber) + '/reorder', { cache: 'no-store', signal }))
}
