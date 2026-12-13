const keyAlgorithm = { name: 'ECDSA', namedCurve: 'P-256' }
let browserKey: Promise<CryptoKeyPair> | undefined

function openKeys(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('slice-house-checkout-device', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('keys')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function loadKey(): Promise<CryptoKeyPair> {
  const candidate = await crypto.subtle.generateKey(keyAlgorithm, false, ['sign', 'verify'])
  const database = await openKeys()
  try {
    return await new Promise<CryptoKeyPair>((resolve, reject) => {
      const transaction = database.transaction('keys', 'readwrite')
      const keys = transaction.objectStore('keys')
      const lookup = keys.get('checkout')
      let key: CryptoKeyPair
      lookup.onsuccess = () => {
        key = lookup.result ?? candidate
        if (!lookup.result) keys.add(candidate, 'checkout')
      }
      transaction.oncomplete = () => resolve(key)
      transaction.onabort = () => reject(transaction.error)
    })
  } finally {
    database.close()
  }
}

function keyForBrowser() {
  browserKey ??= loadKey().catch(() => {
    browserKey = undefined
    throw new Error('Could not verify this browser. Allow site storage and sign in again to place an order.')
  })
  return browserKey
}

function base64(bytes: ArrayBuffer) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
}

export async function checkoutLoginHeaders(): Promise<Record<string, string>> {
  try {
    const key = await keyForBrowser()
    return { 'X-Checkout-Device-Key': base64(await crypto.subtle.exportKey('spki', key.publicKey)) }
  } catch {
    // Account access can continue when browser storage is unavailable. Checkout still requires a key.
    return {}
  }
}

export async function checkoutProof(challenge: string): Promise<Record<string, string>> {
  const key = await keyForBrowser()
  const message = new TextEncoder().encode('slicehouse-checkout:' + challenge)
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key.privateKey, message)
  return { 'X-Checkout-Challenge': challenge, 'X-Checkout-Proof': base64(signature) }
}
