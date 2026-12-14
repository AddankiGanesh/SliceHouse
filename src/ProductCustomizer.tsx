import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { basePrice, crusts, fullMenu, money, toppings } from './menu'
import { configuredPack, configuredPizza, packOptions, pizzaOptions } from './productOptions'

type ConfiguredItem = ReturnType<typeof configuredPizza> | ReturnType<typeof configuredPack>
type Props = { id: string; onClose: () => void; onAdd: (item: ConfiguredItem) => void; quantityInCart: (id: string) => number }

function Stepper({ label, count, decrease, increase }: {
  label: string; count: number; decrease?: () => void; increase?: () => void
}) {
  return <div className="quantity" role="group" aria-label={label}>
    <button type="button" aria-label={'Remove one ' + label} disabled={!decrease} onClick={decrease}>−</button>
    <span aria-label={`${count} selected`}>{count}</span>
    <button type="button" aria-label={'Add one ' + label} disabled={!increase} onClick={increase}>+</button>
  </div>
}

function ChangePrice({ difference, each = false }: { difference: number; each?: boolean }) {
  return <small>{difference === 0 ? 'Included' : (difference > 0 ? '+' : '−') + money(Math.abs(difference)) + (each ? ' each' : '')}</small>
}

function AddConfigured({ item, ready = true, onAdd, quantityInCart }: Pick<Props, 'onAdd' | 'quantityInCart'> & {
  item: ConfiguredItem; ready?: boolean
}) {
  const full = quantityInCart(item.id) >= 99
  return <div className="product-config-footer">
    <button type="button" className="button primary wide" disabled={!ready || full} onClick={() => onAdd(item)}>
      {full ? 'Cart limit reached' : <>Add to cart <span>{money(item.price)}</span></>}
    </button>
  </div>
}

function PizzaOptions({ id, onAdd, quantityInCart }: Pick<Props, 'id' | 'onAdd' | 'quantityInCart'>) {
  const options = pizzaOptions(id)
  const [diameter, setDiameter] = useState(options[0].inches)
  const [crust, setCrust] = useState('crust-hand')
  const [extras, setExtras] = useState<Record<string, number>>({})
  const selected = Object.values(extras).reduce((sum, count) => sum + count, 0)
  const item = configuredPizza(id, diameter, crust, extras)
  const product = fullMenu.find(pizza => pizza.id === id)!
  return <>
    <div className="product-config-body">
      <p>{product.detail}</p>
      <fieldset><legend>Size</legend>
        {options.map(size => <label className="product-config-choice" key={size.inches}>
          <input type="radio" name="pizza-size" checked={diameter === size.inches} onChange={() => setDiameter(size.inches)}/>
          <span>{size.name} · {size.inches}″</span><ChangePrice difference={options.length === 1 ? 0 : size.extra}/>
        </label>)}
      </fieldset>
      <fieldset><legend>Crust</legend>
        {crusts.map(option => <label className="product-config-choice" key={option.image}>
          <input type="radio" name="pizza-crust" checked={crust === option.image} onChange={() => setCrust(option.image)}/>
          <span>{option.name}</span><ChangePrice difference={option.price - basePrice}/>
        </label>)}
      </fieldset>
      <details className="product-config-toppings">
        <summary>Extra toppings{selected ? ` (${selected})` : ''}</summary>
        <p>Add up to 3 portions per topping.</p>
        {toppings.map(topping => {
          const count = extras[topping.id] ?? 0
          return <div className="product-config-item" key={topping.id}>
            <span>{topping.name}<ChangePrice difference={topping.price} each/></span>
            <Stepper label={topping.name} count={count}
              decrease={count ? () => setExtras({ ...extras, [topping.id]: count - 1 }) : undefined}
              increase={count < 3 ? () => setExtras({ ...extras, [topping.id]: count + 1 }) : undefined}/>
          </div>
        })}
      </details>
    </div>
    <AddConfigured item={item} onAdd={onAdd} quantityInCart={quantityInCart}/>
  </>
}

function PackOptions({ pack, onAdd, quantityInCart }: Pick<Props, 'onAdd' | 'quantityInCart'> & {
  pack: NonNullable<ReturnType<typeof packOptions>>
}) {
  const defaultId = pack.pizza.id
  const [quantities, setQuantities] = useState<Record<string, number>>({ [defaultId]: pack.quantity })
  const remaining = pack.quantity - Object.values(quantities).reduce((sum, count) => sum + count, 0)
  const item = configuredPack(pack, quantities)
  function increase(id: string) {
    setQuantities(current => {
      const free = pack.quantity - Object.values(current).reduce((sum, count) => sum + count, 0)
      if (!free && (id === defaultId || !current[defaultId])) return current
      const next = { ...current, [id]: (current[id] ?? 0) + 1 }
      if (!free) next[defaultId] = current[defaultId] - 1
      return next
    })
  }
  return <>
    <div className="product-config-body">
      <div className="pack-includes"><strong>Included in this pack</strong>
        <p>{pack.quantity} {pack.quantity === 1 ? 'pizza' : 'pizzas'}{pack.sides.map(side => ` · ${pack.quantity} × ${side.name}`).join('')}</p>
      </div>
      <fieldset><legend>Choose your pizzas</legend>
        <p role="status">{remaining ? `Choose ${remaining} more.` : `${pack.quantity} of ${pack.quantity} selected.`}</p>
        {pack.alternatives.map(pizza => {
          const count = quantities[pizza.id] ?? 0
          const extra = Math.max(0, pizza.price - pack.pizza.price)
          return <div className="product-config-item" key={pizza.id}>
            <span>{pizza.name}<ChangePrice difference={extra} each/></span>
            <Stepper label={pizza.name} count={count}
              decrease={count ? () => setQuantities(current => ({ ...current, [pizza.id]: Math.max(0, current[pizza.id] - 1) })) : undefined}
              increase={remaining || (pizza.id !== defaultId && quantities[defaultId] > 0) ? () => increase(pizza.id) : undefined}/>
          </div>
        })}
      </fieldset>
    </div>
    <AddConfigured item={item} ready={remaining === 0} onAdd={onAdd} quantityInCart={quantityInCart}/>
  </>
}

export default function ProductCustomizer({ id, onClose, onAdd, quantityInCart, photo }: Props & { photo: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const pack = packOptions(id)
  const title = pack?.name ?? fullMenu.find(item => item.id === id)?.name
  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    const originalOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { element?.close(); document.body.style.overflow = originalOverflow }
  }, [])
  function dismiss(item?: ConfiguredItem) {
    dialog.current?.close()
    if (item) onAdd(item)
    else onClose()
  }
  return <dialog ref={dialog} className="product-config" aria-labelledby="product-config-title"
    onCancel={event => { event.preventDefault(); dismiss() }}
    onClick={event => { if (event.target === event.currentTarget) dismiss() }}>
    <div className="product-config-layout">
      <header className="product-config-head">{photo}<h2 id="product-config-title">{title}</h2>
        <button type="button" aria-label="Close options" className="icon-button" onClick={() => dismiss()}>×</button>
      </header>
      {pack ? <PackOptions pack={pack} onAdd={dismiss} quantityInCart={quantityInCart}/>
        : <PizzaOptions id={id} onAdd={dismiss} quantityInCart={quantityInCart}/>}
    </div>
  </dialog>
}
