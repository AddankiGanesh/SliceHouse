type PaymentResult = {
  razorpay_order_id: string
  razorpay_payment_id: string
  razorpay_signature: string
}

export type RazorpayMode = 'test' | 'live'

export type PaymentInstructions = {
  pendingOrder: string
  keyId: string
  razorpayOrderId: string
  amount: number
  currency: string
  razorpayMode: RazorpayMode
}

type CheckoutOptions = {
  key: string
  order_id: string
  amount: number
  currency: string
  name: string
  description: string
  prefill: { email: string }
  handler: (result: PaymentResult) => void
  modal: { ondismiss: () => void }
}

type CheckoutConstructor = new (options: CheckoutOptions) => { open: () => void }
type RazorpayWindow = Window & { Razorpay?: CheckoutConstructor }
let scriptLoad: Promise<CheckoutConstructor> | undefined

function loadCheckout() {
  const razorpay = window as RazorpayWindow
  if (razorpay.Razorpay) return Promise.resolve(razorpay.Razorpay)
  scriptLoad ??= new Promise<CheckoutConstructor>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://checkout.razorpay.com/v1/checkout.js'
    const fail = () => {
      window.clearTimeout(timeout)
      script.remove()
      reject(new Error('Razorpay checkout could not load. Try again to continue your existing checkout.'))
    }
    const timeout = window.setTimeout(fail, 15_000)
    script.onload = () => {
      window.clearTimeout(timeout)
      if (razorpay.Razorpay) resolve(razorpay.Razorpay)
      else fail()
    }
    script.onerror = fail
    document.head.append(script)
  }).catch(error => {
    scriptLoad = undefined
    throw error
  })
  return scriptLoad
}

export async function payWithRazorpay(order: PaymentInstructions, email: string,
  popup: (opened: boolean) => void): Promise<PaymentResult> {
  const Checkout = await loadCheckout()
  popup(true)
  try {
    return await new Promise<PaymentResult>((resolve, reject) => {
      new Checkout({
        key: order.keyId,
        order_id: order.razorpayOrderId,
        amount: order.amount,
        currency: order.currency,
        name: 'Slice House',
        description: order.razorpayMode === 'live' ? 'Slice House order' : 'Test order',
        prefill: { email },
        handler: resolve,
        modal: { ondismiss: () => reject(new Error('Checkout closed. Select Pay online again to check or resume this payment.')) },
      }).open()
    })
  } finally {
    popup(false)
  }
}
