export type Dietary = 'veg' | 'meat'

export const menu = [
  { id: 'margherita', name: 'Classic Margherita', detail: 'San Marzano tomato, mozzarella, fresh basil.', dietary: 'veg', price: 299, tint: 'tomato' },
  { id: 'garden', name: 'Garden Party', detail: 'Bell peppers, olives, mushrooms, red onions.', dietary: 'veg', price: 369, tint: 'herb' },
  { id: 'four-cheese', name: 'Four Cheese', detail: 'Mozzarella, cheddar, parmesan, and creamy gouda.', dietary: 'veg', price: 419, tint: 'honey' },
  { id: 'tandoori', name: 'Tandoori Chicken', detail: 'Tandoori chicken, red onions, green peppers.', dietary: 'meat', price: 449, tint: 'tomato' },
  { id: 'bbq', name: 'Smoky BBQ Chicken', detail: 'BBQ chicken, red onions, mozzarella, smoky sauce.', dietary: 'meat', price: 469, tint: 'honey' },
  { id: 'pepperoni', name: 'Double Pepperoni', detail: 'Pepperoni, stretchy mozzarella, tomato sauce.', dietary: 'meat', price: 489, tint: 'tomato' },
  { id: 'pesto', name: 'Pesto Mushroom', detail: 'Basil pesto, roasted mushrooms, mozzarella.', dietary: 'veg', price: 419, tint: 'herb' },
] as const

export const toppings = [
  { id: 'tomato', name: 'Cherry tomatoes', dietary: 'veg', price: 25 },
  { id: 'olives', name: 'Black olives', dietary: 'veg', price: 30 },
  { id: 'mushroom', name: 'Fresh mushrooms', dietary: 'veg', price: 35 },
  { id: 'pepper', name: 'Bell peppers', dietary: 'veg', price: 30 },
  { id: 'jalapeno', name: 'Jalapeños', dietary: 'veg', price: 25 },
  { id: 'onion', name: 'Red onions', dietary: 'veg', price: 20 },
  { id: 'mozzarella', name: 'Mozzarella', dietary: 'veg', price: 50 },
  { id: 'basil', name: 'Fresh basil', dietary: 'veg', price: 25 },
  { id: 'chicken', name: 'Tandoori chicken', dietary: 'meat', price: 75 },
  { id: 'meat-pepperoni', name: 'Pepperoni', dietary: 'meat', price: 75 },
  { id: 'corn', name: 'Sweet corn', dietary: 'veg', price: 25 },
  { id: 'cheddar', name: 'Shredded cheddar', dietary: 'veg', price: 45 },
  { id: 'parmesan', name: 'Parmesan-style flakes', dietary: 'veg', price: 50 },
  { id: 'gouda', name: 'Gouda cubes', dietary: 'veg', price: 50 },
  { id: 'paneer', name: 'Spiced paneer', dietary: 'veg', price: 55 },
] as const

export type Topping = (typeof toppings)[number]
export type SolidTopping = Exclude<Topping, { id: 'mozzarella' | 'cheddar' }>
export type Pizza = (typeof menu)[number]
export const basePrice = 249
export const taxRate = 0.05
export const money = (amount: number) =>
  new Intl.NumberFormat('en-IN', { currency: 'INR', style: 'currency', minimumFractionDigits: Number.isInteger(amount) ? 0 : 2 }).format(amount)
export const asset = (name: string) => import.meta.env.BASE_URL + 'images/' + name + '.webp'

export const toppingPhoto = (id: SolidTopping['id'], preferRoasted = true) =>
  asset('topping-pieces/' + id + (preferRoasted || id === 'gouda' ? '-roasted' : '-baked-variant'))
