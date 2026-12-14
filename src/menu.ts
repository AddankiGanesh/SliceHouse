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
export type SolidTopping = Exclude<Topping, { id: 'cheddar' }>
export type Pizza = (typeof menu)[number]
export const menuCategories = [
  ['all', 'All items', 'margherita'], ['veg', 'Veg pizzas', 'garden'], ['meat', 'Non-veg pizzas', 'tandoori'],
  ['burger', 'Burger pizzas', 'burger-veggie'], ['mini', 'Mini pizzas', 'mini-corn'], ['bread', 'Garlic breads', 'garlic-bread'],
  ['dips', 'Dips', 'garlic-dip'], ['tacos', 'Tacos', 'paneer-tacos'], ['parcels', 'Stuffed parcels', 'cheese-parcels'],
  ['fries', 'Fries & wedges', 'french-fries'], ['desserts', 'Desserts', 'lava-cake'], ['drinks', 'Beverages', 'lime-soda'],
  ['combos', 'Combos', 'mini-meal-cola'],
] as const
export type MenuCategory = typeof menuCategories[number][0]

type Extra = { name: string; price: number; description: string; category: string; dietary: string; tile: number; sheet?: string; includes?: string[] }
const extras: Record<string, Extra> = catalog.extras
const individualPrices = new Map([...menu.map(item => [item.id, item.price] as const),
  ...Object.entries(extras).map(([id, item]) => [id, item.price] as const)])

export type MenuItem = {
  id: string; name: string; price: number; detail: string; dietary: Dietary; category: MenuCategory
  tint: string; individualTotal?: number
}
export const fullMenu: MenuItem[] = [
  ...menu.map(pizza => ({ ...pizza, category: pizza.dietary })),
  ...Object.entries(extras).map(([id, item]): MenuItem => ({
    id, name: item.name, price: item.price, detail: item.description, dietary: item.dietary as Dietary,
    category: item.category as MenuCategory, tint: 'honey',
    individualTotal: item.includes?.reduce((sum, entry) => sum + (individualPrices.get(entry) ?? 0), 0),
  })),
]
export const comboComponents = new Map(Object.entries(extras).flatMap(([id, item]) =>
  item.includes ? [[id, item.includes] as const] : []))
export const partyPacks: Record<string, { name: string; quantity: number; meal?: string; includes?: string[] }> = catalog.partyPacks
export const productTiles = new Map(Object.entries(extras).map(([id, { tile, sheet = 'food' }]) => [id, { tile, sheet }]))
for (const [id, tile] of Object.entries({ 'coca-cola': 0, sprite: 1, 'lime-soda': 2, 'lava-cake': 3,
  'hazelnut-lava': 4, 'vanilla-lava': 5 })) productTiles.set(id, { tile, sheet: 'addons' })
export const sizes = Object.entries(catalog.sizes).map(([inches, size]) => ({ inches: Number(inches), ...size }))
export const crusts = Object.entries(catalog.crusts).map(([image, crust]) => ({ image, ...crust }))
export const basePrice = catalog.crusts['crust-hand'].price
export const taxRate = catalog.taxPercent / 100
const wholeRupees = new Intl.NumberFormat('en-IN', { currency: 'INR', style: 'currency', minimumFractionDigits: 0 })
const rupeesWithPaise = new Intl.NumberFormat('en-IN', { currency: 'INR', style: 'currency', minimumFractionDigits: 2 })
export const money = (amount: number) => (Number.isInteger(amount) ? wholeRupees : rupeesWithPaise).format(amount)
export const asset = (name: string) => import.meta.env.BASE_URL + 'images/' + name + '.webp'

export const toppingPhoto = (id: SolidTopping['id'], preferRoasted = true) =>
  asset('topping-pieces/' + (id === 'mozzarella' ? 'mozzarella-diced'
    : id + (preferRoasted || id === 'gouda' ? '-roasted' : '-baked-variant')))
