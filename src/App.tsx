import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { asset, crusts, fullMenu, menuCategories, money, partyPacks, productTiles, sizes, taxRate, toppingPhoto, toppings } from './menu'
import type { Dietary, MenuCategory, Topping } from './menu'
import { packOptions, pizzaType, productImage } from './productOptions'
import ProductCustomizer from './ProductCustomizer'
import ToppingLayer from './ToppingLayer'
import AccountForm from './AccountForm'
import OrderHistory from './OrderHistory'
import { OrderApiError, submitOrder, quoteOrder, reorder, checkPayment, resumePayment } from './orders'
import type { Bill, Quote, Order, OrderLocation } from './orders'
import CheckoutAddressFields from './CheckoutAddressFields'
import { addressError, addressFields, readCheckoutAddress, validateAddress } from './checkoutAddress'
import type { Address, AddressErrors, AddressField } from './checkoutAddress'
import { authAction, authProviders, currentAccount, googleNotice, googleReturn, normalizeAccountPhone, updateProfile, verifyProfileEmail } from './auth'
import { ForgotPassword } from './PasswordRecovery'
import GoogleSignIn from './GoogleSignIn'
import { AuthenticatorSettings } from './TwoFactor'
import { ResetPassword, resetLinkPrefix } from './PasswordRecovery'
import type { Account } from './auth'
import LocationPicker, { AddressChoices, ModeSwitch, SavedAddressForm, StorePicker } from './LocationPicker'
import { addressLine, demoAddress, emptyAddress, saveAddress, stores, useAddressBook } from './fulfillment'
import type { AddressBook, Fulfillment } from './fulfillment'
import KitchenStory from './KitchenStory'
import { recordBrowserEvent, supportReference } from './browserEvents'
import { useServiceAvailability } from './serviceAvailability'
import type { ServiceAvailability } from './serviceAvailability'
import { ServiceNotice } from './ServiceNotice'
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
  return <a className="brand" href="#/" aria-label="Slice House home"><span className="brand-icon"><Icon name="pizza" size={22}/></span><span>SLICE<span className="brand-end">HOUSE</span></span></a>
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

function ProductPhoto({ image, eager = false }: { image: string; eager?: boolean }) {
  const photo = productTiles.get(image)
  if (!photo) return <img src={asset(image)} alt="" loading={eager ? 'eager' : 'lazy'} decoding="async"/>
  const { tile, sheet } = photo
  const columns = sheet === 'specials' ? 2 : sheet === 'combos' || sheet === 'addons' ? 3 : 4
  const rows = sheet === 'combos' || sheet === 'specials' || sheet === 'addons' ? 2 : sheet === 'food' ? 3 : 4
  return <span aria-hidden="true" className="product-photo"
    style={{ backgroundImage: 'url(' + asset('menu-' + sheet) + ')', backgroundSize: columns * 100 + '% ' + rows * 100 + '%',
      backgroundPosition: (tile % columns) * 100 / (columns - 1) + '% ' + Math.floor(tile / columns) * 100 / (rows - 1) + '%' }}/>
}

const deals = [
  ['THURSDAY', 'Thursday special', 'Up to 40% off', 'Take 30% off above ₹799 or 40% off above ₹1,099. Thursdays only, India time.', 'garden'],
  ['FIRST3', 'Welcome to the house', '10% off', 'Enjoy 10% off each of your first three orders. No minimum spend.', 'margherita'],
  ['SAVE5', 'Regulars’ favourite', '5% off', 'From your fourth order, spend above ₹599 to save 5%.', 'pesto'],
  ['BIG10', 'Bring the whole crew', '10% off', 'From your fourth order, spend above ₹2,000 to save 10%.', 'four-cheese'],
  ['BIRTHDAY', 'Birthday treat', '1–12% off', 'Your birth month sets your discount. Born in October? Take 10% off on your birthday.', 'cheese-pull-hero'],
] as const

function Deals({ configure }: { configure: (id: string) => void }) {
  const reduced = useReducedMotion()
  const [index, setIndex] = useState(0)
  const [paused, setPaused] = useState(Boolean(reduced))
  const [interacting, setInteracting] = useState(false)
  const [copied, setCopied] = useState('')
  const [code, title, headline, terms, photo] = deals[index]
  function move(delta: number) {
    setCopied('')
    setIndex(current => (current + delta + deals.length) % deals.length)
  }
  useEffect(() => {
    if (paused || interacting) return
    const timer = window.setTimeout(() => move(1), 3500)
    return () => window.clearTimeout(timer)
  }, [index, paused, interacting])
  useEffect(() => {
    function followLink() {
      const target = window.location.hash.split('/')[2]
      if (target === 'birthday' || target === 'party') {
        document.getElementById(target)?.scrollIntoView({ behavior: 'instant' })
      }
    }
    followLink()
    window.addEventListener('hashchange', followLink)
    return () => window.removeEventListener('hashchange', followLink)
  }, [])

  async function copy() {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(code)
    } catch {
      setCopied('manual')
    }
  }
  return <div className="wrap deals">
    <section aria-label="Coupons" aria-roledescription="carousel">
      <div className="deal-heading"><h1>House deals</h1>
        <div><button onClick={() => setPaused(value => !value)} aria-label={paused ? 'Play deals' : 'Pause deals'}>{paused ? '▶' : 'Ⅱ'}</button>
          <button onClick={() => move(-1)} aria-label="Previous deal">←</button>
          <span>{index + 1} / {deals.length}</span>
          <button onClick={() => move(1)} aria-label="Next deal">→</button></div>
      </div>
      <div className="deal-window" aria-live={paused ? 'polite' : 'off'}
        onPointerDown={() => setInteracting(true)} onPointerUp={() => setInteracting(false)}
        onPointerCancel={() => setInteracting(false)} onPointerLeave={() => setInteracting(false)}
        onFocus={event => { if (event.target.matches(':focus-visible')) setPaused(true) }}>
        <motion.article key={code} className="deal-slide" data-tone={index % 3}
          initial={reduced ? false : { x: 42, opacity: .35 }} animate={{ x: 0, opacity: 1 }}
          transition={{ duration: .32, ease: 'easeOut' }} drag="x" dragConstraints={{ left: 0, right: 0 }}
          dragElastic={.18} onDragEnd={(_, info) => { if (Math.abs(info.offset.x) > 55) move(info.offset.x < 0 ? 1 : -1) }}>
          <div><strong>{title}</strong><h2>{headline}</h2><p>{terms}</p>
            <button className="deal-copy" onClick={copy}><b>{code}</b>{copied === code ? 'Copied ✓' : 'Copy code'}</button>
            {copied === 'manual' && <p>Enter {code} at checkout.</p>}
          </div>
          <img src={asset(photo)} draggable={false} alt=""/>
        </motion.article>
      </div>
      <p>Enter one code at checkout. Discounts apply before tax. Delivery costs ₹79 and is free on food subtotals above ₹399 before discounts. Dine-in has no delivery fee.</p>
    </section>
    <section id="party">
      <div className="eyebrow"><span/> PARTY PACKS</div>
      <h2>How many are coming?</h2>
      <div className="packs">{Object.keys(partyPacks).map(id => {
        const pack = packOptions(id)!
        const savings = pack.individualTotal - pack.basePrice
        const includes = [pack.pizza.name, ...pack.sides.map(item => item.name)].map(name => `${pack.quantity} × ${name}`).join(' · ')
        return <article key={id}>
          <ProductPhoto image={pack.image}/>
          <div><h3>{pack.name}</h3><p>{includes}</p>
            <strong>From {money(pack.basePrice)} {savings > 0 && <s>{money(pack.individualTotal)}</s>}</strong>
            {savings > 0 && <small>Save {money(savings)} on the included choices</small>}
            <button className="button primary" onClick={() => configure(id)} aria-label={'Customize ' + pack.name}>Customize pack</button>
          </div>
        </article>
      })}</div>
    </section>
    <section id="birthday"><div className="eyebrow"><span/> BIRTHDAY TERMS</div>
      <h2>Your month, your discount</h2>
      <p>In My Account, choose Edit profile to set your date of birth once. The date cannot be edited. Redeem once a year on that exact day in India. January gives 1% off, October gives 10% and December gives 12%. A 29 February birthday qualifies in leap years only. No minimum spend. Cannot be combined with another coupon.</p>
      <a href="#/menu" className="button secondary">Explore the menu →</a>
    </section>
  </div>
}

const menuCategoryNames = new Map<MenuCategory, string>(menuCategories.map(([key, label]) => [key, label]))

function menuSearchText(value: string) {
  return value.normalize('NFD').toLowerCase().replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

function Menu({ items, change, category, selectCategory, configure }: {
  items: Line[]; change: (line: Line, delta: number) => void;
  category: MenuCategory; selectCategory: (category: MenuCategory) => void; configure: (id: string) => void
}) {
  const [query, setQuery] = useState('')
  const searchInput = useRef<HTMLInputElement>(null)
  const search = menuSearchText(query)
  const terms = search ? search.split(' ') : []
  const exactCategory = search && menuCategories.find(([key, label]) => key !== 'all' && menuSearchText(label) === search)?.[0]
  const displayed = fullMenu.filter(item => {
    if (category !== 'all' && item.category !== category) return false
    if (exactCategory) return item.category === exactCategory
    if (!terms.length) return true
    const text = menuSearchText(`${item.name} ${item.detail} ${menuCategoryNames.get(item.category) ?? ''}`)
    return terms.every(term => text.includes(term))
  })
  return <section className="menu-section section" id="menu">
    <div className="wrap">
      <div className="section-heading menu-heading">
        <div><div className="eyebrow"><span/> SLICE HOUSE MENU</div><h2>What are you craving?</h2><p>Pizza, sides, desserts, drinks, and meals to share.</p></div>
        <a className="menu-builder-link" href="#/builder">
          <span><strong>Build your own</strong><small>From {money(startingBuilderPrice)}</small></span><Icon name="arrow" size={20}/>
        </a>
      </div>
      <div className="menu-search" role="search" aria-label="Menu">
        <span aria-hidden="true"><Icon name="search" size={20}/></span>
        <input ref={searchInput} type="search" aria-label="Search menu" placeholder="Search dishes or categories"
          value={query} onChange={event => setQuery(event.target.value)}/>
        {query && <button type="button" aria-label="Clear search" onClick={() => { setQuery(''); searchInput.current?.focus() }}>
          <Icon name="close" size={18}/>
        </button>}
      </div>
      <div className="menu-categories" role="group" aria-label="Menu categories">
        {menuCategories.map(([key, label, image]) => <button key={key} type="button" aria-pressed={category === key}
          onClick={() => selectCategory(key)}><span className="menu-category-photo"><ProductPhoto image={image} eager/></span>{label}</button>)}
      </div>
      <p className="menu-results" role="status"><strong>{menuCategoryNames.get(category)}</strong>
        <span>{displayed.length} {displayed.length === 1 ? 'item' : 'items'}</span>
      </p>
      {search && !displayed.length && <div className="menu-no-results">
        <p>No dishes found for “{query.trim()}”.</p>
        {category !== 'all' && <button type="button" className="text-button" onClick={() => selectCategory('all')}>Search all categories</button>}
      </div>}
      <div className="menu-grid">
        {displayed.map((pizza, index) => {
          const qty = items.find((item) => item.id === pizza.id)?.qty ?? 0
          const line = { id: pizza.id, name: pizza.name, price: pizza.price, qty: 1, image: pizza.id }
          const configurable = Boolean(pizzaType(pizza.id) || packOptions(pizza.id))
          return <article className="pizza-card" key={pizza.id}>
            <div className={'pizza-photo ' + pizza.tint}><DietMark diet={pizza.dietary}/><ProductPhoto image={pizza.id} eager={index < 4}/></div>
            <div className="pizza-card-body">
              <h3>{pizza.name}</h3><p>{pizza.detail}</p>
              <div className="card-bottom"><div className={pizza.category === 'combos' ? 'combo-price' : undefined}>
                {pizza.individualTotal !== undefined && pizza.individualTotal > pizza.price &&
                  <s aria-label={'Items separately ' + money(pizza.individualTotal)}>{money(pizza.individualTotal)}</s>}
                <strong aria-label={pizza.category === 'combos' ? 'Offer price ' + money(pizza.price) : undefined}>{money(pizza.price)}</strong>
                {pizza.individualTotal !== undefined && pizza.individualTotal > pizza.price &&
                  <small className="menu-savings">Offer price · Save {money(pizza.individualTotal - pizza.price)}</small>}</div>
                {configurable ? <button className="add-button customize-button" onClick={() => configure(pizza.id)} aria-label={'Customize ' + pizza.name}>Customize</button>
                  : qty ? <Quantity qty={qty} name={pizza.name} onChange={(delta) => change(line, delta)}/> :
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

const pendingPaymentKey = (accountId: string) => 'slice-house-pending-payment-' + accountId
const pendingOrderNumber = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i
type PendingPayment = { key: string; number: string; checkoutStorageKey?: string }

function readPendingPayment(accountId: string): PendingPayment | undefined {
  const key = pendingPaymentKey(accountId)
  let stored: string | null = null
  try {
    stored = sessionStorage.getItem(key)
  } catch { /* Storage is optional. */ }
  if (!stored) return
  if (pendingOrderNumber.test(stored)) return { key, number: stored }
  try {
    const payment = JSON.parse(stored)
    if (typeof payment?.number === 'string' && pendingOrderNumber.test(payment.number)) {
      const checkoutStorageKey = typeof payment.checkoutStorageKey === 'string' && /^slice-house-checkout-[\da-f]{64}$/.test(payment.checkoutStorageKey)
        ? payment.checkoutStorageKey : undefined
      return { key, number: payment.number, checkoutStorageKey }
    }
  } catch { /* Ignore malformed copies of the saved reference. */ }
}

function latestBirthdayDate() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date())
}

function dismissFirstAddress(accountId: string) {
  try { localStorage.setItem('slice-house-address-intro-' + accountId, 'shown') } catch { /* Storage is optional. */ }
}

function Cart({ items, onClose, change, clear, googleEnabled, googleResult, onViewOrders, book, mode, reorderNote,
  storeId, onStore, startAtCheckout, availability }: {
  items: Line[]; onClose: () => void; change: (line: Line, delta: number) => void; clear: () => void
  googleEnabled: boolean; googleResult?: string; onViewOrders: () => void;
  book: AddressBook; mode: Fulfillment; reorderNote: string | null; storeId: string; onStore: (id: string) => void
  startAtCheckout: boolean
  availability: ServiceAvailability
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const couponDialog = useRef<HTMLDialogElement>(null)
  const [step, setStep] = useState<'cart' | 'authenticate' | 'onboarding' | 'checkout' | 'success'>(googleResult && googleResult !== 'success' && items.length ? 'authenticate' : 'cart')
  const [newAccount, setNewAccount] = useState<Account>()
  const [resumeCheckout] = useState((startAtCheckout || googleResult === 'success' || reorderNote !== null) && items.length > 0)
  const [checkoutBusy, setCheckoutBusy] = useState(resumeCheckout)
  const [checkoutError, setCheckoutError] = useState('')
  const [address, setAddress] = useState<Address>(emptyAddress)
  const [addressErrors, setAddressErrors] = useState<AddressErrors>({})
  const [addressChoice, setAddressChoice] = useState<string | null>(null)
  const [storeAddress, setStoreAddress] = useState(false)
  const [paymentChoice, setPaymentChoice] = useState('offline')
  const [order, setOrder] = useState<Order>()
  const [pendingPayment, setPendingPayment] = useState<PendingPayment>()
  const [canResumePayment, setCanResumePayment] = useState(false)
  const attempt = useRef<{ body: string; key: string } | undefined>(undefined)
  const submitting = useRef(false)
  const subtotal = items.reduce((sum, item) => sum + item.price * item.qty, 0)
  const tax = Math.round(subtotal * taxRate * 100) / 100
  const delivery = mode === 'DELIVERY' && subtotal <= 399 ? 79 : 0
  const total = subtotal + tax + delivery
  const [draft, setDraft] = useState('')
  const [coupon, setCoupon] = useState('')
  const [quote, setQuote] = useState<Quote>()
  const [checking, setChecking] = useState(false)
  const [pricingError, setPricingError] = useState('')
  const [revision, retry] = useState(0)
  function apply(code: string) {
    if (code) recordBrowserEvent('COUPON_APPLY', 'STOREFRONT')
    setChecking(true)
    setPricingError('')
    setCheckoutError('')
    setDraft(code)
    setCoupon(code)
    retry(n => n + 1)
  }

  useEffect(() => {
    if (step !== 'checkout') return
    const controller = new AbortController()
    const { signal } = controller
    void quoteOrder(items.map(({ id, qty }) => ({ id, quantity: qty })), mode, coupon, signal)
      .then(result => {
        if (signal.aborted) return
        setQuote(result)
        setChecking(false)
      })
      .catch(error => {
        if (signal.aborted) return
        setChecking(false)
        setPricingError(error.message || 'Could not calculate total.')
      })
    return () => controller.abort()
  }, [step, items, mode, coupon, revision])

  const choice = addressChoice ?? book.selected?.id ?? 'manual'
  const savedAddress = book.entries?.find(entry => entry.id === choice)
  const razorpayMode = quote?.razorpayMode ?? (quote?.razorpayTest ? 'test' : null)
  const payment = mode === 'DINE_IN' ? 'AT_STORE' : paymentChoice === 'online' ? 'RAZORPAY' : 'DELIVERY'
  const paymentUnavailable = payment === 'RAZORPAY' && !razorpayMode
  const checkoutPaused = availability.service.state !== 'ready'
  const loadAddresses = book.load

  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    const original = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { element?.close(); document.body.style.overflow = original }
  }, [])

  useEffect(() => {
    let active = true
      void currentAccount().then(account => {
        if (active) {
          if (account) setPendingPayment(readPendingPayment(account.id))
          if (resumeCheckout) {
            void loadAddresses(account)
            setStep(account ? 'checkout' : 'authenticate')
          }
        }
      }).catch((failure: Error) => {
        if (active && resumeCheckout) setCheckoutError(failure.message)
      }).finally(() => {
        if (active && resumeCheckout) setCheckoutBusy(false)
      })
    return () => { active = false }
  }, [resumeCheckout, loadAddresses])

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
    if (!items.length || submitting.current || checkoutPaused
      || (location && (!quote || checking || !!pricingError || paymentUnavailable || pendingPayment))) return
    submitting.current = true
    setCheckoutBusy(true)
    setCheckoutError('')
    try {
      const account = await currentAccount()
      if (!account) {
        void book.load(null)
        apply('')
        setStep('authenticate')
      } else if (location) {
        const existingPayment = readPendingPayment(account.id)
        if (existingPayment) {
          setPendingPayment(existingPayment)
          setCheckoutError('Check the previous payment before placing another order.')
          return
        }
        if (!quote) return
        if (label && 'address' in location && location.address) {
          const saved = await saveAddress(label, location.address)
          book.add(saved)
          setAddressChoice(null)
          location = { fulfillment: 'DELIVERY', savedAddressId: saved.id }
        }
        const receipt = await submitOrder({
          items: items.map(({ id, qty }) => ({ id, quantity: qty })),
          ...location,
          coupon: quote.coupon ?? undefined, expectedTotalPaise: quote.totalPaise,
          payment,
          // Sandbox requests keep their existing idempotency key. Live checkout requires explicit intent.
          razorpayMode: payment === 'RAZORPAY' && razorpayMode === 'live' ? 'live' : undefined,
        }, account.email, attempt.current, value => { attempt.current = value }, showPaymentWindow, (number, checkoutStorageKey) => {
          const key = pendingPaymentKey(account.id)
          setPendingPayment({ key, number, checkoutStorageKey })
          setCanResumePayment(false)
          const stored = JSON.stringify({ number, checkoutStorageKey })
          try { sessionStorage.setItem(key, stored) } catch { /* In-memory recovery is still available. */ }
        })
        if (payment === 'RAZORPAY') forgetPendingPayment(pendingPaymentKey(account.id))
        setOrder(receipt)
        clear()
        setStep('success')
      } else {
        void book.load(account)
        setPendingPayment(readPendingPayment(account.id))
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

  function showPaymentWindow(opened: boolean) {
    if (opened) dialog.current?.close()
    else dialog.current?.showModal()
  }

  function forgetPendingPayment(key: string, checkoutStorageKey?: string) {
    setPendingPayment(undefined)
    setCanResumePayment(false)
    try {
      sessionStorage.removeItem(key)
      if (checkoutStorageKey) sessionStorage.removeItem(checkoutStorageKey)
    } catch { /* Storage is optional. */ }
    attempt.current = undefined
  }

  async function recoverPayment(resume = false) {
    if (!pendingPayment || submitting.current) return
    submitting.current = true
    setCheckoutBusy(true)
    setCheckoutError('')
    setCanResumePayment(false)
    try {
      const account = resume ? await currentAccount() : null
      if (resume && (!account || pendingPayment.key !== pendingPaymentKey(account.id))) {
        setStep('authenticate')
        return
      }
      const receipt = resume && account ? await resumePayment(pendingPayment.number, account.email, showPaymentWindow)
        : await checkPayment(pendingPayment.number)
      forgetPendingPayment(pendingPayment.key, pendingPayment.checkoutStorageKey)
      if (receipt.items.length === items.length && receipt.items.every(line =>
        items.some(item => item.id === line.productId && item.qty === line.quantity))) clear()
      setOrder(receipt)
      setStep('success')
    } catch (error) {
      if (error instanceof OrderApiError && error.status === 401) setStep('authenticate')
      else if (error instanceof OrderApiError && error.code === 'PAYMENT_RETRYABLE') setCanResumePayment(true)
      else setCheckoutError(error instanceof Error ? error.message : 'We couldn’t check the payment. Please try again shortly.')
    } finally {
      submitting.current = false
      setCheckoutBusy(false)
    }
  }

  return <dialog className="cart-dialog" ref={dialog} aria-labelledby="cart-title" onCancel={(event) => { event.preventDefault(); if (!submitting.current) onClose() }} onClick={(event) => { if (event.target === event.currentTarget && !submitting.current) onClose() }}>
    <div className="drawer">
      <div className="drawer-head"><h2 id="cart-title">{step === 'cart' ? 'Your cart' : step === 'checkout' ? 'Checkout' : step === 'success' ? 'Order confirmed' : 'Account'}</h2><button className="icon-button" onClick={onClose} disabled={checkoutBusy} aria-label="Close cart"><Icon name="close"/></button></div>
      {step !== 'success' && <ServiceNotice {...availability}/>}
      {pendingPayment && (step === 'cart' || step === 'checkout') && <section className="payment-recovery" aria-label="Previous payment">
        <strong>{canResumePayment ? 'You can resume this payment' : 'Check your previous payment'}</strong>
        <p>{canResumePayment ? 'Razorpay shows no completed or active payment for this order.'
          : 'We haven’t confirmed this payment yet. If you approved it or see a debit, check its status here.'}</p>
        <button type="button" className="button secondary" disabled={checkoutBusy || availability.service.state === 'offline'}
          onClick={() => void recoverPayment()}>Check payment status</button>
        {canResumePayment && <button type="button" className="button primary" disabled={checkoutBusy || checkoutPaused}
          onClick={() => void recoverPayment(true)}>Resume payment</button>}
        {step === 'cart' && checkoutError && <p className="account-error" role="alert">{checkoutError}</p>}
      </section>}
      {step === 'cart' && (items.length ? <>
        <ul className="cart-list">{items.map((item) => <li key={item.id} className="cart-line">
          <ProductPhoto image={item.image === 'dough' ? 'sauced-pizza' : item.image}/>
          <div><strong>{item.name}</strong>{item.id.startsWith('custom:') && <small>Tomato sauce included</small>}
            {item.description && item.description !== 'Plain 10-inch crust' && <small>{item.description}</small>}
            <Quantity qty={item.qty} name={item.name} onChange={(delta) => change(item, delta)}/></div>
          <strong>{money(item.price * item.qty)}</strong>
        </li>)}</ul>
        <div className="drawer-footer"><Totals subtotal={subtotal} tax={tax} total={total} delivery={mode === 'DELIVERY' ? delivery : undefined}/>{checkoutError && !pendingPayment && <p className="account-error" role="alert">{checkoutError}</p>}<button className="button primary wide" disabled={checkoutBusy || checkoutPaused || Boolean(pendingPayment)} onClick={() => void proceed()}>{checkoutBusy ? 'Please wait…' : 'Continue to checkout'}</button></div>
      </> : <div className="empty-cart"><Icon name="bag" size={42}/><p>Your cart is empty.</p><a href="#/menu" className="button primary" onClick={onClose}>Browse the menu</a></div>)}
      {step === 'authenticate' && <>
        {googleNotice(googleResult) && <p className="account-notice account-error" role="alert">{googleNotice(googleResult)}</p>}
        <AccountForm googleEnabled={googleEnabled} destination="checkout" initialMfa={googleResult === 'mfa-required'}
          onBack={() => setStep('cart')} onAccount={(account, registered) => {
            void book.load(account)
            setPendingPayment(readPendingPayment(account.id))
            if (registered) setNewAccount(account)
            setStep(registered ? 'onboarding' : 'checkout')
          }}/>
      </>}
      {step === 'onboarding' && newAccount && <>
        <h3 className="profile-sign-in-intro">Save your first delivery address</h3>
        <SavedAddressForm name={newAccount.name} phone={newAccount.phone ?? ''} birthdayMax={latestBirthdayDate()}
          cancelLabel="Skip for now" onCancel={() => { dismissFirstAddress(newAccount.id); setStep('checkout') }}
          onSave={entry => { book.add(entry); dismissFirstAddress(newAccount.id); setStep('checkout') }}/>
      </>}
      {step === 'checkout' && <form className="checkout" noValidate onSubmit={submitCheckout}>
        <button type="button" className="text-button" disabled={checkoutBusy} onClick={() => { apply(''); setQuote(undefined); setStep('cart') }}>Back to cart</button>
        {payment === 'RAZORPAY' && razorpayMode === 'test' && <p className="demo-note">Razorpay Test Mode. No real money is charged.</p>}
        <section className="checkout-addons" aria-label="Add something extra">
          <h3>Add something extra</h3>
          <p>Top up your order with a drink or dessert.</p>
          <div>{['coca-cola', 'sprite', 'lime-soda', 'lava-cake', 'hazelnut-lava'].map(id => {
            const item = fullMenu.find(product => product.id === id)!
            const line = items.find(entry => entry.id === id)
            return <article key={id}><ProductPhoto image={id}/><span><strong>{item.name}</strong><small>{money(item.price)}</small></span>
              <button type="button" disabled={checkoutBusy || (line?.qty ?? 0) >= 99}
                onClick={() => {
                  setChecking(true)
                  setPricingError('')
                  change({ id, image: id, name: item.name, price: item.price, qty: 1 }, 1)
                }}
                aria-label={'Add ' + item.name}>+ Add</button></article>
          })}</div>
        </section>
        {reorderNote !== null && <p role="status">Items added at current menu prices. {reorderNote}</p>}
        <p><strong>{mode === 'DINE_IN' ? 'Dine-in' : 'Delivery'}</strong></p>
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
        <label className="payment-label">Payment method<select value={payment === 'RAZORPAY' ? 'online' : 'offline'} disabled={checkoutBusy}
          onChange={event => setPaymentChoice(event.target.value)}>
          <option value="offline">{mode === 'DINE_IN' ? 'Pay at the restaurant' : 'Pay on delivery'}</option>
          {mode === 'DELIVERY' && (razorpayMode || payment === 'RAZORPAY') && <option value="online" disabled={!razorpayMode}>
            {razorpayMode === 'test' ? 'Pay online with Razorpay (test)' : razorpayMode === 'live'
              ? 'Pay online with Razorpay' : 'Online payment unavailable'}
          </option>}
        </select></label>
        <div className="coupon-panel">
          <label htmlFor="coupon">Coupon code</label>
          <div><input id="coupon" maxLength={24} autoComplete="off" placeholder="Enter code" value={draft} disabled={checkoutBusy}
            onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); apply(draft.trim().toUpperCase()) } }}
            onChange={event => setDraft(event.target.value.toUpperCase())}/>
            <button type="button" className="button secondary" disabled={checkoutBusy} onClick={() => apply(draft.trim().toUpperCase())}>Apply</button>
            {(draft || coupon) && <button type="button" disabled={checkoutBusy} className="text-button" onClick={() => apply('')}>Clear</button>}
          </div>
          <button className="text-button coupon-trigger" type="button" aria-haspopup="dialog" data-log-action
            disabled={checkoutBusy} onClick={() => { recordBrowserEvent('COUPONS_OPEN', 'STOREFRONT'); couponDialog.current?.showModal() }}>See all coupons</button>
          <dialog className="coupon-picker" ref={couponDialog} aria-labelledby="coupon-picker-title"
            onCancel={event => event.stopPropagation()}
            onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close() }}>
            <div className="coupon-picker-head">
              <h3 id="coupon-picker-title">Coupons</h3>
              <button className="icon-button" type="button" aria-label="Close coupons"
                onClick={() => couponDialog.current?.close()}><Icon name="close"/></button>
            </div>
            <div className="coupon-picker-list">
              {deals.map(([key, , , terms]) => {
                const reason = quote?.unavailable?.[key]
                return <button key={key} type="button"
                  disabled={checkoutBusy || checking || !quote?.unavailable || Boolean(reason)}
                  onClick={() => { apply(key); couponDialog.current?.close() }}>
                  <strong>{key}</strong> {terms}
                  {reason && <span>{reason}</span>}
                </button>
              })}
            </div>
          </dialog>
          {draft.trim() && draft.trim() !== coupon && <small>Only applied coupons count towards the total.</small>}
          {!checking && quote?.couponError && <p role="status" className="account-error">{quote.couponError} No coupon applied. You can still place your order.</p>}
          {pricingError && <p role="alert" className="account-error">{pricingError} <button type="button" className="text-button" onClick={() => apply(draft.trim())}>Retry</button></p>}
          {(checking || !quote) && !pricingError && <small role="status">Checking total…</small>}
          {!checking && quote?.coupon && <small role="status">{quote.coupon} applied.
            {quote.discountPaise > 0 && <> You save {money(quote.discountPaise / 100)}.</>}
          </small>}
        </div>
        {quote ? <ReceiptTotals bill={quote} delivery={mode === 'DELIVERY'}/> :
          <Totals subtotal={subtotal} tax={tax} total={total} delivery={mode === 'DELIVERY' ? delivery : undefined}/>}
        {checkoutError && <p className="account-error" role="alert">{checkoutError}
          {supportReference && <><br/><small>Support reference {supportReference}</small></>}
        </p>}
        <button className="button primary wide" type="submit" disabled={checkoutBusy || checkoutPaused || Boolean(pendingPayment) || !quote || checking || !!pricingError || paymentUnavailable}>
          {checkoutBusy ? 'Please wait…' : payment !== 'RAZORPAY' ? 'Place order'
            : razorpayMode === 'live' && quote ? 'Pay ' + money(quote.totalPaise / 100) : 'Pay online'}
        </button>
      </form>}
      {step === 'success' && order && <div className="empty-cart order-success">
        <div className="success-icon"><Icon name="check" size={36}/></div><p role="status">Thanks for ordering!</p>
        <small className="order-reference">Order {order.orderNumber}</small>
        {order.payment === 'RAZORPAY' && <small>{order.razorpayMode === 'live' ? 'Paid online with Razorpay' : 'Razorpay test payment'}</small>}
        {order.destination && <small>{order.destination.mode === 'DINE_IN' ? 'Dine-in · ' + order.destination.name : 'Delivery'}<br/>{addressLine(order.destination)}</small>}
        <ReceiptTotals bill={order} delivery={order.destination?.mode === 'DELIVERY'}/>
        <button type="button" className="button primary" onClick={onViewOrders}>View my orders</button>
        <a className="button secondary" href="#/menu" onClick={onClose}>Back to menu</a>
      </div>}
    </div>
  </dialog>
}

function ReceiptTotals({ bill, delivery }: { bill: Bill; delivery: boolean }) {
  return <Totals subtotal={bill.subtotalPaise / 100} tax={bill.taxPaise / 100} total={bill.totalPaise / 100}
    delivery={delivery ? bill.deliveryPaise / 100 : undefined} discount={bill.discountPaise / 100} code={bill.coupon}/>
}

function Totals({ subtotal, tax, total, delivery, discount = 0, code }: {
  subtotal: number; tax: number; total: number; delivery?: number; discount?: number; code?: string | null
}) {
  return <dl className="totals">
    <div><dt>Subtotal</dt><dd>{money(subtotal)}</dd></div>
    {discount > 0 && <div className="menu-savings"><dt>{code}</dt><dd>−{money(discount)}</dd></div>}
    <div><dt>Tax ({taxRate * 100}%)</dt><dd>{money(tax)}</dd></div>
    {delivery !== undefined && <div><dt>Delivery fee</dt><dd>{delivery ? money(delivery) : 'Free'}</dd></div>}
    <div className="grand-total"><dt>Total</dt><dd>{money(total)}</dd></div>
  </dl>
}

function displayBirthDate(account: Account) {
  if (account.birthDate) {
    return new Intl.DateTimeFormat('en-IN', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(account.birthDate))
  }
  if (!account.birthdayMd) return 'Not set'
  const month = Math.floor(account.birthdayMd / 100)
  const day = account.birthdayMd % 100
  return new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'long', timeZone: 'UTC' })
    .format(new Date(Date.UTC(2000, month - 1, day)))
}

function Profile({ onClose, googleEnabled, mfaAvailable, googleResult, resetToken, onResetDone, book, startOnAddresses, startOnOrders, onReorder, availability }: {
  onClose: () => void; googleEnabled: boolean; googleResult?: string
  resetToken: string | null; onResetDone: () => void; mfaAvailable: boolean; book: AddressBook; startOnAddresses: boolean; startOnOrders: boolean; onReorder: (result: Awaited<ReturnType<typeof reorder>>) => void
  availability: ServiceAvailability
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [account, setAccount] = useState<Account | null>(null)
  const [loading, setLoading] = useState(true)
  const [signingOut, setSigningOut] = useState(false)
  const [section, setSection] = useState<'overview' | 'orders' | 'settings' | 'addresses'>(googleResult === 'linked'
    ? 'settings' : startOnAddresses ? 'addresses' : startOnOrders ? 'orders' : 'overview')
  const [ordersOpened, setOrdersOpened] = useState(startOnOrders)
  const [latestBirthDate] = useState(latestBirthdayDate)
  const [profilePhoneError, setProfilePhoneError] = useState('')
  const [editingProfile, setEditingProfile] = useState(false)
  const [pendingEmail, setPendingEmail] = useState('')
  const [profileBusy, setProfileBusy] = useState(false)
  const [profileMessage, setProfileMessage] = useState('')
  const [resettingPassword, setResettingPassword] = useState(false)
  const [justSignedIn, setJustSignedIn] = useState(googleResult === 'success')
  const [addingAddress, setAddingAddress] = useState(false)
  const [error, setError] = useState('')
  const loadAddresses = book.load
  const addressPrompt = justSignedIn && account !== null && book.owner === account.id && book.entries?.length === 0
  const visibleSection = addressPrompt ? 'addresses' : section

  function dismissAddressPrompt() {
    if (!account || !addressPrompt) return
    dismissFirstAddress(account.id)
    setJustSignedIn(false)
  }

  function chooseSection(next: typeof section) {
    if (next === 'orders') setOrdersOpened(true)
    if (next !== 'addresses') dismissAddressPrompt()
    setSection(next)
  }

  async function signOut() {
    setSigningOut(true)
    setError('')
    try {
      await authAction('logout')
      setAccount(null)
      setSection('overview')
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
      <ServiceNotice {...availability}/>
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
            <button type="button" aria-pressed={visibleSection === 'overview'} onClick={() => chooseSection('overview')}>
              <Icon name="account" size={19}/> My profile
            </button>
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
          <section hidden={visibleSection !== 'overview'} className="customer-settings">
            <h3>My profile</h3>
            <div className="customer-setting">
              {pendingEmail ? <form className="account-form" onSubmit={async event => {
                event.preventDefault()
                const code = String(new FormData(event.currentTarget).get('code'))
                setProfileBusy(true)
                setProfileMessage('')
                try {
                  setAccount(await verifyProfileEmail(code))
                  setPendingEmail('')
                  setEditingProfile(false)
                  setProfileMessage('Profile saved.')
                } catch (failure) {
                  setProfileMessage(failure instanceof Error ? failure.message : 'Could not verify email.')
                } finally { setProfileBusy(false) }
              }}>
                <p>Enter the code sent to {pendingEmail}.</p>
                <label>Verification code<input name="code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" required/></label>
                <button className="button primary" disabled={profileBusy}>Verify email</button>
                <button className="text-button" type="button" disabled={profileBusy} onClick={() => { setPendingEmail(''); setProfileMessage('') }}>Back</button>
              </form> : !editingProfile ? <>
                <dl className="profile-values">
                  <div><dt>Full name</dt><dd>{account.name}</dd></div>
                  <div><dt>Email</dt><dd>{account.email}</dd></div>
                  <div><dt>Phone number</dt><dd>{account.phone || 'Not set'}</dd></div>
                  <div><dt>Date of birth</dt><dd>{displayBirthDate(account)}</dd></div>
                </dl>
                <button className="button secondary" type="button" onClick={() => {
                  setEditingProfile(true)
                  setProfileMessage('')
                  setProfilePhoneError('')
                }}>Edit profile</button>
              </> : <form className="account-form" onSubmit={async event => {
                event.preventDefault()
                const values = new FormData(event.currentTarget)
                const email = String(values.get('email')).trim()
                const rawPhone = String(values.get('phone')).trim()
                const phone = rawPhone ? normalizeAccountPhone(rawPhone) : ''
                if (phone === null) {
                  setProfilePhoneError('Enter a mobile number with 10 to 15 digits, or leave it blank.')
                  event.currentTarget.querySelector<HTMLInputElement>('[name="phone"]')?.focus()
                  return
                }
                setProfilePhoneError('')
                setProfileBusy(true)
                setProfileMessage('')
                try {
                  const birthDate = String(values.get('birthDate') ?? '') || undefined
                  const result = await updateProfile(String(values.get('name')).trim(), phone, email, birthDate)
                  if ('verificationRequired' in result) setPendingEmail(email)
                  else {
                    setAccount(result)
                    setEditingProfile(false)
                    setProfileMessage('Profile saved.')
                  }
                } catch (failure) {
                  setProfileMessage(failure instanceof Error ? failure.message : 'Could not save profile.')
                } finally { setProfileBusy(false) }
              }} key={account.email + editingProfile}>
                <label>Full name<input name="name" autoComplete="name" required maxLength={100} defaultValue={account.name}/></label>
                <label>Email<input name="email" autoComplete="email" type="email" required maxLength={254} defaultValue={account.email}/></label>
                <label>Phone number<input name="phone" autoComplete="tel" type="tel" maxLength={32} defaultValue={account.phone ?? ''}
                  aria-invalid={!!profilePhoneError} aria-describedby={profilePhoneError ? 'profile-phone-error' : 'profile-phone-help'}
                  onChange={() => setProfilePhoneError('')}/>
                  {profilePhoneError ? <small id="profile-phone-error" className="account-error" role="alert">{profilePhoneError}</small>
                    : <small id="profile-phone-help">Enter all 10 digits for an Indian mobile number. +91 is optional.</small>}
                </label>
                {!account.birthdayMd && !account.birthDate ? <label>Date of birth
                  <input name="birthDate" type="date" autoComplete="bday" min="0001-01-01" max={latestBirthDate}/>
                  <small>Check your date before saving. Your birthday can be set once.</small>
                </label> : <dl className="profile-values"><div><dt>Date of birth</dt><dd>{displayBirthDate(account)}</dd></div></dl>}
                <button className="button primary" disabled={profileBusy}>Save profile</button>
                <button className="text-button" type="button" disabled={profileBusy} onClick={() => { setEditingProfile(false); setProfileMessage('') }}>Cancel</button>
              </form>}
              {profileMessage && <p role="status">{profileMessage}</p>}
            </div>
            <div className="customer-setting"><h4>Password</h4>
              {resettingPassword ? <ForgotPassword initialEmail={account.email} onBack={() => setResettingPassword(false)}/> :
                <button className="button secondary" type="button" onClick={() => setResettingPassword(true)}>Send password reset link</button>}
            </div>
          </section>
          {ordersOpened && <div hidden={visibleSection !== 'orders'}><OrderHistory onBrowse={onClose} onReorder={onReorder}/></div>}
          <section hidden={visibleSection !== 'addresses'} className="customer-addresses" aria-labelledby="saved-address-title">
            <h3 id="saved-address-title">{addressPrompt ? 'Save your first delivery address' : 'Delivery addresses'}</h3>
            {addingAddress || addressPrompt ? <SavedAddressForm name={account.name} phone={addressPrompt ? account.phone ?? '' : ''}
              birthdayMax={addressPrompt && !account.birthdayMd && !account.birthDate ? latestBirthDate : undefined}
              cancelLabel={addressPrompt ? 'Skip for now' : 'Cancel'}
              onSave={(entry, birthDate) => {
                if (birthDate) setAccount({ ...account, birthDate })
                dismissAddressPrompt()
                book.add(entry)
                setSection('addresses')
                setAddingAddress(false)
              }}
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

const year = new Date().getFullYear()
const pages = { home: 'Home', menu: 'Menu', deals: 'Deals', builder: 'Build your own' }

function currentPage(): keyof typeof pages | 'not-found' {
  const key = window.location.hash.replace(/^#\/?/, '')
  if (['offers', 'deals/party', 'deals/birthday'].includes(key)) return 'deals'
  if (!key || key === 'top' || key === 'main' || window.location.hash.startsWith(resetLinkPrefix)) return 'home'
  return key === 'menu' || key === 'deals' || key === 'builder' ? key : 'not-found'
}

export default function App() {
  const availability = useServiceAvailability()
  const serviceReady = availability.service.state === 'ready'
  const [menuCategory, setMenuCategory] = useState<MenuCategory>('all')
  const header = useRef<HTMLElement>(null)
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      document.documentElement.style.setProperty('--storefront-top', entry.target.getBoundingClientRect().height + 'px')
    })
    if (header.current) observer.observe(header.current)
    return () => observer.disconnect()
  }, [])
  const [page, setPage] = useState(currentPage)
  useEffect(() => {
    function navigate() {
      if (window.location.hash.startsWith(resetLinkPrefix)) return
      setPage(currentPage())
      setMenuCategory('all')
      if (!window.location.hash.startsWith('#/deals/')) window.scrollTo({ top: 0, behavior: 'instant' })
      document.getElementById('main')?.focus({ preventScroll: true })
    }
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])
  useEffect(() => {
    document.title = (page === 'not-found' ? 'Page not found' : pages[page]) + ' | Slice House'
  }, [page])
  const [items, setItems] = useState<Line[]>(savedCart)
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
  const [profileOrders, setProfileOrders] = useState(false)
  const [profileAddresses, setProfileAddresses] = useState(false)
  const book = useAddressBook()
  const loadAddresses = book.load
  const branch = stores.find(store => store.id === storeId)
  const location = mode === 'DINE_IN' ? branch?.name ?? 'Choose a restaurant'
    : book.selected ? book.selected.label + ' · ' + book.selected.address.city : 'Choose delivery address'
  const [resetToken, setResetToken] = useState(() => window.location.hash.startsWith(resetLinkPrefix)
    ? window.location.hash.slice(resetLinkPrefix.length) : null)
  const [googleCallback, setGoogleCallback] = useState(googleReturn)
  const [reorderNote, setReorderNote] = useState<string | null>(null)
  const [configuring, setConfiguring] = useState<{ id: string; openCart?: boolean } | null>(null)
  const [cartEntry, setCartEntry] = useState<'cart' | 'checkout' | null>(
    resetToken === null && googleCallback?.destination === 'checkout' ? 'cart' : null,
  )
  const [profileOpen, setProfileOpen] = useState(resetToken !== null || googleCallback?.destination === 'profile')
  const [providers, setProviders] = useState({ google: false, mfa: false })
  const count = items.reduce((sum, item) => sum + item.qty, 0)
  const countLabel = count + (count === 1 ? ' item' : ' items')
  const showCheckoutShortcut = count > 0 && (page === 'menu' || page === 'builder' || page === 'deals')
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
    if (!serviceReady) return
    let active = true
    void currentAccount().then(account => { if (active) void loadAddresses(account) }).catch(() => {})
    return () => { active = false }
  }, [loadAddresses, serviceReady])

  useEffect(() => {
    if (!serviceReady) return
    let active = true
    void authProviders().then(available => { if (active) setProviders(available) }).catch(() => {})
    return () => { active = false }
  }, [serviceReady])

  useEffect(() => {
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
      setCartEntry(null)
      setLocationOpen(false)
      setProfileOpen(true)
      const cleanUrl = new URL(window.location.href)
      cleanUrl.hash = ''
      window.history.replaceState(window.history.state, '', cleanUrl)
    }

    window.addEventListener('hashchange', openResetLink)
    return () => window.removeEventListener('hashchange', openResetLink)
  }, [])

  function change(line: Line, delta: number) {
    if (delta !== 0) recordBrowserEvent(delta > 0 ? 'CART_ADD' : 'CART_REMOVE', 'STOREFRONT')
    setItems((current) => {
      const existing = current.find((item) => item.id === line.id)
      if (!existing) return delta > 0 ? [...current, { ...line, qty: Math.min(delta, 99) }] : current
      const qty = Math.min(existing.qty + delta, 99)
      return qty > 0 ? current.map((item) => item.id === line.id ? { ...item, price: line.price, qty } : item) :
        current.filter((item) => item.id !== line.id)
    })
  }

  function selectCategory(category: MenuCategory) {
    recordBrowserEvent('CATEGORY_SELECT', 'STOREFRONT')
    setMenuCategory(category)
  }

  function openProfile(addresses = false, orders = false) {
    setProfileOrders(orders)
    setProfileAddresses(addresses)
    setProfileOpen(true)
  }

  return <>
    <a href="#main" onClick={event => { event.preventDefault(); document.getElementById('main')?.focus() }} className="skip-link">Skip to content</a>
    <header ref={header} className="header"><div className="wrap header-inner">
      <Brand/><nav aria-label="Main navigation">
        {Object.entries(pages).map(([key, label]) => <a key={key} href={key === 'home' ? '#/' : '#/' + key}
          aria-current={page === key ? 'page' : undefined}
          onClick={() => { if (page === key) { selectCategory('all'); window.scrollTo({ top: 0 }) } }}>{label}</a>)}
      </nav>
      <div className="header-actions">
      <button className="account-trigger" type="button" aria-label="Open account" onClick={() => openProfile()}>
        <Icon name="account" size={21}/><span>My account</span>
      </button>
      <button className="cart-trigger" aria-label={'Open cart, ' + countLabel} data-log-action onClick={() => { recordBrowserEvent('CART_OPEN', 'STOREFRONT'); setCartEntry('cart') }}><Icon name="bag" size={21}/><span>Cart</span><motion.span key={count} className="cart-count" initial={reduced ? false : { scale: .68 }} animate={{ scale: 1 }} aria-live="polite">{count}</motion.span></button>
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
    <main id="main" tabIndex={-1}>
      {(!serviceReady || availability.service.startsAt) && <div className="wrap service-status-wrap"><ServiceNotice {...availability}/></div>}
      {page === 'not-found' ? <section className="wrap section storefront-missing"><h1>Page not found</h1>
        <p>This link may be out of date. You can head back to the menu to continue.</p>
        <a className="button primary" href="#/menu">Browse the menu</a>
      </section> : page === 'home' ? <KitchenStory/> : page === 'builder' ? <Builder add={change}/> :
        page === 'deals' ? <Deals configure={id => setConfiguring({ id, openCart: true })}/> :
        <Menu items={items} change={change} category={menuCategory} selectCategory={selectCategory} configure={id => setConfiguring({ id })}/>}
    </main>
    <footer className={showCheckoutShortcut ? 'house-footer has-checkout-shortcut' : 'house-footer'}>
      <div className="wrap">
        <div className="house-columns">
          <div><Brand/><p>Vijayawada, Hyderabad, Bengaluru,<br/>Pune &amp; Chennai</p></div>
          <div><strong>Order</strong><a href="#/menu">Full menu</a><a href="#/builder">Build your own pizza</a></div>
          <div><strong>Deals</strong><a href="#/deals">All coupons</a><a href="#/deals/party">Party packs</a><a href="#/deals/birthday">Birthday terms</a></div>
          <div><strong>Your visit</strong>
            <button onClick={() => setLocationOpen(true)}>{mode === 'DINE_IN' ? 'Choose restaurant' : 'Delivery address'}</button>
            <button onClick={() => openProfile()}>My account</button>
            <button onClick={() => setCartEntry('cart')}>View cart ({count})</button>
          </div>
        </div>
        <div className="house-base"><span>&copy; {year} Slice House</span>
          <button onClick={() => window.scrollTo({ top: 0 })}>Back to top &uarr;</button></div>
      </div>
    </footer>
    {showCheckoutShortcut && <button className="checkout-shortcut" type="button" data-log-action
      onClick={() => { recordBrowserEvent('CHECKOUT_OPEN', 'STOREFRONT'); setCartEntry('checkout') }}>
      <span className="checkout-shortcut-icon" aria-hidden="true"><Icon name="bag" size={22}/></span>
      <span className="checkout-shortcut-summary"><strong>{countLabel}</strong>
        <span>Subtotal {money(items.reduce((sum, item) => sum + item.price * item.qty, 0))}</span>
      </span>
      <span className="checkout-shortcut-action">Checkout <Icon name="arrow" size={18}/></span>
    </button>}
    {locationOpen && <LocationPicker book={book} mode={mode} onMode={setMode} storeId={storeId} onStore={setStoreId}
      onClose={() => setLocationOpen(false)} onSignIn={() => { setLocationOpen(false); openProfile(true) }}/>}
    {profileOpen && <Profile key={resetToken === null ? 'account' : 'reset'} googleEnabled={providers.google}
      mfaAvailable={providers.mfa} googleResult={googleCallback?.result} resetToken={resetToken} book={book} availability={availability}
      onReorder={({ items: available, skipped }) => {
        for (const item of available) {
          if (!item.productId) continue
          change({ id: item.productId, name: item.name, price: item.unitPaise / 100, qty: item.quantity,
            image: productImage(item.productId) }, item.quantity)
        }
        setReorderNote(skipped.length ? 'Unavailable or unrecognized: ' + skipped.join(', ') + '.' : '')
        setProfileOpen(false)
        setCartEntry('cart')
      }}
      startOnAddresses={profileAddresses} startOnOrders={profileOrders} onResetDone={() => setResetToken(null)}
      onClose={() => { setResetToken(null); setGoogleCallback(null); setProfileOpen(false) }}/>}
    {cartEntry && <Cart items={items} googleEnabled={providers.google} googleResult={googleCallback?.result}
      book={book} mode={mode} reorderNote={reorderNote} storeId={storeId} onStore={setStoreId}
      startAtCheckout={cartEntry === 'checkout'} availability={availability}
      onClose={() => { setReorderNote(null); setGoogleCallback(null); setCartEntry(null) }} change={change} clear={() => setItems([])}
      onViewOrders={() => { setGoogleCallback(null); setCartEntry(null); setReorderNote(null); openProfile(false, true) }}/>}
    {configuring && <ProductCustomizer key={configuring.id} id={configuring.id}
      photo={<ProductPhoto image={productImage(packOptions(configuring.id)?.image ?? configuring.id)} eager/>}
      quantityInCart={id => items.find(item => item.id === id)?.qty ?? 0}
      onClose={() => setConfiguring(null)} onAdd={item => {
        change(item, 1)
        if (configuring.openCart) setCartEntry('cart')
        setConfiguring(null)
      }}/>}
  </>
}
