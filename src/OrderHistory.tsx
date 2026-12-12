import { useEffect, useRef, useState } from 'react'
import { asset, money } from './menu'
import { orderHistory } from './orders'
import type { Order } from './orders'
import { addressLine } from './fulfillment'

const dateTime = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' })

export default function OrderHistory({ onBrowse }: { onBrowse: () => void }) {
  const [orders, setOrders] = useState<Order[]>([])
  const [next, setNext] = useState<number | null>(null)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const active = useRef<AbortController | null>(null)

  function load(before?: number) {
    active.current?.abort()
    const controller = new AbortController()
    active.current = controller
    void orderHistory(before, controller.signal).then(page => {
      if (controller.signal.aborted) return
      setOrders(current => before ? [...current, ...page.orders] : page.orders)
      setNext(page.next)
    }).catch((failure: unknown) => {
      if (!controller.signal.aborted) {
        setError(failure instanceof Error ? failure.message : 'Could not load your orders.')
      }
    }).finally(() => {
      if (!controller.signal.aborted) setBusy(false)
    })
  }

  useEffect(() => {
    load()
    return () => active.current?.abort()
  }, [])

  return <section aria-labelledby="order-history-title" className="order-history">
    <div className="order-history-heading">
      <h3 id="order-history-title">Order history</h3>
      {!!orders.length && <a className="button secondary" href="#menu" onClick={onBrowse}>Order pizza</a>}
    </div>
    {busy && <p className="order-history-message" role="status">Loading orders…</p>}
    {error && <p className="account-error" role="alert">{error}</p>}
    {!busy && !error && !orders.length && <div className="order-history-empty">
      <img src={asset('margherita')} alt="" loading="lazy"/>
      <strong>No orders yet</strong>
      <p>Your receipts will appear here after you place an order.</p>
      <a className="button primary" href="#menu" onClick={onBrowse}>Browse pizzas</a>
    </div>}
    {!!orders.length && <ul className="order-history-list">{orders.map(order => <li key={order.orderNumber}>
      <details className="order-receipt">
        <summary>
          <span className="order-summary">
            <time dateTime={order.placedAt}>{dateTime.format(new Date(order.placedAt))}</time>
            <strong>{order.items.slice(0, 2).map(item => item.quantity + ' × ' + item.name).join(', ')}
              {order.items.length > 2 && ' +' + (order.items.length - 2) + ' more'}
            </strong>
          </span>
          <span className="order-summary-total"><strong>{money(order.totalPaise / 100)}</strong><small>View receipt</small></span>
        </summary>
        <div className="order-receipt-body">
          <div className="order-receipt-meta">
            <p className="order-reference">Order {order.orderNumber}</p>
            <small>{order.payment === 'DEMO' ? 'Simulated online payment'
              : order.payment === 'AT_STORE' ? 'Pay at the restaurant' : 'Pay on delivery'}</small>
            {order.destination && <small>
              {order.destination.mode === 'DINE_IN' ? 'Dine-in · ' + order.destination.name : 'Delivery'}<br/>
              {addressLine(order.destination)}
            </small>}
          </div>
          <ul>{order.items.map((item, index) => <li key={index}>
            <span><strong>{item.quantity} × {item.name}</strong><small>{item.description}</small></span>
            <strong>{money(item.quantity * item.unitPaise / 100)}</strong>
          </li>)}</ul>
          <dl className="totals">
            <div><dt>Subtotal</dt><dd>{money(order.subtotalPaise / 100)}</dd></div>
            <div><dt>Tax</dt><dd>{money(order.taxPaise / 100)}</dd></div>
            <div className="grand-total"><dt>Total</dt><dd>{money(order.totalPaise / 100)}</dd></div>
          </dl>
        </div>
      </details>
    </li>)}</ul>}
    {!busy && (next !== null || error) && <button className="button secondary" type="button"
      onClick={() => {
        setBusy(true)
        setError('')
        load(next ?? undefined)
      }}>{error ? 'Try again' : 'Load more orders'}</button>}
  </section>
}
