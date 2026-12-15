// Shared by the server programs: the robot's Google sign-in, and checking who is asking.
import { createRemoteJWKSet, jwtVerify } from 'npm:jose@6.1.0'

declare const Deno: { env: { get(k: string): string | undefined } }

export class GoogleError extends Error { constructor(public status: number, public where: string) { super(`${where} ${status}`) } }
export type Robot = { client_email: string; private_key: string }

/** The robot's key, from the GOOGLE_SERVICE_ACCOUNT secret. It never leaves the server. */
export const robot = (): Robot | null => { try { const r = JSON.parse(Deno.env.get('GOOGLE_SERVICE_ACCOUNT') ?? 'null'); return r?.private_key ? r : null } catch { return null } }

export async function googleToken(r: Robot, scope: string) {
  const b64 = (b: ArrayBuffer | string) => btoa(typeof b === 'string' ? b : String.fromCharCode(...new Uint8Array(b))).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')
  const now = Math.floor(Date.now() / 1000)
  const head = b64(JSON.stringify({ alg: 'RS256', typ: 'JWT' })) + '.' + b64(JSON.stringify({ iss: r.client_email, scope, aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }))
  const pem = r.private_key.replace(/-----[^-]+-----|\s/g, ''), der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0))
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'])
  const jwt = head + '.' + b64(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(head)))
  const res = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }) })
  if (!res.ok) throw new GoogleError(401, 'sign-in')
  return (await res.json()).access_token as string
}

/** Calls Google, waiting and trying again when it is busy. */
export async function call(access: string, url: string, init: RequestInit = {}) {
  for (let attempt = 0; ; attempt++) {
    const r = await fetch(url, { ...init, headers: { authorization: 'Bearer ' + access, 'content-type': 'application/json' } })
    if ((r.status === 429 || r.status >= 500 || (r.status === 403 && /rateLimit/i.test(await r.clone().text()))) && attempt < 3) { await new Promise((ok) => setTimeout(ok, 800 * 2 ** attempt)); continue }
    return r
  }
}

const URL_ = Deno.env.get('SUPABASE_URL')!
const keys = createRemoteJWKSet(new URL(`${URL_}/auth/v1/.well-known/jwks.json`))
/** The signed-in person making the request, or null. */
export async function signedIn(req: Request): Promise<string | null> {
  try {
    const { payload } = await jwtVerify((req.headers.get('authorization') ?? '').replace(/^Bearer /, ''), keys, { issuer: `${URL_}/auth/v1`, audience: 'authenticated' })
    return payload.sub ?? null
  } catch { return null }
}

export const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info', 'access-control-allow-methods': 'POST, OPTIONS' }
export const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json' } })
