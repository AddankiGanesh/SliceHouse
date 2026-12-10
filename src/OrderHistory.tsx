import { useEffect, useRef, useState } from 'react'
import { money } from './menu'
import { orderHistory } from './orders'
import type { Order } from './orders'

const dateTime = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' })

export default function OrderHistory() {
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
    <h3 id="order-history-title">Order history</h3>
    {busy && <p role="status">Loading orders…</p>}
    {error && <p className="account-error" role="alert">{error}</p>}
    {!busy && !error && !orders.length && <p>You haven’t placed any orders yet.</p>}
    <ul className="order-history-list">{orders.map(order => <li key={order.orderNumber}>
      <details className="order-receipt">
        <summary><span><strong>{dateTime.format(new Date(order.placedAt))}</strong><small>Confirmed</small></span>
          <strong>{money(order.totalPaise / 100)}</strong></summary>
        <div className="order-receipt-body">
          <p className="order-reference">Order {order.orderNumber}</p>
          <ul>{order.items.map((item, index) => <li key={index}>
            <strong>{item.quantity} × {item.name}</strong>
            <small>{item.description}</small>
          </li>)}</ul>
          <dl className="totals">
            <div><dt>Subtotal</dt><dd>{money(order.subtotalPaise / 100)}</dd></div>
            <div><dt>Tax</dt><dd>{money(order.taxPaise / 100)}</dd></div>
            <div className="grand-total"><dt>Total</dt><dd>{money(order.totalPaise / 100)}</dd></div>
          </dl>
          <small>{order.payment === 'DEMO' ? 'Simulated online payment' : 'Pay on delivery'}</small>
        </div>
      </details>
    </li>)}</ul>
    {!busy && (next || error) && <button className="button secondary" type="button"
      onClick={() => {
        setBusy(true)
        setError('')
        load(next ?? undefined)
      }}>{error ? 'Try again' : 'Load more orders'}</button>}
  </section>
}
