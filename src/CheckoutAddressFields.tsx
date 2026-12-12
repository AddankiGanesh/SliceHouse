import { addressFields, addressRules } from './checkoutAddress'
import type { Address, AddressErrors, AddressField } from './checkoutAddress'

const autocomplete: Record<AddressField, string> = {
  name: 'name', phone: 'tel', street: 'street-address', city: 'address-level2', pin: 'postal-code',
}

export default function CheckoutAddressFields({ address, errors, disabled, onChange, onBlur, idPrefix = 'delivery' }: {
  address: Address
  errors: AddressErrors
  disabled: boolean
  onChange: (field: AddressField, value: string) => void
  onBlur: (field: AddressField, value: string) => void
  idPrefix?: string
}) {
  return <fieldset disabled={disabled}><legend>Delivery address</legend>
    {addressFields.map(field => {
      const error = errors[field]
      const id = idPrefix + '-' + field
      return <label key={field} htmlFor={id}>
        {addressRules[field].label}
        <input id={id} name={field} required type={field === 'phone' ? 'tel' : 'text'}
          autoComplete={'shipping ' + autocomplete[field]} inputMode={field === 'pin' ? 'numeric' : undefined}
          maxLength={addressRules[field].maxLength} value={address[field]}
          aria-invalid={error ? true : undefined} aria-describedby={error ? id + '-error' : undefined}
          onChange={event => onChange(field, event.target.value)}
          onBlur={event => {
            // The submit handler validates every field without shifting the button under the pointer.
            if (!(event.relatedTarget instanceof HTMLButtonElement && event.relatedTarget.type === 'submit')) {
              onBlur(field, event.target.value)
            }
          }}/>
        {error && <span id={id + '-error'} className="checkout-field-error">{error}</span>}
      </label>
    })}
  </fieldset>
}
