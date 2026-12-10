import catalog from '../shared/order-catalog.json'

export type Dietary = 'veg' | 'meat'

export const menu = [
  { id: 'margherita', ...catalog.menu['margherita'], detail: 'San Marzano tomato, mozzarella, fresh basil.', dietary: 'veg', tint: 'tomato' },
  { id: 'garden', ...catalog.menu['garden'], detail: 'Bell peppers, olives, mushrooms, red onions.', dietary: 'veg', tint: 'herb' },
  { id: 'four-cheese', ...catalog.menu['four-cheese'], detail: 'Mozzarella, cheddar, parmesan, and creamy gouda.', dietary: 'veg', tint: 'honey' },
  { id: 'tandoori', ...catalog.menu['tandoori'], detail: 'Tandoori chicken, red onions, green peppers.', dietary: 'meat', tint: 'tomato' },
  { id: 'bbq', ...catalog.menu['bbq'], detail: 'BBQ chicken, red onions, mozzarella, smoky sauce.', dietary: 'meat', tint: 'honey' },
  { id: 'pepperoni', ...catalog.menu['pepperoni'], detail: 'Pepperoni, stretchy mozzarella, tomato sauce.', dietary: 'meat', tint: 'tomato' },
  { id: 'pesto', ...catalog.menu['pesto'], detail: 'Basil pesto, roasted mushrooms, mozzarella.', dietary: 'veg', tint: 'herb' },
] as const

export const toppings = [
  { id: 'tomato', ...catalog.toppings['tomato'], dietary: 'veg' },
  { id: 'olives', ...catalog.toppings['olives'], dietary: 'veg' },
  { id: 'mushroom', ...catalog.toppings['mushroom'], dietary: 'veg' },
  { id: 'pepper', ...catalog.toppings['pepper'], dietary: 'veg' },
  { id: 'jalapeno', ...catalog.toppings['jalapeno'], dietary: 'veg' },
  { id: 'onion', ...catalog.toppings['onion'], dietary: 'veg' },
  { id: 'mozzarella', ...catalog.toppings['mozzarella'], dietary: 'veg' },
  { id: 'basil', ...catalog.toppings['basil'], dietary: 'veg' },
  { id: 'chicken', ...catalog.toppings['chicken'], dietary: 'meat' },
  { id: 'meat-pepperoni', ...catalog.toppings['meat-pepperoni'], dietary: 'meat' },
  { id: 'corn', ...catalog.toppings['corn'], dietary: 'veg' },
  { id: 'cheddar', ...catalog.toppings['cheddar'], dietary: 'veg' },
  { id: 'parmesan', ...catalog.toppings['parmesan'], dietary: 'veg' },
  { id: 'gouda', ...catalog.toppings['gouda'], dietary: 'veg' },
  { id: 'paneer', ...catalog.toppings['paneer'], dietary: 'veg' },
] as const

export type Topping = (typeof toppings)[number]
export type SolidTopping = Exclude<Topping, { id: 'mozzarella' | 'cheddar' }>
export type Pizza = (typeof menu)[number]
export const sizes = Object.entries(catalog.sizes).map(([inches, size]) => ({ inches: Number(inches), ...size }))
export const crusts = Object.entries(catalog.crusts).map(([image, crust]) => ({ image, ...crust }))
export const basePrice = catalog.crusts['crust-hand'].price
export const taxRate = catalog.taxPercent / 100
export const money = (amount: number) =>
  new Intl.NumberFormat('en-IN', { currency: 'INR', style: 'currency', minimumFractionDigits: Number.isInteger(amount) ? 0 : 2 }).format(amount)
export const asset = (name: string) => import.meta.env.BASE_URL + 'images/' + name + '.webp'

export const toppingPhoto = (id: SolidTopping['id'], preferRoasted = true) =>
  asset('topping-pieces/' + id + (preferRoasted || id === 'gouda' ? '-roasted' : '-baked-variant'))
