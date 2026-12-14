import { basePrice, comboComponents, crusts, fullMenu, partyPacks, sizes, toppings } from './menu'

const products = new Map(fullMenu.map(item => [item.id, item]))
export const pizzaSizes = sizes.filter(size => size.inches >= 10)

export function pizzaType(id: string) {
  const category = products.get(id)?.category
  if (category === 'mini') return 'mini'
  if (category === 'veg' || category === 'meat') return 'regular'
}

export function pizzaOptions(id: string) {
  const type = pizzaType(id)
  if (!type) return []
  return type === 'mini' ? sizes.filter(size => size.inches === 8) : pizzaSizes
}

export function configuredPizza(id: string, inches: number, crustImage: string, extras: Record<string, number>) {
  const product = products.get(id)!
  const mini = pizzaType(id) === 'mini'
  const size = pizzaOptions(id).find(option => option.inches === inches)!
  const crust = crusts.find(option => option.image === crustImage)!
  const selected = toppings.flatMap(topping => Array<ToppingChoice>(extras[topping.id] ?? 0).fill(topping))
  const price = product.price + (mini ? 0 : size.extra) + crust.price - basePrice
    + selected.reduce((total, topping) => total + topping.price, 0)
  const counts = toppings.filter(topping => extras[topping.id]).map(topping => `${extras[topping.id]} × ${topping.name}`)
  return {
    id: `pizza:${id}:${inches}:${crustImage}:${selected.map(topping => topping.id).sort().join(',')}`,
    name: product.name, price, qty: 1, image: id,
    description: [`${size.name} (${inches} inch)`, crust.name, ...counts].join(', '),
  }
}

type ToppingChoice = (typeof toppings)[number]

export function packOptions(id: string) {
  const pack = partyPacks[id]
  const meal = products.get(pack?.meal ?? id)
  const components = pack?.includes ?? comboComponents.get(pack?.meal ?? id)
  if (!components) return
  const pizzas = components.filter(component => pizzaType(component))
  if (pizzas.length !== 1) return
  const pizza = products.get(pizzas[0])!
  const quantity = pack?.quantity ?? 1
  const alternatives = fullMenu.filter(item => pizzaType(item.id) === pizzaType(pizza.id))
  const sides = components.filter(component => component !== pizza.id).map(component => products.get(component)!)
  const individualTotal = (pizza.price + sides.reduce((sum, item) => sum + item.price, 0)) * quantity
  const basePrice = meal ? meal.price * quantity : individualTotal
  return { id, name: pack?.name ?? meal!.name, image: pack?.meal ?? (pack ? 'mini-meal-cola' : id),
    quantity, pizza, alternatives, sides, basePrice, individualTotal }
}

export function configuredPack(pack: NonNullable<ReturnType<typeof packOptions>>, quantities: Record<string, number>) {
  const selected = pack.alternatives.filter(item => quantities[item.id] > 0)
  const price = pack.basePrice + selected.reduce((total, item) => total + quantities[item.id] * Math.max(0, item.price - pack.pizza.price), 0)
  const choices = selected.map(item => `${item.id}=${quantities[item.id]}`).sort().join(',')
  const description = [...selected.map(item => `${quantities[item.id]} × ${item.name}`),
    ...pack.sides.map(item => `${pack.quantity} × ${item.name}`)].join(', ')
  return { id: `pack:${pack.id}:${choices}`, name: pack.name, price, description, qty: 1, image: pack.image }
}

export function productImage(id: string) {
  if (id.startsWith('custom:')) return 'cheese-pizza'
  const [kind, product] = id.split(':')
  if (kind === 'pizza') return product
  if (kind === 'pack') return packOptions(product)?.image ?? 'mini-meal-cola'
  return id
}
