import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { AnimatePresence, motion, useReducedMotion, useScroll, useSpring, useTransform } from 'motion/react'
import { asset, crusts, menu, money, sizes, taxRate, toppingPhoto, toppings } from './menu'
import type { Dietary, Pizza, Topping } from './menu'
import ToppingLayer from './ToppingLayer'
import AccountForm from './AccountForm'
import OrderHistory from './OrderHistory'
import { OrderApiError, submitOrder } from './orders'
import type { Order } from './orders'
import CheckoutAddressFields from './CheckoutAddressFields'
import { addressError, addressFields, readCheckoutAddress, validateAddress } from './checkoutAddress'
import type { Address, AddressErrors, AddressField } from './checkoutAddress'
import { authAction, authProviders, currentAccount, googleNotice, googleReturn } from './auth'
import GoogleSignIn from './GoogleSignIn'
import { AuthenticatorInput, AuthenticatorSettings } from './TwoFactor'
import { ResetPassword, resetLinkPrefix } from './PasswordRecovery'
import type { Account } from './auth'
import './App.css'

type Line = { id: string; name: string; price: number; qty: number; description?: string; image: string }
const emptyAddress: Address = { name: '', phone: '', street: '', city: '', pin: '' }
const demoAddress: Address = { name: 'Demo Customer', phone: '9000000000', street: '10 Sample Lane', city: 'Hyderabad', pin: '500001' }
const storageKey = 'slice-house-cart-v1'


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
        <div className="eyebrow"><span/> THE PIZZA BAR</div>
        <h1>GOOD PIZZA.<br/><em>YOUR WAY.</em></h1>
        <p>From the classics to your own creation. Pick a pizza, pile on the toppings, and make it yours.</p>
        <div className="hero-actions">
          <a className="button primary" href="#menu">Explore the menu</a>
          <a className="button secondary" href="#builder">Build your pizza</a>
        </div>
        <a className="scroll-link" href="#menu">Scroll to explore the layers</a>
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
        <p className="hero-caption">THE DOUBLE PEPPERONI</p>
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

function Menu({ items, change }: { items: Line[]; change: (line: Line, delta: number) => void }) {
  const [filter, setFilter] = useState<'all' | Dietary>('all')
  const reduced = useReducedMotion()
  const displayed = menu.filter((pizza) => filter === 'all' || pizza.dietary === filter)
  return <section className="menu-section section" id="menu">
    <div className="wrap">
      <div className="section-heading menu-heading">
        <div><div className="eyebrow"><span/> THE MENU</div><h2>Meet the pies.</h2><p>Seven house favorites, all on a 10-inch crust.</p></div>
        <div className="filter" aria-label="Filter menu">
          {([['all', 'All pizzas'], ['veg', 'Veg'], ['meat', 'Non-veg']] as const).map(([key, label]) =>
            <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}</button>)}
        </div>
      </div>
      <div className="menu-grid">
        {displayed.map((pizza: Pizza) => {
          const qty = items.find((item) => item.id === pizza.id)?.qty ?? 0
          const line = { id: pizza.id, name: pizza.name, price: pizza.price, qty: 1, image: pizza.id }
          return <motion.article className="pizza-card" key={pizza.id} initial={reduced ? false : { opacity: 0, y: 12 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: .2 }} transition={{ duration: .32 }}>
            <div className={'pizza-photo ' + pizza.tint}><DietMark diet={pizza.dietary}/><img src={asset(pizza.id)} alt="" loading="lazy"/></div>
            <div className="pizza-card-body">
              <h3>{pizza.name}</h3><p>{pizza.detail}</p>
              <div className="card-bottom"><strong>{money(pizza.price)}</strong>
                {qty ? <Quantity qty={qty} name={pizza.name} onChange={(delta) => change(line, delta)}/> :
                  <button className="add-button" onClick={() => change(line, 1)} aria-label={'Add ' + pizza.name + ' to cart'}>Add <Icon name="plus" size={17}/></button>}
              </div>
            </div>
          </motion.article>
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

function Cart({ items, onClose, change, clear, googleEnabled, googleResult }: {
  items: Line[]; onClose: () => void; change: (line: Line, delta: number) => void; clear: () => void
  googleEnabled: boolean; googleResult?: string
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [step, setStep] = useState<'cart' | 'authenticate' | 'checkout' | 'success'>(googleResult && googleResult !== 'success' && items.length ? 'authenticate' : 'cart')
  const [resumeGoogleCheckout] = useState(googleResult === 'success' && items.length > 0)
  const [checkoutBusy, setCheckoutBusy] = useState(resumeGoogleCheckout)
  const [checkoutError, setCheckoutError] = useState('')
  const [requiresMfa, setRequiresMfa] = useState(false)
  const [address, setAddress] = useState<Address>(emptyAddress)
  const [addressErrors, setAddressErrors] = useState<AddressErrors>({})
  const [addressChoice, setAddressChoice] = useState('manual')
  const [payment, setPayment] = useState<Order['payment']>('DELIVERY')
  const [order, setOrder] = useState<Order>()
  const attempt = useRef<{ body: string; key: string } | undefined>(undefined)
  const submitting = useRef(false)
  const subtotal = items.reduce((sum, item) => sum + item.price * item.qty, 0)
  const tax = Math.round(subtotal * taxRate * 100) / 100
  const total = subtotal + tax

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
          setRequiresMfa(account?.mfaEnabled === true)
          setStep(account ? 'checkout' : 'authenticate')
        }
      }).catch((failure: Error) => {
        if (active) setCheckoutError(failure.message)
      }).finally(() => {
        if (active) setCheckoutBusy(false)
      })
    return () => { active = false }
  }, [resumeGoogleCheckout])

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
    const input = readCheckoutAddress(event.currentTarget)
    const errors = validateAddress(input)
    setAddress(input)
    showAddressErrors(errors)
    if (addressFields.some(field => errors[field])) {
      setCheckoutError('Check the highlighted delivery details.')
      return
    }
    const code = String(new FormData(event.currentTarget).get('authenticatorCode') ?? '').trim()
    if (requiresMfa && !code) {
      setCheckoutError('Enter a fresh authenticator code to place your order.')
      dialog.current?.querySelector<HTMLInputElement>('[name="authenticatorCode"]')?.focus()
      return
    }
    void proceed(input, code)
  }

  async function proceed(deliveryAddress?: Address, code?: string) {
    if (!items.length || submitting.current) return
    submitting.current = true
    setCheckoutBusy(true)
    setCheckoutError('')
    try {
      const account = await currentAccount()
      if (!account) {
        setStep('authenticate')
      } else if (deliveryAddress) {
        const receipt = await submitOrder({
          items: items.map(({ id, qty }) => ({ id, quantity: qty })),
          address: deliveryAddress,
          payment,
        }, attempt.current, value => { attempt.current = value }, code)
        setOrder(receipt)
        clear()
        setStep('success')
      } else {
        setRequiresMfa(account.mfaEnabled === true)
        setStep('checkout')
      }
    } catch (failure) {
      if (failure instanceof OrderApiError && failure.status === 401) {
        setStep('authenticate')
      } else if (failure instanceof Error) {
        if (failure instanceof OrderApiError) {
          if (Object.keys(failure.fields).length) showAddressErrors(failure.fields)
          if (failure.code === 'mfa_required' || failure.code === 'mfa_invalid') {
            setRequiresMfa(true)
            requestAnimationFrame(() => dialog.current?.querySelector<HTMLInputElement>('[name="authenticatorCode"]')?.focus())
          }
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
          <img src={asset(item.image === 'dough' ? 'sauced-pizza' : item.image)} alt=""/>
          <div><strong>{item.name}</strong>{item.id.startsWith('custom:') && <small>Tomato sauce included</small>}
            {item.description && item.description !== 'Plain 10-inch crust' && <small>{item.description}</small>}
            <Quantity qty={item.qty} name={item.name} onChange={(delta) => change(item, delta)}/></div>
          <strong>{money(item.price * item.qty)}</strong>
        </li>)}</ul>
        <div className="drawer-footer"><Totals subtotal={subtotal} tax={tax} total={total}/>{checkoutError && <p className="account-error" role="alert">{checkoutError}</p>}<button className="button primary wide" disabled={checkoutBusy} onClick={() => void proceed()}>{checkoutBusy ? 'Please wait…' : 'Continue to checkout'}</button></div>
      </> : <div className="empty-cart"><Icon name="bag" size={42}/><p>Your cart is empty.</p><a href="#menu" className="button primary" onClick={onClose}>Browse pizzas</a></div>)}
      {step === 'authenticate' && <>
        {googleNotice(googleResult) && <p className="account-notice account-error" role="alert">{googleNotice(googleResult)}</p>}
        <AccountForm googleEnabled={googleEnabled} destination="checkout" initialMfa={googleResult === 'mfa-required'}
          onBack={() => setStep('cart')} onAccount={account => {
            setRequiresMfa(account.mfaEnabled === true)
            setStep('checkout')
          }}/>
      </>}
      {step === 'checkout' && <form className="checkout" noValidate onSubmit={submitCheckout}>
        <button type="button" className="text-button" disabled={checkoutBusy} onClick={() => setStep('cart')}>Back to cart</button>
        <p className="demo-note">Orders are saved. Online payment is simulated.</p>
        <label className="address-choice">Address option
          <select value={addressChoice} disabled={checkoutBusy} onChange={(event) => {
            const choice = event.target.value
            setAddressChoice(choice)
            setAddress(choice === 'demo' ? demoAddress : emptyAddress)
            setAddressErrors({})
            setCheckoutError('')
          }}>
            <option value="manual">Enter a delivery address</option>
            <option value="demo">Use sample address</option>
          </select>
        </label>
        <CheckoutAddressFields address={address} errors={addressErrors} disabled={checkoutBusy} onChange={updateAddress}
          onBlur={(field, value) => setAddressErrors(current => ({ ...current, [field]: addressError(field, value) }))}/>
        <label className="payment-label">Payment method<select value={payment} disabled={checkoutBusy} onChange={(event) => setPayment(event.target.value === 'DEMO' ? 'DEMO' : 'DELIVERY')}><option value="DELIVERY">Pay on delivery</option><option value="DEMO">Simulated online payment</option></select></label>
        <Totals subtotal={subtotal} tax={tax} total={total}/>
        {requiresMfa && <fieldset className="checkout-authenticator" disabled={checkoutBusy}>
          <legend>Verify this order</legend>
          <AuthenticatorInput/>
        </fieldset>}
        {checkoutError && <p className="account-error" role="alert">{checkoutError}</p>}
        <button className="button primary wide" type="submit" disabled={checkoutBusy}>{checkoutBusy ? 'Please wait…' : payment === 'DEMO' ? 'Simulate payment & place order' : 'Place order'}</button>
      </form>}
      {step === 'success' && order && <div className="empty-cart order-success" role="status">
        <div className="success-icon"><Icon name="check" size={36}/></div><p>Thanks, {address.name.trim()}!</p>
        <small className="order-reference">Order {order.orderNumber}</small>
        <Totals subtotal={order.subtotalPaise / 100} tax={order.taxPaise / 100} total={order.totalPaise / 100}/>
        <a className="button primary" href="#menu" onClick={onClose}>Back to menu</a>
      </div>}
    </div>
  </dialog>
}

function Totals({ subtotal, tax, total }: { subtotal: number; tax: number; total: number }) {
  return <dl className="totals"><div><dt>Subtotal</dt><dd>{money(subtotal)}</dd></div><div><dt>Tax ({taxRate * 100}%)</dt><dd>{money(tax)}</dd></div><div className="grand-total"><dt>Total</dt><dd>{money(total)}</dd></div></dl>
}

function Profile({ onClose, googleEnabled, mfaAvailable, googleResult, resetToken, onResetDone }: {
  onClose: () => void; googleEnabled: boolean; googleResult?: string
  resetToken: string | null; onResetDone: () => void; mfaAvailable: boolean
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [account, setAccount] = useState<Account | null>(null)
  const [loading, setLoading] = useState(true)
  const [signingOut, setSigningOut] = useState(false)
  const [showOrders, setShowOrders] = useState(false)
  const [error, setError] = useState('')

  async function signOut() {
    setSigningOut(true)
    setError('')
    try {
      await authAction('logout')
      setAccount(null)
      setShowOrders(false)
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
      if (active) setAccount(user)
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
  }, [resetToken])

  return <dialog className="cart-dialog" ref={dialog} aria-labelledby="profile-title"
    onCancel={event => { event.preventDefault(); onClose() }}
    onClick={event => { if (event.target === event.currentTarget) onClose() }}>
    <div className="drawer">
      <div className="drawer-head"><h2 id="profile-title">{resetToken === null ? 'Your account' : 'Reset password'}</h2><button className="icon-button"
        onClick={onClose} aria-label="Close account"><Icon name="close"/></button></div>
      {resetToken !== null ? <ResetPassword token={resetToken} onDone={onResetDone}/> : <>
      {loading && <p className="account-body" role="status">Checking your account…</p>}
      {googleNotice(googleResult) && <p className="account-notice" role={googleResult === 'linked' ? 'status' : 'alert'}>{googleNotice(googleResult)}</p>}
      {!loading && !account && !error && <AccountForm googleEnabled={googleEnabled} initialMfa={googleResult === 'mfa-required'} onAccount={setAccount}/>}
      {error && <p className="account-body account-error" role="alert">{error}</p>}
      {account && <div className="account-body">
        <h3>{account.name}</h3><p>{account.email}</p>
        <div className="profile-actions">
          <button className="button primary" aria-expanded={showOrders} onClick={() => setShowOrders(visible => !visible)}>
            Order history
          </button>
          <button className="button secondary" onClick={() => void signOut()} disabled={signingOut}>
            {signingOut ? 'Signing out…' : 'Sign out'}
          </button>
        </div>
        {googleEnabled && <div className="google-profile">
          {account.googleLinked ? <small>Google sign-in linked</small> : <GoogleSignIn destination="profile" link/>}
        </div>}
        {(mfaAvailable || account.mfaEnabled) && <AuthenticatorSettings account={account} onAccount={setAccount}/>}
        {showOrders && <OrderHistory/>}
      </div>}
      </>}
    </div>
  </dialog>
}

export default function App() {
  const [items, setItems] = useState<Line[]>(savedCart)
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

  return <>
    <a href="#main" className="skip-link">Skip to content</a>
    <header className="header"><div className="wrap header-inner">
      <Brand/><nav aria-label="Main navigation"><a href="#menu">Menu</a><a href="#builder">Build your own</a></nav>
      <div className="header-actions">
      <button className="account-trigger" aria-label="Open account" onClick={() => setProfileOpen(true)}><Icon name="account" size={21}/></button>
      <button className="cart-trigger" aria-label={'Open cart, ' + countLabel} onClick={() => setCartOpen(true)}><Icon name="bag" size={21}/><span>Cart</span><motion.span key={count} className="cart-count" initial={reduced ? false : { scale: .68 }} animate={{ scale: 1 }} aria-live="polite">{count}</motion.span></button>
      </div>
    </div></header>
    <main id="main"><Hero/><Menu items={items} change={change}/><Builder add={change}/></main>
    <footer className="footer"><div className="wrap footer-inner"><Brand/><p>Built fresh, slice by slice.</p><a href="#top">Back to top</a></div></footer>
    {profileOpen && <Profile key={resetToken === null ? 'account' : 'reset'} googleEnabled={providers.google} mfaAvailable={providers.mfa} googleResult={googleCallback?.result} resetToken={resetToken} onResetDone={() => setResetToken(null)} onClose={() => { setResetToken(null); setGoogleCallback(null); setProfileOpen(false) }}/>}
    {cartOpen && <Cart items={items} googleEnabled={providers.google} googleResult={googleCallback?.result} onClose={() => { setGoogleCallback(null); setCartOpen(false) }} change={change} clear={() => setItems([])}/>}
  </>
}
