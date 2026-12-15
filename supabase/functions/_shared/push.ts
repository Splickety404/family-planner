// Sends notifications to phones using the Web Push standard (RFC 8291 encryption, RFC 8292 sender keys).
// Uses only the browser crypto built into the server, so it can also be tested on this computer.

export type Keys = { publicKey: string; privateJwk: JsonWebKey }
export type Device = { endpoint: string; p256dh: string; auth: string }

const enc = new TextEncoder()
export const toB64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')
export const fromB64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0))
const join = (...parts: Uint8Array[]) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let i = 0; for (const p of parts) { out.set(p, i); i += p.length } return out }
const hmac = async (key: Uint8Array, data: Uint8Array) => new Uint8Array(await crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), data))

/** A new pair of sender keys. The private half stays on the server. */
export async function makeKeys(): Promise<Keys> {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair
  return { publicKey: toB64u(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))), privateJwk: await crypto.subtle.exportKey('jwk', pair.privateKey) }
}

/** Proves to Apple or Google that the notification comes from this app. */
export async function vapid(endpoint: string, keys: Keys, subject: string, now = Date.now()) {
  const b64json = (o: unknown) => toB64u(enc.encode(JSON.stringify(o)))
  const unsigned = b64json({ typ: 'JWT', alg: 'ES256' }) + '.' + b64json({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject })
  const key = await crypto.subtle.importKey('jwk', { ...keys.privateJwk, key_ops: ['sign'] }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(unsigned)))
  return `vapid t=${unsigned}.${toB64u(sig)}, k=${keys.publicKey}`
}

/** Encrypts a message so only the phone that subscribed can read it. */
export async function encrypt(text: string, device: Device): Promise<Uint8Array> {
  const ua = fromB64u(device.p256dh), auth = fromB64u(device.auth)
  const mine = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']) as CryptoKeyPair
  const as = new Uint8Array(await crypto.subtle.exportKey('raw', mine.publicKey))
  const theirs = await crypto.subtle.importKey('raw', ua, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: theirs }, mine.privateKey, 256))
  const ikm = (await hmac(await hmac(auth, shared), join(enc.encode('WebPush: info\0'), ua, as, new Uint8Array([1])))).slice(0, 32)
  const salt = crypto.getRandomValues(new Uint8Array(16)), prk = await hmac(salt, ikm)
  const cek = (await hmac(prk, enc.encode('Content-Encoding: aes128gcm\0\x01'))).slice(0, 16)
  const nonce = (await hmac(prk, enc.encode('Content-Encoding: nonce\0\x01'))).slice(0, 12)
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt'])
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, join(enc.encode(text), new Uint8Array([2]))))
  return join(salt, new Uint8Array([0, 0, 16, 0]), new Uint8Array([as.length]), as, sealed)
}

/** Sends one notification. 404 or 410 means the phone no longer wants them. */
export async function push(device: Device, message: unknown, keys: Keys, subject: string): Promise<number> {
  const r = await fetch(device.endpoint, {
    method: 'POST',
    headers: { authorization: await vapid(device.endpoint, keys, subject), 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: '3600', urgency: 'high' },
    body: await encrypt(JSON.stringify(message), device),
  })
  return r.status
}
