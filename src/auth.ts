import { apiFetch } from './browserEvents'
import { checkoutLoginHeaders } from './checkoutDevice'

export type Account = { id: string; name: string; email: string; phone?: string | null; birthdayMd?: number | null; birthDate?: string | null; googleLinked?: boolean; mfaEnabled?: boolean }

export function normalizeAccountPhone(input: string) {
  const compact = input.trim().replace(/[ ().-]/g, '')
  return /^\+?[0-9]{10,15}$/.test(compact) ? compact : null
}

export async function updateProfile(name: string, phone: string, email: string, birthDate?: string): Promise<Account | { verificationRequired: true }> {
  return authRequest('profile', { method: 'POST', headers: { 'Content-Type': 'application/json', ...await csrfHeaders() },
    body: JSON.stringify({ name, phone, email, birthDate }) }).then(response => response.json())
}

async function authRequest(path: string, init?: RequestInit) {
  try {
    const response = await apiFetch('/api/auth/' + path, { ...init, cache: 'no-store' })
    if (response.ok && response.status !== 200) return response
    if (response.ok && response.headers.get('content-type')?.includes('application/json')) return response

    const body = await response.json().catch(() => null)
    const message = response.status >= 500 ? 'This part of Slice House is temporarily unavailable. Please try again shortly.'
      : response.status === 429 ? 'There have been too many attempts. Wait a little and try again.'
      : 'Could not complete the request. Try again.'
    throw new Error(body?.message ?? message)
  } catch (error) {
    if (error instanceof TypeError || error instanceof DOMException) {
      throw new Error('We couldn’t reach Slice House. Check your connection and try again.')
    }
    throw error
  }
}

export async function currentAccount(): Promise<Account | null> {
  const response = await apiFetch('/api/auth/me', { cache: 'no-store' }).catch(() => null)
  if (response?.status === 401) return null
  if (!response?.ok || !response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('The account service is unavailable. Try again shortly.')
  }
  return response.json()
}

export async function csrfHeaders(): Promise<Record<string, string>> {
  const csrf: { headerName: string; token: string } = await (await authRequest('csrf')).json()
  return { [csrf.headerName]: csrf.token }
}

type AuthAction = 'login' | 'register' | 'verify' | 'logout' | 'password/forgot' | 'password/reset'
  | 'mfa/setup' | 'mfa/enable' | 'mfa/disable' | 'mfa/verify' | 'mfa/cancel'

export async function authAction(path: AuthAction, data?: Record<string, string | boolean>) {
  const device = path === 'login' || path === 'verify' ? await checkoutLoginHeaders() : {}
  return authRequest(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...await csrfHeaders(), ...device },
    body: data ? JSON.stringify(data) : undefined,
  })
}

export type AuthDestination = 'profile' | 'checkout'

export async function authProviders(): Promise<{ google: boolean; mfa: boolean }> {
  return (await authRequest('providers')).json()
}

export async function mfaPending() {
  return (await (await authRequest('mfa/status')).json()).pending === true
}

export async function beginGoogle(destination: AuthDestination, password?: string) {
  const device = password === undefined ? await checkoutLoginHeaders() : {}
  const response = await authRequest('google/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...await csrfHeaders(), ...device },
    body: JSON.stringify({ destination: destination.toUpperCase(), link: password !== undefined, password }),
  })
  const data = await response.json()
  if (data.url !== '/api/auth/google/authorize/google') throw new Error('Could not start Google sign-in.')
  window.location.assign(data.url)
}

export function googleReturn() {
  const params = new URLSearchParams(window.location.search)
  const result = params.get('google')
  const destination = params.get('return') === 'checkout' ? 'checkout' : 'profile'
  if (result === null) return null
  return { result, destination }
}

export function googleNotice(result?: string) {
  switch (result) {
    case 'success':
    case 'mfa-required': return ''
    case 'linked': return 'Google is now linked to your Slice House account.'
    case 'existing-account': return 'An account already uses that email. Sign in with your Slice House password, then link Google from your profile.'
    case 'link-conflict': return 'That Google account is already linked, or your Slice House account has a Google sign-in.'
    case 'unverified-email': return 'Use a verified Gmail or Google Workspace account, or register with your email and password.'
    case undefined: return ''
    default: return 'Google sign-in didn’t finish. Choose Continue with Google to try again. You can return to your cart afterward.'
  }
}

export async function verifyProfileEmail(code: string): Promise<Account> {
  return authRequest('profile/verify-email', { method: 'POST', headers: { 'Content-Type': 'application/json', ...await csrfHeaders() },
    body: JSON.stringify({ code }) }).then(response => response.json())
}
