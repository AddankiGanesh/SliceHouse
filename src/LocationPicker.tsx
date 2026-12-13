import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import CheckoutAddressFields from './CheckoutAddressFields'
import { addressError, readCheckoutAddress, validateAddress } from './checkoutAddress'
import type { AddressErrors } from './checkoutAddress'
import { addressLine, emptyAddress, saveAddress, stores } from './fulfillment'
import type { AddressBook, Fulfillment, SavedAddress } from './fulfillment'
import { OrderApiError } from './orders'

export function ModeSwitch({ mode, onChange, disabled = false }: {
  mode: Fulfillment; onChange: (mode: Fulfillment) => void; disabled?: boolean
}) {
  return <div className="fulfillment-modes" role="group" aria-label="Order type">
    <button type="button" disabled={disabled} aria-pressed={mode === 'DELIVERY'} onClick={() => onChange('DELIVERY')}>Delivery</button>
    <button type="button" disabled={disabled} aria-pressed={mode === 'DINE_IN'} onClick={() => onChange('DINE_IN')}>Dine-in</button>
  </div>
}

export function StorePicker({ selected, onChange, disabled = false }: {
  selected: string; onChange: (id: string) => void; disabled?: boolean
}) {
  const branch = stores.find(store => store.id === selected)
  return <div className="store-picker">
    <label>Restaurant
      <select required value={selected} disabled={disabled} onChange={event => onChange(event.target.value)}>
        <option value="">Select a restaurant</option>
        {stores.map(store => <option key={store.id} value={store.id}>{store.city}</option>)}
      </select>
    </label>
    {branch && <p><strong>{branch.name}</strong><br/>{addressLine(branch)}</p>}
  </div>
}

export function SavedAddressForm({ onSave, onCancel, name = '', phone = '', cancelLabel = 'Cancel', birthdayMax }: {
  onSave: (entry: SavedAddress, birthDate?: string) => void; onCancel: () => void
  name?: string; phone?: string; cancelLabel?: string; birthdayMax?: string
}) {
  const [form, setForm] = useState({ ...emptyAddress, name, phone })
  const [fields, setFields] = useState<AddressErrors>({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const input = readCheckoutAddress(event.currentTarget)
    const label = String(new FormData(event.currentTarget).get('label') ?? '').trim()
    const birthday = event.currentTarget.querySelector<HTMLInputElement>('[name="birthDate"]')
    if (birthday && !birthday.reportValidity()) return
    const birthDate = birthday?.value || undefined
    const next = validateAddress(input)
    setFields(next)
    setError('')
    if (!label || Object.keys(next).length) {
      if (!label) setError('Enter an address label, such as Home or Work.')
      return
    }
    setBusy(true)
    try {
      onSave(await saveAddress(label, input, birthDate), birthDate)
    } catch (failure) {
      if (failure instanceof OrderApiError) setFields(failure.fields)
      setError(failure instanceof Error ? failure.message : 'Could not save this address.')
    } finally {
      setBusy(false)
    }
  }

  return <form className="address-editor checkout" onSubmit={submit} noValidate>
    <label>Address label<input name="label" maxLength={40} placeholder="Home, work…" defaultValue="Home" disabled={busy} required/></label>
    <CheckoutAddressFields idPrefix="saved-address" address={form} errors={fields} disabled={busy}
      onChange={(field, value) => {
        setForm(current => ({ ...current, [field]: value }))
        setFields(current => current[field] ? { ...current, [field]: addressError(field, value) } : current)
      }}
      onBlur={(field, value) => setFields(current => ({ ...current, [field]: addressError(field, value) }))}/>
    {birthdayMax && <label>Date of birth (optional)
      <input name="birthDate" type="date" autoComplete="bday" min="0001-01-01" max={birthdayMax} disabled={busy}/>
      <small>Check your date before saving. Your birthday can be set once.</small>
    </label>}
    {error && <p className="account-error" role="alert">{error}</p>}
    <div className="location-actions">
      <button type="submit" className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Save address'}</button>
      <button type="button" className="button secondary" onClick={onCancel} disabled={busy}>{cancelLabel}</button>
    </div>
  </form>
}

export function AddressChoices({ book, onPick }: { book: AddressBook; onPick: (id: string) => void }) {
  return <>
    {book.error && <p className="account-error" role="alert">{book.error}</p>}
    {book.entries === null && !book.error && <p role="status">Loading addresses…</p>}
    {book.entries?.length === 0 && <p>No saved addresses yet.</p>}
    {!!book.entries?.length && <ul className="address-list">{book.entries.map(entry => <li key={entry.id}>
      <button type="button" className="address-choice-button"
        aria-pressed={book.selected?.id === entry.id} onClick={() => onPick(entry.id)}>
        <span><strong>{entry.label}</strong><small>{addressLine(entry.address)}</small></span>
        {book.selected?.id === entry.id && <span className="address-selected">Selected</span>}
      </button>
    </li>)}</ul>}
  </>
}

export default function LocationPicker({ book, mode, onMode, storeId, onStore, onClose, onSignIn }: {
  book: AddressBook; mode: Fulfillment; onMode: (mode: Fulfillment) => void; storeId: string;
  onStore: (id: string) => void; onClose: () => void; onSignIn: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [adding, setAdding] = useState(false)

  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { element?.close(); document.body.style.overflow = previous }
  }, [])

  return <dialog ref={dialog} className="cart-dialog" aria-labelledby="location-title"
    onCancel={event => { event.preventDefault(); onClose() }}
    onClick={event => { if (event.target === event.currentTarget) onClose() }}>
    <div className="drawer">
      <div className="drawer-head"><h2 id="location-title">Order location</h2>
        <button className="icon-button" type="button" onClick={onClose} aria-label="Close order location">×</button></div>
      <div className="location-body">
        <ModeSwitch mode={mode} onChange={next => { onMode(next); setAdding(false) }}/>
        {mode === 'DINE_IN' ? <>
          <StorePicker selected={storeId} onChange={onStore}/>
          <button type="button" className="button primary" onClick={onClose} disabled={!storeId}>Use this restaurant</button>
        </> : book.owner ? adding
          ? <SavedAddressForm onSave={entry => { book.add(entry); onClose() }} onCancel={() => setAdding(false)}/>
          : <>
            <AddressChoices book={book} onPick={id => { book.select(id); onClose() }}/>
            <button type="button" className="button primary" onClick={() => setAdding(true)}>Add a new address</button>
          </>
          : <>
            <p>Sign in to choose or save an address. You can browse the menu now and enter an address at checkout.</p>
            <button type="button" className="button primary" onClick={onSignIn}>Sign in to save an address</button>
          </>}
      </div>
    </div>
  </dialog>
}
