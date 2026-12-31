// Talks to SimpleFIN. If the whole answer is stuck, asks for each account by itself, so one slow bank can't hold up the rest.
import { SLOW, trusted, UNREACHED } from './plan.ts'

export type Account = { id?: unknown; name?: unknown; conn_id?: unknown; currency?: unknown; balance?: unknown; 'balance-date'?: unknown; transactions?: unknown }
export type Answer = { errlist?: unknown; connections?: { conn_id?: unknown; name?: unknown; org_name?: unknown }[]; accounts?: Account[]; /** Accounts that didn't answer in time. */ late?: string[] }
export type Refusal = { status: number; body?: unknown }
type Get = typeof fetch
// Supabase stops waiting at 150 seconds, so both rounds together stay well under that.
const TIMES = { all: 45000, each: 50000, info: 10000, again: 3000 }

async function request(address: URL, query: [string, string][], ms: number, again: number, get: Get): Promise<Answer | Refusal> {
  const u = new URL(address), auth = btoa(decodeURIComponent(u.username) + ':' + decodeURIComponent(u.password))
  u.username = u.password = ''
  const stop = AbortSignal.timeout(ms), where = `${u.href.replace(/\/$/, '')}/accounts?${new URLSearchParams([['version', '2'], ...query])}`
  for (let second = false; ; second = true) {
    try {
      const r = await get(where, { headers: { authorization: 'Basic ' + auth }, signal: stop }), text = await r.text()
      let body = null
      try { body = JSON.parse(text) } catch { /* not every refusal comes with details */ }
      return !r.ok ? { status: r.status, body } : body ?? { status: 502 }
    } catch (e) {
      if (stop.aborted) return { status: SLOW }
      // Only the kind of error is logged, because its text can hold the private address.
      console.error('SimpleFIN could not be reached:', e instanceof Error ? e.name : 'unknown')
      if (second) return { status: 0 }
      await new Promise((ok) => setTimeout(ok, again))
    }
  }
}

/** `accounts` are SimpleFIN's own ids for the accounts in use. */
export async function ask(address: string, query: Record<string, string>, accounts: string[], get: Get = fetch, times = TIMES): Promise<Answer | Refusal> {
  const u = trusted(address)
  if (!u) return { status: 403 }
  const asked = Object.entries(query), whole = await request(u, asked, times.all, times.again, get)
  if (!('status' in whole) || whole.status !== SLOW) return whole
  const ids = [...new Set(accounts)]
  const [up, ...parts] = await Promise.all([
    get(`${u.origin}/simplefin/info`, { signal: AbortSignal.timeout(times.info) }).then((r) => r.text()).then(() => true, () => false),
    ...ids.map((id) => request(u, [...asked, ['account', id]], times.each, times.again, get)),
  ])
  const good = parts.flatMap((p) => 'status' in p ? [] : [p]), refused = parts.flatMap((p) => 'status' in p ? [p] : [])
  console.error(`SimpleFIN was slow. Reachable: ${up}. Accounts that answered: ${good.length} of ${ids.length}`)
  if (!good.length) return refused.find((p) => p.status > 0) ?? { status: up ? SLOW : UNREACHED }
  const once = <T>(list: T[], key: (x: T) => string) => [...new Map(list.map((x) => [key(x), x])).values()]
  return {
    accounts: once(good.flatMap((g) => g.accounts ?? []), (a) => `${a.conn_id ?? ''}|${a.id}`), connections: once(good.flatMap((g) => g.connections ?? []), (c) => String(c.conn_id)),
    errlist: once(good.flatMap((g) => Array.isArray(g.errlist) ? g.errlist : []), (e) => JSON.stringify(e)), late: ids.filter((_, i) => 'status' in parts[i]),
  }
}
