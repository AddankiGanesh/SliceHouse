import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { AnimatePresence, motion, useReducedMotion, useScroll, useSpring, useTransform } from 'motion/react'
import { asset, crusts, fullMenu, menuCategories, money, productTiles, sizes, taxRate, toppingPhoto, toppings } from './menu'
import type { Dietary, MenuCategory, Topping } from './menu'
import ToppingLayer from './ToppingLayer'
import AccountForm from './AccountForm'
import OrderHistory from './OrderHistory'
import { OrderApiError, submitOrder } from './orders'
import type { Order, OrderLocation } from './orders'
import CheckoutAddressFields from './CheckoutAddressFields'
import { addressError, addressFields, readCheckoutAddress, validateAddress } from './checkoutAddress'
import type { Address, AddressErrors, AddressField } from './checkoutAddress'
import { authAction, authProviders, currentAccount, googleNotice, googleReturn } from './auth'
import GoogleSignIn from './GoogleSignIn'
import { AuthenticatorSettings } from './TwoFactor'
import { ResetPassword, resetLinkPrefix } from './PasswordRecovery'
import type { Account } from './auth'
import LocationPicker, { AddressChoices, ModeSwitch, SavedAddressForm, StorePicker } from './LocationPicker'
import { addressLine, demoAddress, emptyAddress, saveAddress, stores, useAddressBook } from './fulfillment'
import type { AddressBook, Fulfillment } from './fulfillment'
import KitchenStory from './KitchenStory'
import './App.css'

type Line = { id: string; name: string; price: number; qty: number; description?: string; image: string }
const storageKey = 'slice-house-cart-v1'
const startingBuilderPrice = Math.min(...crusts.map(crust => crust.price)) + Math.min(...sizes.map(size => size.extra))


function savedCart(): Line[] {
  try {
    const items: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]')
    if (!Array.isArray(items)) return []
    return items.filter((item) =>
      item && typeof item.id === 'string' && typeof item.name === 'string' &&
      typeof item.image === 'string' && /^[a-z0-9-]+$/.test(item.image) &&
      Number.isInteger(item.qty) && item.qty > 0 && item.qty <= 99 &&
      Number.isFinite(item.price) && item.price >= 0)
  } catch { return [] }
}

function Icon({ name, size = 24 }: { name: string; size?: number }) {
  const paths: Record<string, ReactNode> = {
    account: <><circle cx="12" cy="8" r="3.5"/><path d="M4.5 21v-1a7.5 7.5 0 0 1 15 0v1"/></>,
    bag: <><path d="M5 8h14l1.5 13H3.5L5 8Z"/><path d="M9 10V6a3 3 0 0 1 6 0v4"/></>,
    pizza: <><path d="M3 7a17 17 0 0 1 18 0l-9 14L3 7Z"/><path d="M5.2 10a12.5 12.5 0 0 1 13.6 0"/><circle cx="12" cy="12.5" r=".9"/><circle cx="10.6" cy="16" r=".6"/></>,
    plus: <path d="M12 5v14M5 12h14"/>,
    minus: <path d="M5 12h14"/>,
    close: <path d="m6 6 12 12M18 6 6 18"/>,
    leaf: <><path d="M20 4c0 12-5 15-11 14-3.7-.6-5-4.6-2.5-7.5C9 7.6 12.5 8 20 4Z"/><path d="M4 20c3.5-4 6-6 11-8"/></>,
    check: <path d="m5 12 4 4L19 6"/>,
    arrow: <path d="M4 12h15m-6-6 6 6-6 6"/>,
    search: <><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/></>,
    receipt: <><path d="M5 3h14v18l-3.5-2-3.5 2-3.5-2L5 21V3Z"/><path d="M9 8h6m-6 4h6"/></>,
    shield: <><path d="M12 22c4.5-2.2 7-5.5 7-10V5l-7-3-7 3v7c0 4.5 2.5 7.8 7 10Z"/><path d="m9 12 2 2 4-4"/></>,
    pin: <><path d="M19 10c0 5-7 10-7 10s-7-5-7-10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2.3"/></>,
  }
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>
}

function Brand() {
  return <a className="brand" href="#top" aria-label="Slice House home"><span className="brand-icon"><Icon name="pizza" size={22}/></span><span>SLICE<span className="brand-end">HOUSE</span></span></a>
}

function Hero() {
  const section = useRef<HTMLElement>(null)
  const reduced = useReducedMotion()
  const { scrollYProgress } = useScroll({ target: section, offset: ['start start', 'end start'] })
  const rawStretch = useTransform(scrollYProgress, [0, .72], [0, 1])
  const stretch = useSpring(rawStretch, { stiffness: 80, damping: 24, mass: 0.8 })
  const figureY = useTransform(stretch, [0, 1], [0, 35])
  const heroPhoto = asset('cheese-pizza')
  return <section className="hero" id="top" ref={section}>
    <div className="wrap hero-grid">
      <motion.div className="hero-copy" initial={reduced ? false : { opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .55 }}>
        <div className="eyebrow"><span/> SLICE HOUSE PIZZA</div>
        <h1>Pizza night.<br/><em>Sorted.</em></h1>
        <p>Order a house pizza, add something on the side, and finish with dessert. For delivery or at a Slice House table.</p>
        <div className="hero-actions">
          <a className="button primary" href="#menu">Order now <Icon name="arrow" size={19}/></a>
          <a className="button secondary" href="#builder">Build your pizza</a>
        </div>
      </motion.div>
      <motion.div className="hero-figure" style={reduced ? {} : { y: figureY }} role="img" aria-label="Pizza toppings separating into layers as you scroll">
        <span className="hero-ring ring-one"/><span className="hero-ring ring-two"/>
        <div className="hero-pie">
          <img src={heroPhoto} alt="" fetchPriority="high"/>
          {(['meat-pepperoni', 'tomato', 'olives', 'basil', 'mushroom'] as const).map((id, index) => {
            const topping = toppings.find((item) => item.id === id)
            return topping && topping.id !== 'mozzarella' && topping.id !== 'cheddar' ?
              <HeroTopping key={id} topping={topping} progress={stretch} reduced={reduced} level={index}/> : null
          })}
        </div>
      </motion.div>
    </div>
  </section>
}

function HeroTopping({ topping, progress, reduced, level }: { topping: import('./menu').SolidTopping; progress: import('motion/react').MotionValue<number>; reduced: boolean | null; level: number }) {
  const y = useTransform(progress, [0, 1], [0, -(level + 1) * 34])
  return <motion.div className="hero-topping" style={reduced ? {} : { y }}>
    <ToppingLayer topping={topping} reduced={true}/>
  </motion.div>
}

function DietMark({ diet }: { diet: Dietary }) {
  return <span className={'diet-mark ' + diet} title={diet === 'veg' ? 'Vegetarian' : 'Non-vegetarian'} aria-label={diet === 'veg' ? 'Vegetarian' : 'Non-vegetarian'} role="img"><i/></span>
}

function Quantity({ qty, name, onChange }: { qty: number; name: string; onChange: (delta: number) => void }) {
  return <div className="quantity">
    <button type="button" aria-label={'Remove one ' + name} onClick={() => onChange(-1)}><Icon name="minus" size={16}/></button>
    <span aria-label={qty + ' in cart'}>{qty}</span>
    <button type="button" disabled={qty >= 99} aria-label={'Add one ' + name} onClick={() => onChange(1)}><Icon name="plus" size={16}/></button>
  </div>
}

function ProductPhoto({ image }: { image: string }) {
  const photo = productTiles.get(image)
  if (!photo) return <img src={asset(image)} alt="" loading="lazy"/>
  const { tile, sheet } = photo
  const columns = sheet === 'specials' ? 2 : sheet === 'combos' ? 3 : 4
  const rows = sheet === 'combos' || sheet === 'specials' ? 2 : sheet === 'food' ? 3 : 4
  return <span aria-hidden="true" className="product-photo"
    style={{ backgroundImage: 'url(' + asset('menu-' + sheet) + ')', backgroundSize: columns * 100 + '% ' + rows * 100 + '%',
      backgroundPosition: (tile % columns) * 100 / (columns - 1) + '% ' + Math.floor(tile / columns) * 100 / (rows - 1) + '%' }}/>
}

function Menu({ items, change, category, selectCategory }: {
  items: Line[]; change: (line: Line, delta: number) => void;
  category: MenuCategory; selectCategory: (category: MenuCategory) => void
}) {
  const displayed = fullMenu.filter(item => category === 'all' || item.category === category)
  const categoryName = menuCategories.find(([key]) => key === category)?.[1]
  return <section className="menu-section section" id="menu">
    <div className="wrap">
      <div className="section-heading menu-heading">
        <div><div className="eyebrow"><span/> SLICE HOUSE MENU</div><h2>What are you craving?</h2><p>Pizza, sides, desserts, drinks, and meals to share.</p></div>
        <a className="menu-builder-link" href="#builder">
          <span><strong>Build your own</strong><small>From {money(startingBuilderPrice)}</small></span><Icon name="arrow" size={20}/>
        </a>
      </div>
      <div className="menu-categories" role="group" aria-label="Menu categories">
        {menuCategories.map(([key, label, image]) => <button key={key} type="button" aria-pressed={category === key}
          onClick={() => selectCategory(key)}><span className="menu-category-photo"><ProductPhoto image={image}/></span>{label}</button>)}
      </div>
      <p className="menu-results" role="status"><strong>{categoryName}</strong><span>{displayed.length} items</span></p>
      <div className="menu-grid">
        {displayed.map(pizza => {
          const qty = items.find((item) => item.id === pizza.id)?.qty ?? 0
          const line = { id: pizza.id, name: pizza.name, price: pizza.price, qty: 1, image: pizza.id }
          return <article className="pizza-card" key={pizza.id}>
            <div className={'pizza-photo ' + pizza.tint}><DietMark diet={pizza.dietary}/><ProductPhoto image={pizza.id}/></div>
            <div className="pizza-card-body">
              <h3>{pizza.name}</h3><p>{pizza.detail}</p>
              <div className="card-bottom"><div className={pizza.category === 'combos' ? 'combo-price' : undefined}>
                {pizza.individualTotal !== undefined && pizza.individualTotal > pizza.price &&
                  <s aria-label={'Items separately ' + money(pizza.individualTotal)}>{money(pizza.individualTotal)}</s>}
                <strong aria-label={pizza.category === 'combos' ? 'Offer price ' + money(pizza.price) : undefined}>{money(pizza.price)}</strong>
                {pizza.individualTotal !== undefined && pizza.individualTotal > pizza.price &&
                  <small className="menu-savings">Offer price · Save {money(pizza.individualTotal - pizza.price)}</small>}</div>
                {qty ? <Quantity qty={qty} name={pizza.name} onChange={(delta) => change(line, delta)}/> :
                  <button className="add-button" onClick={() => change(line, 1)} aria-label={'Add ' + pizza.name + ' to cart'}>Add <Icon name="plus" size={17}/></button>}
              </div>
            </div>
          </article>
        })}
      </div>
    </div>
  </section>
}

function Builder({ add }: { add: (line: Line, delta: number) => void }) {
  const [filter, setFilter] = useState<Dietary>('veg')
  const [selected, setSelected] = useState<Topping[]>([])
  const [crust, setCrust] = useState(0)
  const [size, setSize] = useState(1)
  const reduced = useReducedMotion()
  const shown = toppings.filter((topping) => filter === 'meat' || topping.dietary === 'veg')
  const price = crusts[crust].price + sizes[size].extra + selected.reduce((total, topping) => total + topping.price, 0)
  const mozzarella = selected.some((topping) => topping.id === 'mozzarella')
  const cheddar = selected.some((topping) => topping.id === 'cheddar')
  const extraMozzarella = selected.filter((topping) => topping.id === 'mozzarella').length > 1
  const extraCheddar = selected.filter((topping) => topping.id === 'cheddar').length > 1
  const choose = (topping: Topping, delta: number) => setSelected((current) => {
    if (delta > 0) return current.filter((item) => item.id === topping.id).length < 3 ? [...current, topping] : current
    const last = current.lastIndexOf(topping)
    return last < 0 ? current : current.filter((_, index) => index !== last)
  })
  const addPizza = () => {
    add({
      id: 'custom:' + sizes[size].inches + ':' + crusts[crust].image + ':' + selected.map((topping) => topping.id).sort().join(','),
      name: 'Build Your Own Pizza', price, qty: 1, image: mozzarella ? 'cheese-pizza' : cheddar ? 'cheddar-pizza' : 'sauced-pizza',
      description: sizes[size].name + ' (' + sizes[size].inches + ' inch), ' + crusts[crust].name + ' crust' + (selected.length ? ', ' + selected.map((topping) => topping.name).join(', ') : ''),
    }, 1)
  }
  return <section className="builder-section section" id="builder">
    <div className="wrap">
      <div className="section-heading"><div className="eyebrow"><span/> THE CUSTOMIZER</div><h2>Build your own.</h2><p>Pick your toppings to see how your pizza will look fresh from the oven.</p></div>
      <div className="builder-grid">
        <div className="builder-preview">
          <div className="preview-top"><span>YOUR PIZZA</span><span>{sizes[size].inches}&#8243; BASE</span></div>
          <div className="build-pie" role="img" aria-label={['Pizza with tomato sauce', ...selected.map((topping) => topping.name)].join(', ')}>
            <img className="pizza-base" src={asset(crusts[crust].image)} alt="" loading="lazy"/>
            <AnimatePresence>
              {mozzarella && <motion.img key="melted-cheese" className={'melted-cheese' + (extraMozzarella ? ' extra-cheese' : '')}
                src={asset('melted-cheese')} alt="" initial={reduced ? false : { opacity: 0, scale: .94 }}
                animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={{ duration: reduced ? 0 : .45, ease: 'easeOut' }}/>}
              {cheddar && <motion.img key="melted-cheddar" className={'melted-cheese cheddar' + (extraCheddar ? ' extra-cheese' : '')}
                src={asset('melted-cheddar')} alt="" initial={reduced ? false : { opacity: 0, scale: .94 }}
                animate={{ opacity: mozzarella ? .42 : 1, scale: 1 }} exit={{ opacity: 0 }} transition={{ duration: reduced ? 0 : .45, ease: 'easeOut' }}/>}
              {selected.map((topping, index) => topping.id === 'mozzarella' || topping.id === 'cheddar' ? null :
                <ToppingLayer key={topping.id + '-' + selected.slice(0, index).filter((item) => item.id === topping.id).length} topping={topping} reduced={reduced} portion={selected.slice(0, index).filter((item) => item.id === topping.id).length}/>)}
            </AnimatePresence>
          </div>
          <div className="preview-bottom"><span aria-live="polite">{selected.length} {selected.length === 1 ? 'topping' : 'toppings'} added</span><button onClick={() => setSelected([])} disabled={!selected.length}>Reset pizza</button></div>
        </div>
        <div className="builder-options">
          <div className="builder-header"><h3>Pick your toppings</h3><div className="filter" aria-label="Filter toppings">
            <button aria-pressed={filter === 'veg'} onClick={() => setFilter('veg')}>Veg</button>
            <button aria-pressed={filter === 'meat'} onClick={() => setFilter('meat')}>Non-veg</button>
          </div></div>
          <fieldset className="size-select"><legend>Choose your size</legend><div className="size-grid">
            {sizes.map((option, index) => <button type="button" key={option.name} aria-pressed={size === index} onClick={() => setSize(index)}><strong>{option.name}</strong><small>{option.inches} in</small></button>)}
          </div></fieldset>
          <fieldset className="crust-select"><legend>Choose your crust</legend><div className="crust-grid">
            {crusts.map((option, index) => <button type="button" key={option.name} aria-pressed={crust === index} onClick={() => setCrust(index)}><img src={asset(option.image)} alt=""/><strong>{option.name}</strong><small>{money(option.price)}</small></button>)}
          </div></fieldset>
          <div className="included-sauce"><span><Icon name="check" size={17}/> Tomato sauce</span><strong>Included</strong></div>
          <div className="topping-grid">
            {shown.map((topping) => {
              const qty = selected.filter((item) => item.id === topping.id).length
              return <div className="topping" key={topping.id}>
                <img src={topping.id === 'mozzarella' ? asset('melted-cheese') : topping.id === 'cheddar' ? asset('melted-cheddar') : toppingPhoto(topping.id, false)} alt="" loading="lazy"/>
                <span className="topping-text"><strong>{topping.name}</strong><small>+{money(topping.price)} per portion</small></span>
                <div className="topping-quantity">
                  {qty > 0 && <button aria-label={'Remove ' + topping.name} onClick={() => choose(topping, -1)}><Icon name="minus" size={17}/></button>}
                  {qty > 0 && <span aria-label={qty + ' portions'}>{qty}</span>}
                  <button aria-label={'Add ' + topping.name} disabled={qty >= 3} onClick={() => choose(topping, 1)}>+</button>
                </div>
              </div>
            })}
          </div>
          <div className="builder-total"><div><small>Pizza total</small><strong aria-live="polite">{money(price)}</strong></div><button className="button primary" onClick={addPizza}><Icon name="bag" size={19}/> Add custom pizza</button></div>
        </div>
      </div>
    </div>
  </section>
}

function Cart({ items, onClose, change, clear, googleEnabled, googleResult, onViewOrders, book, mode, onMode,
  storeId, onStore }: {
  items: Line[]; onClose: () => void; change: (line: Line, delta: number) => void; clear: () => void
  googleEnabled: boolean; googleResult?: string; onViewOrders: () => void;
  book: AddressBook; mode: Fulfillment; onMode: (mode: Fulfillment) => void; storeId: string; onStore: (id: string) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [step, setStep] = useState<'cart' | 'authenticate' | 'checkout' | 'success'>(googleResult && googleResult !== 'success' && items.length ? 'authenticate' : 'cart')
  const [resumeGoogleCheckout] = useState(googleResult === 'success' && items.length > 0)
  const [checkoutBusy, setCheckoutBusy] = useState(resumeGoogleCheckout)
  const [checkoutError, setCheckoutError] = useState('')
  const [address, setAddress] = useState<Address>(emptyAddress)
  const [addressErrors, setAddressErrors] = useState<AddressErrors>({})
  const [addressChoice, setAddressChoice] = useState<string | null>(null)
  const [storeAddress, setStoreAddress] = useState(false)
  const [simulatePayment, setSimulatePayment] = useState(false)
  const [order, setOrder] = useState<Order>()
  const attempt = useRef<{ body: string; key: string } | undefined>(undefined)
  const submitting = useRef(false)
  const subtotal = items.reduce((sum, item) => sum + item.price * item.qty, 0)
  const tax = Math.round(subtotal * taxRate * 100) / 100
  const total = subtotal + tax
  const choice = addressChoice ?? book.selected?.id ?? 'manual'
  const savedAddress = book.entries?.find(entry => entry.id === choice)
  const payment = simulatePayment ? 'DEMO' : mode === 'DINE_IN' ? 'AT_STORE' : 'DELIVERY'
  const loadAddresses = book.load

  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    const original = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { element?.close(); document.body.style.overflow = original }
  }, [])

  useEffect(() => {
    if (!resumeGoogleCheckout) return
    let active = true
      void currentAccount().then(account => {
        if (active) {
          void loadAddresses(account)
          setStep(account ? 'checkout' : 'authenticate')
        }
      }).catch((failure: Error) => {
        if (active) setCheckoutError(failure.message)
      }).finally(() => {
        if (active) setCheckoutBusy(false)
      })
    return () => { active = false }
  }, [resumeGoogleCheckout, loadAddresses])

  function showAddressErrors(errors: AddressErrors) {
    setAddressErrors(errors)
    const first = addressFields.find(field => errors[field])
    if (first) {
      requestAnimationFrame(() => dialog.current?.querySelector<HTMLInputElement>('#delivery-' + first)?.focus())
    }
  }

  function updateAddress(field: AddressField, value: string) {
    setAddressChoice('manual')
    setAddress(current => ({ ...current, [field]: value }))
    setAddressErrors(current => current[field] ? { ...current, [field]: addressError(field, value) } : current)
  }

  function submitCheckout(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting.current) return
    if (mode === 'DINE_IN') {
      if (storeId) void proceed({ fulfillment: 'DINE_IN', storeId })
      else setCheckoutError('Choose the restaurant where you’ll dine in.')
      return
    }
    if (savedAddress) {
      void proceed({ fulfillment: 'DELIVERY', savedAddressId: savedAddress.id })
      return
    }
    const input = readCheckoutAddress(event.currentTarget)
    const errors = validateAddress(input)
    setAddress(input)
    showAddressErrors(errors)
    if (addressFields.some(field => errors[field])) {
      setCheckoutError('Check the highlighted delivery details.')
      return
    }
    const label = storeAddress && choice !== 'demo' ? String(new FormData(event.currentTarget).get('address-label') ?? '').trim() : ''
    if (storeAddress && choice !== 'demo' && !label) {
      setCheckoutError('Enter a label for this address.')
      return
    }
    void proceed({ address: input }, label)
  }

  async function proceed(location?: OrderLocation, label?: string) {
    if (!items.length || submitting.current) return
    submitting.current = true
    setCheckoutBusy(true)
    setCheckoutError('')
    try {
      const account = await currentAccount()
      if (!account) {
        void book.load(null)
        setStep('authenticate')
      } else if (location) {
        if (label && 'address' in location && location.address) {
          const saved = await saveAddress(label, location.address)
          book.add(saved)
          setAddressChoice(null)
          location = { fulfillment: 'DELIVERY', savedAddressId: saved.id }
        }
        const receipt = await submitOrder({
          items: items.map(({ id, qty }) => ({ id, quantity: qty })),
          ...location,
          payment,
        }, attempt.current, value => { attempt.current = value })
        setOrder(receipt)
        clear()
        setStep('success')
      } else {
        void book.load(account)
        setStep('checkout')
      }
    } catch (failure) {
      if (failure instanceof OrderApiError && failure.status === 401) {
        setStep('authenticate')
      } else if (failure instanceof Error) {
        if (failure instanceof OrderApiError && Object.keys(failure.fields).length) {
          showAddressErrors(failure.fields)
        }
        setCheckoutError(failure.message)
      }
    } finally {
      submitting.current = false
      setCheckoutBusy(false)
    }
  }

  return <dialog className="cart-dialog" ref={dialog} aria-labelledby="cart-title" onCancel={(event) => { event.preventDefault(); if (!submitting.current) onClose() }} onClick={(event) => { if (event.target === event.currentTarget && !submitting.current) onClose() }}>
    <div className="drawer">
      <div className="drawer-head"><h2 id="cart-title">{step === 'cart' ? 'Your cart' : step === 'checkout' ? 'Checkout' : step === 'authenticate' ? 'Account' : 'Order confirmed'}</h2><button className="icon-button" onClick={onClose} disabled={checkoutBusy} aria-label="Close cart"><Icon name="close"/></button></div>
      {step === 'cart' && (items.length ? <>
        <ul className="cart-list">{items.map((item) => <li key={item.id} className="cart-line">
          <ProductPhoto image={item.image === 'dough' ? 'sauced-pizza' : item.image}/>
          <div><strong>{item.name}</strong>{item.id.startsWith('custom:') && <small>Tomato sauce included</small>}
            {item.description && item.description !== 'Plain 10-inch crust' && <small>{item.description}</small>}
            <Quantity qty={item.qty} name={item.name} onChange={(delta) => change(item, delta)}/></div>
          <strong>{money(item.price * item.qty)}</strong>
        </li>)}</ul>
        <div className="drawer-footer"><Totals subtotal={subtotal} tax={tax} total={total}/>{checkoutError && <p className="account-error" role="alert">{checkoutError}</p>}<button className="button primary wide" disabled={checkoutBusy} onClick={() => void proceed()}>{checkoutBusy ? 'Please wait…' : 'Continue to checkout'}</button></div>
      </> : <div className="empty-cart"><Icon name="bag" size={42}/><p>Your cart is empty.</p><a href="#menu" className="button primary" onClick={onClose}>Browse the menu</a></div>)}
      {step === 'authenticate' && <>
        {googleNotice(googleResult) && <p className="account-notice account-error" role="alert">{googleNotice(googleResult)}</p>}
        <AccountForm googleEnabled={googleEnabled} destination="checkout" initialMfa={googleResult === 'mfa-required'}
          onBack={() => setStep('cart')} onAccount={account => { void book.load(account); setStep('checkout') }}/>
      </>}
      {step === 'checkout' && <form className="checkout" noValidate onSubmit={submitCheckout}>
        <button type="button" className="text-button" disabled={checkoutBusy} onClick={() => setStep('cart')}>Back to cart</button>
        <p className="demo-note">Demo checkout. Orders are saved and online payments are simulated.</p>
        <ModeSwitch mode={mode} disabled={checkoutBusy} onChange={next => { onMode(next); setCheckoutError('') }}/>
        {mode === 'DINE_IN' ? <StorePicker selected={storeId} onChange={onStore} disabled={checkoutBusy}/> : <>
          <label className="address-choice">Delivery address
          <select value={choice} disabled={checkoutBusy} onChange={(event) => {
            const choice = event.target.value
            setAddressChoice(choice)
            setAddress(choice === 'demo' ? demoAddress : emptyAddress)
            setAddressErrors({})
            setCheckoutError('')
            if (choice !== 'manual' && choice !== 'demo') book.select(choice)
          }}>
            {book.entries?.map(entry => <option key={entry.id} value={entry.id}>{entry.label} · {entry.address.city}</option>)}
            <option value="manual">Add a new address</option>
            <option value="demo">Use sample address</option>
          </select>
        </label>
          {book.error && <p className="account-error" role="alert">{book.error} You can still enter an address.</p>}
          {savedAddress ? <p className="checkout-address-summary"><strong>{savedAddress.address.name}</strong><br/>
            {addressLine(savedAddress.address)}<br/>{savedAddress.address.phone}</p> : <>
            <CheckoutAddressFields address={address} errors={addressErrors} disabled={checkoutBusy} onChange={updateAddress}
              onBlur={(field, value) => setAddressErrors(current => ({ ...current, [field]: addressError(field, value) }))}/>
            {choice !== 'demo' && <div className="checkout-save-address">
              <label><input type="checkbox" checked={storeAddress} disabled={checkoutBusy}
                onChange={event => setStoreAddress(event.target.checked)}/> Save this address to my account</label>
              {storeAddress && <label>Address label<input name="address-label" maxLength={40} defaultValue="Home" disabled={checkoutBusy}/></label>}
            </div>}
          </>}
        </>}
        <label className="payment-label">Payment method<select value={simulatePayment ? 'demo' : 'offline'} disabled={checkoutBusy}
          onChange={event => setSimulatePayment(event.target.value === 'demo')}>
          <option value="offline">{mode === 'DINE_IN' ? 'Pay at the restaurant' : 'Pay on delivery'}</option>
          <option value="demo">Simulated online payment</option>
        </select></label>
        <Totals subtotal={subtotal} tax={tax} total={total}/>
        {checkoutError && <p className="account-error" role="alert">{checkoutError}</p>}
        <button className="button primary wide" type="submit" disabled={checkoutBusy}>{checkoutBusy ? 'Please wait…' : payment === 'DEMO' ? 'Simulate payment & place order' : 'Place order'}</button>
      </form>}
      {step === 'success' && order && <div className="empty-cart order-success">
        <div className="success-icon"><Icon name="check" size={36}/></div><p role="status">Thanks for ordering!</p>
        <small className="order-reference">Order {order.orderNumber}</small>
        {order.destination && <small>{order.destination.mode === 'DINE_IN' ? 'Dine-in · ' + order.destination.name : 'Delivery'}<br/>{addressLine(order.destination)}</small>}
        <Totals subtotal={order.subtotalPaise / 100} tax={order.taxPaise / 100} total={order.totalPaise / 100}/>
        <button type="button" className="button primary" onClick={onViewOrders}>View my orders</button>
        <a className="button secondary" href="#menu" onClick={onClose}>Back to menu</a>
      </div>}
    </div>
  </dialog>
}

function Totals({ subtotal, tax, total }: { subtotal: number; tax: number; total: number }) {
  return <dl className="totals"><div><dt>Subtotal</dt><dd>{money(subtotal)}</dd></div><div><dt>Tax ({taxRate * 100}%)</dt><dd>{money(tax)}</dd></div><div className="grand-total"><dt>Total</dt><dd>{money(total)}</dd></div></dl>
}

function Profile({ onClose, googleEnabled, mfaAvailable, googleResult, resetToken, onResetDone, book, startOnAddresses }: {
  onClose: () => void; googleEnabled: boolean; googleResult?: string
  resetToken: string | null; onResetDone: () => void; mfaAvailable: boolean; book: AddressBook; startOnAddresses: boolean
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [account, setAccount] = useState<Account | null>(null)
  const [loading, setLoading] = useState(true)
  const [signingOut, setSigningOut] = useState(false)
  const [section, setSection] = useState<'orders' | 'settings' | 'addresses'>(googleResult === 'linked'
    ? 'settings' : startOnAddresses ? 'addresses' : 'orders')
  const [justSignedIn, setJustSignedIn] = useState(googleResult === 'success')
  const [addingAddress, setAddingAddress] = useState(false)
  const [error, setError] = useState('')
  const loadAddresses = book.load
  const addressPrompt = justSignedIn && account !== null && book.owner === account.id && book.entries?.length === 0
  const visibleSection = addressPrompt ? 'addresses' : section

  function dismissAddressPrompt() {
    if (!account || !addressPrompt) return
    try { localStorage.setItem('slice-house-address-intro-' + account.id, 'shown') } catch { /* Storage is optional. */ }
    setJustSignedIn(false)
  }

  function chooseSection(next: typeof section) {
    if (next !== 'addresses') dismissAddressPrompt()
    setSection(next)
  }

  async function signOut() {
    setSigningOut(true)
    setError('')
    try {
      await authAction('logout')
      setAccount(null)
      setSection('orders')
      setAddingAddress(false)
      setJustSignedIn(false)
      void book.load(null)
    } catch (failure) {
      if (failure instanceof Error) setError(failure.message)
    } finally {
      setSigningOut(false)
    }
  }

  useEffect(() => {
    const element = dialog.current
    let active = true
    element?.showModal()
    const original = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    if (resetToken === null) void currentAccount().then(user => {
      if (active) {
        setAccount(user)
        void loadAddresses(user)
        if (user && googleResult === 'success') setJustSignedIn(shouldOfferAddress(user))
      }
    }).catch((failure: Error) => {
      if (active) setError(failure.message)
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => {
      active = false
      element?.close()
      document.body.style.overflow = original
    }
  }, [resetToken, loadAddresses, googleResult])

  function shouldOfferAddress(user: Account) {
    try { return !localStorage.getItem('slice-house-address-intro-' + user.id) }
    catch { return true }
  }

  return <dialog className={account && resetToken === null ? 'cart-dialog customer-dialog' : 'cart-dialog'} ref={dialog} aria-labelledby="profile-title"
    onCancel={event => { event.preventDefault(); onClose() }}
    onClick={event => { if (event.target === event.currentTarget) onClose() }}>
    <div className="drawer">
      <div className="drawer-head"><h2 id="profile-title">{resetToken === null ? 'Your account' : 'Reset password'}</h2><button className="icon-button"
        onClick={onClose} aria-label="Close account"><Icon name="close"/></button></div>
      {resetToken !== null ? <ResetPassword token={resetToken} onDone={onResetDone}/> : <>
      {loading && <p className="account-body" role="status">Checking your account…</p>}
      {googleNotice(googleResult) && <p className="account-notice" role={googleResult === 'linked' ? 'status' : 'alert'}>{googleNotice(googleResult)}</p>}
      {!loading && !account && !error && <>
        <p className="profile-sign-in-intro">Sign in to view receipts and manage your account.</p>
        <AccountForm googleEnabled={googleEnabled} initialMfa={googleResult === 'mfa-required'}
          onAccount={user => { setAccount(user); setJustSignedIn(shouldOfferAddress(user)); void loadAddresses(user) }}/>
      </>}
      {error && <p className="account-body account-error" role="alert">{error}</p>}
      {account && <div className="customer-dashboard">
        <aside className="customer-sidebar">
          <div className="customer-identity">
            <span className="customer-avatar"><Icon name="account" size={22}/></span>
            <div><strong>{account.name}</strong><small>{account.email}</small></div>
          </div>
          <div className="customer-nav" role="group" aria-label="Account sections">
            <button type="button" aria-pressed={visibleSection === 'orders'} onClick={() => chooseSection('orders')}>
              <Icon name="receipt" size={19}/> My orders
            </button>
            <button type="button" aria-pressed={visibleSection === 'addresses'} onClick={() => chooseSection('addresses')}>
              <Icon name="pin" size={19}/> Addresses
            </button>
            <button type="button" aria-pressed={visibleSection === 'settings'} onClick={() => chooseSection('settings')}>
              <Icon name="shield" size={19}/> Security
            </button>
          </div>
          <button type="button" className="text-button customer-sign-out" onClick={() => void signOut()} disabled={signingOut}>
            {signingOut ? 'Signing out…' : 'Sign out'}
          </button>
        </aside>
        <div className="customer-content">
          <div hidden={visibleSection !== 'orders'}><OrderHistory onBrowse={onClose}/></div>
          <section hidden={visibleSection !== 'addresses'} className="customer-addresses" aria-labelledby="saved-address-title">
            <h3 id="saved-address-title">{addressPrompt ? 'Save your first delivery address' : 'Delivery addresses'}</h3>
            {addingAddress || addressPrompt ? <SavedAddressForm name={account.name}
              cancelLabel={addressPrompt ? 'Skip for now' : 'Cancel'}
              onSave={entry => { dismissAddressPrompt(); book.add(entry); setSection('addresses'); setAddingAddress(false) }}
              onCancel={() => { dismissAddressPrompt(); setAddingAddress(false) }}/> : <>
              <AddressChoices book={book} onPick={book.select}/>
              <button type="button" className="button primary" onClick={() => setAddingAddress(true)}>Add a new address</button>
            </>}
          </section>
          <section hidden={visibleSection !== 'settings'} className="customer-settings" aria-labelledby="customer-security-title">
            <h3 id="customer-security-title">Account security</h3>
            {googleEnabled && <div className="customer-setting">
              <h4>Google sign-in</h4>
              {account.googleLinked ? <p><Icon name="check" size={17}/> Linked to your account</p> : <GoogleSignIn destination="profile" link/>}
            </div>}
            {(mfaAvailable || account.mfaEnabled)
              ? <div className="customer-setting"><AuthenticatorSettings account={account} onAccount={setAccount}/></div>
              : <div className="customer-setting"><h4>Two-step verification</h4><p>Authenticator setup is currently unavailable.</p></div>}
          </section>
        </div>
      </div>}
      </>}
    </div>
  </dialog>
}

export default function App() {
  const [items, setItems] = useState<Line[]>(savedCart)
  const [menuCategory, setMenuCategory] = useState<MenuCategory>('all')
  const [mode, setMode] = useState<Fulfillment>(() => {
    try { return localStorage.getItem('slice-house-fulfillment') === 'DINE_IN' ? 'DINE_IN' : 'DELIVERY' }
    catch { return 'DELIVERY' }
  })
  const [storeId, setStoreId] = useState(() => {
    try {
      const saved = localStorage.getItem('slice-house-store')
      return stores.find(store => store.id === saved)?.id ?? ''
    } catch { return '' }
  })
  const [locationOpen, setLocationOpen] = useState(false)
  const [profileAddresses, setProfileAddresses] = useState(false)
  const book = useAddressBook()
  const loadAddresses = book.load
  const branch = stores.find(store => store.id === storeId)
  const location = mode === 'DINE_IN' ? branch?.name ?? 'Choose a restaurant'
    : book.selected ? book.selected.label + ' · ' + book.selected.address.city : 'Choose delivery address'
  const [resetToken, setResetToken] = useState(() => window.location.hash.startsWith(resetLinkPrefix)
    ? window.location.hash.slice(resetLinkPrefix.length) : null)
  const [googleCallback, setGoogleCallback] = useState(googleReturn)
  const [cartOpen, setCartOpen] = useState(resetToken === null && googleCallback?.destination === 'checkout')
  const [profileOpen, setProfileOpen] = useState(resetToken !== null || googleCallback?.destination === 'profile')
  const [providers, setProviders] = useState({ google: false, mfa: false })
  const count = items.reduce((sum, item) => sum + item.qty, 0)
  const countLabel = count + (count === 1 ? ' item' : ' items')
  const reduced = useReducedMotion()

  useEffect(() => {
    try { localStorage.setItem(storageKey, JSON.stringify(items)) } catch { /* Storage is optional. */ }
  }, [items])

  useEffect(() => {
    try {
      localStorage.setItem('slice-house-fulfillment', mode)
      localStorage.setItem('slice-house-store', storeId)
    } catch { /* Ordering works without storage. */ }
  }, [mode, storeId])

  useEffect(() => {
    let active = true
    void currentAccount().then(account => { if (active) void loadAddresses(account) }).catch(() => {})
    return () => { active = false }
  }, [loadAddresses])

  useEffect(() => {
    let active = true
    void authProviders().then(available => { if (active) setProviders(available) }).catch(() => {})
    const url = new URL(window.location.href)
    if (url.searchParams.has('google')) {
      url.searchParams.delete('google')
      url.searchParams.delete('return')
    }
    if (url.hash.startsWith(resetLinkPrefix)) url.hash = ''
    if (url.href !== window.location.href) window.history.replaceState(window.history.state, '', url)

    function openResetLink() {
      if (!window.location.hash.startsWith(resetLinkPrefix)) return
      setResetToken(window.location.hash.slice(resetLinkPrefix.length))
      setGoogleCallback(null)
      setCartOpen(false)
      setLocationOpen(false)
      setProfileOpen(true)
      const cleanUrl = new URL(window.location.href)
      cleanUrl.hash = ''
      window.history.replaceState(window.history.state, '', cleanUrl)
    }

    window.addEventListener('hashchange', openResetLink)
    return () => {
      active = false
      window.removeEventListener('hashchange', openResetLink)
    }
  }, [])

  function change(line: Line, delta: number) {
    setItems((current) => {
      const existing = current.find((item) => item.id === line.id)
      if (!existing) return delta > 0 ? [...current, { ...line, qty: 1 }] : current
      const qty = Math.min(existing.qty + delta, 99)
      return qty > 0 ? current.map((item) => item.id === line.id ? { ...item, qty } : item) :
        current.filter((item) => item.id !== line.id)
    })
  }

  function selectCategory(category: MenuCategory) {
    setMenuCategory(category)
  }

  function openProfile(addresses = false) {
    setProfileAddresses(addresses)
    setProfileOpen(true)
  }

  return <>
    <a href="#main" className="skip-link">Skip to content</a>
    <header className="header"><div className="wrap header-inner">
      <Brand/><nav aria-label="Main navigation"><a href="#menu" onClick={() => selectCategory('all')}>Menu</a>
        <a href="#menu" onClick={() => selectCategory('combos')}>Offers</a><a href="#builder">Build your own</a></nav>
      <div className="header-actions">
      <button className="account-trigger" type="button" aria-label="Open account" onClick={() => openProfile()}>
        <Icon name="account" size={21}/><span>My account</span>
      </button>
      <button className="cart-trigger" aria-label={'Open cart, ' + countLabel} onClick={() => setCartOpen(true)}><Icon name="bag" size={21}/><span>Cart</span><motion.span key={count} className="cart-count" initial={reduced ? false : { scale: .68 }} animate={{ scale: 1 }} aria-live="polite">{count}</motion.span></button>
      </div>
    </div>
      <div className="fulfillment-bar"><div className="wrap fulfillment-inner">
        <ModeSwitch mode={mode} onChange={next => {
          setMode(next)
          if (next === 'DINE_IN' ? !branch : !book.selected) setLocationOpen(true)
        }}/>
        <button type="button" className="location-trigger" onClick={() => setLocationOpen(true)}>
          <Icon name="pin" size={19}/><span>{location}</span>
          <small>{mode === 'DINE_IN' ? (branch ? addressLine(branch) : 'Choose location')
            : book.selected ? addressLine(book.selected.address) : 'Choose location'}</small>
        </button>
      </div></div>
    </header>
    <main id="main"><Hero/><KitchenStory onCategory={selectCategory}/><Menu items={items} change={change}
      category={menuCategory} selectCategory={selectCategory}/>
      <Builder add={change}/></main>
    <footer className="footer"><div className="wrap footer-inner"><Brand/><a href="#menu" onClick={() => selectCategory('all')}>Menu</a><a href="#builder">Build your own</a><a href="#top">Back to top</a></div></footer>
    {locationOpen && <LocationPicker book={book} mode={mode} onMode={setMode} storeId={storeId} onStore={setStoreId}
      onClose={() => setLocationOpen(false)} onSignIn={() => { setLocationOpen(false); openProfile(true) }}/>}
    {profileOpen && <Profile key={resetToken === null ? 'account' : 'reset'} googleEnabled={providers.google}
      mfaAvailable={providers.mfa} googleResult={googleCallback?.result} resetToken={resetToken} book={book}
      startOnAddresses={profileAddresses} onResetDone={() => setResetToken(null)}
      onClose={() => { setResetToken(null); setGoogleCallback(null); setProfileOpen(false) }}/>}
    {cartOpen && <Cart items={items} googleEnabled={providers.google} googleResult={googleCallback?.result}
      book={book} mode={mode} onMode={setMode} storeId={storeId} onStore={setStoreId}
      onClose={() => { setGoogleCallback(null); setCartOpen(false) }} change={change} clear={() => setItems([])}
      onViewOrders={() => { setGoogleCallback(null); setCartOpen(false); openProfile() }}/>}
  </>
}
