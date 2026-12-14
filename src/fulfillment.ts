import { apiFetch } from './browserEvents'
import { useCallback, useRef, useState } from 'react'
import branches from '../shared/fulfillment-stores.json'
import { csrfHeaders } from './auth'
import type { Account } from './auth'
import type { Address } from './checkoutAddress'
import { orderResponse } from './orders'

export const stores = Object.entries(branches).map(([id, branch]) => ({ id, ...branch }))
export type Fulfillment = 'DELIVERY' | 'DINE_IN'
export type SavedAddress = { id: string; label: string; address: Address }
export const emptyAddress: Address = { name: '', phone: '', street: '', city: '', pin: '' }
export const demoAddress: Address = { name: 'Demo Customer', phone: '9000000000', street: '10 Sample Lane', city: 'Hyderabad', pin: '500001' }
export const addressLine = ({ street, city, pin }: Pick<Address, 'street' | 'city' | 'pin'>) =>
  [street, city, pin].filter(Boolean).join(', ')

export async function saveAddress(label: string, address: Address, birthDate?: string) {
  return orderResponse<SavedAddress>(await apiFetch('/api/addresses', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...await csrfHeaders() },
    body: JSON.stringify({ label, address, birthDate }),
  }))
}

export function useAddressBook() {
  const [state, setState] = useState<{ owner: string | null; entries: SavedAddress[] | null; error: string }>({
    owner: null, entries: null, error: '',
  })
  const [selection, setSelection] = useState<{ owner: string; id: string } | null>(null)
  const active = useRef<AbortController | null>(null)

  const load = useCallback(async (account: Account | null) => {
    active.current?.abort()
    if (!account) {
      setState({ owner: null, entries: null, error: '' })
      setSelection(null)
      return
    }
    const controller = new AbortController()
    active.current = controller
    setState(current => current.owner === account.id
      ? { ...current, error: '' } : { owner: account.id, entries: null, error: '' })
    try {
      const response = await apiFetch('/api/addresses', { cache: 'no-store', signal: controller.signal })
      const entries = await orderResponse<SavedAddress[]>(response)
      if (!controller.signal.aborted) setState(current => {
        if (current.owner !== account.id) return current
        const fetchedIds = new Set(entries.map(entry => entry.id))
        const recentlySaved = current.entries?.filter(entry => !fetchedIds.has(entry.id)) ?? []
        return { owner: account.id, entries: [...entries, ...recentlySaved], error: '' }
      })
    } catch (failure) {
      if (!controller.signal.aborted) setState(current => ({
        ...current,
        error: failure instanceof Error ? failure.message : 'Could not load saved addresses.',
      }))
    }
  }, [])

  const selected = state.entries?.find(entry => selection?.owner === state.owner && entry.id === selection?.id)
    ?? state.entries?.[0]

  function select(id: string) {
    if (state.owner) setSelection({ owner: state.owner, id })
  }

  function add(entry: SavedAddress) {
    const owner = state.owner
    if (!owner) return
    setState(current => {
      if (current.owner !== owner) return current
      return { ...current, entries: [...(current.entries ?? []).filter(saved => saved.id !== entry.id), entry], error: '' }
    })
    setSelection({ owner, id: entry.id })
  }

  return { ...state, selected, load, select, add }
}

export type AddressBook = ReturnType<typeof useAddressBook>
