import rules from '../shared/checkout-address.json'

export type AddressField = keyof typeof rules.fields
export type Address = Record<AddressField, string>
export type AddressErrors = Partial<Record<AddressField, string>>

export const addressFields = Object.keys(rules.fields) as AddressField[]
export const addressRules = rules.fields
const formats = Object.fromEntries(addressFields.map(field =>
  [field, new RegExp('^(?:' + rules.fields[field].format + ')$', 'u')])) as Record<AddressField, RegExp>
const phoneInput = new RegExp('^(?:' + rules.phoneInput + ')$', 'u')

function nationalPhoneNumber(value: string) {
  if (!phoneInput.test(value)) return null
  const compact = value.replace(/[() .-]/g, '')
  if (compact.startsWith('+')) return compact.startsWith('+91') ? compact.slice(3) : null
  if (compact.startsWith('0091')) return compact.slice(4)
  if (compact.length === 12 && compact.startsWith('91')) return compact.slice(2)
  if (compact.length === 11 && compact.startsWith('0')) return compact.slice(1)
  return compact
}

export function addressError(field: AddressField, input: string) {
  const value = input.trim()
  const rule = addressRules[field]
  if (!value) return rule.required
  if (value.length > rule.maxLength) return rule.label + ' must be ' + rule.maxLength + ' characters or fewer.'
  const formatted = field === 'phone' ? nationalPhoneNumber(value) : value
  return formatted !== null && formats[field].test(formatted) ? undefined : rule.invalid
}

export function validateAddress(input: Address) {
  const errors: AddressErrors = {}
  for (const field of addressFields) {
    const error = addressError(field, input[field])
    if (error) errors[field] = error
  }
  return errors
}

export function parseAddressErrors(value: unknown): AddressErrors {
  if (!value || typeof value !== 'object') return {}
  const errors: AddressErrors = {}
  const record = value as Record<string, unknown>
  for (const field of addressFields) {
    const message = record[field]
    if (typeof message === 'string') errors[field] = message
  }
  return errors
}

export function readCheckoutAddress(form: HTMLFormElement): Address {
  const fields = new FormData(form)
  return Object.fromEntries(addressFields.map(field => [field, String(fields.get(field) ?? '')])) as Address
}
