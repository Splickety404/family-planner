// Works out what a bank check should add, change or remove. No network or database here. Amounts are whole cents.

export type Incoming = { account_id: string; remote_id: string; pending: boolean; amount: number; day: string; merchant: string; bank_text: string }
export type Seen = Incoming & { tx_id: string; missing_since: string | null }
export type Tx = { id: string; item_id: string | null; date: string; merchant: string; amount: number; account: string; transfer: boolean; split_id: string | null; source: string; pending: boolean }
export type Added = Tx & { month: string; bank_text: string }
export type Steps = { add: Added[]; change: { id: string; set: Partial<Tx> & { bank_text?: string } }[]; remove: string[]; seen: Seen[]; forget: { account_id: string; remote_id: string }[] }

const DAY = 864e5
const apart = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY)

/** "-33293.43" becomes -3329343, without rounding surprises. Null when it isn't an amount. */
export function cents(text: unknown): number | null {
  const m = /^([+-]?)(\d{0,7})(?:\.(\d*))?$/.exec(String(text).trim())
  if (!m || (!m[2] && !m[3]) || /[^0]/.test((m[3] ?? '').slice(2))) return null
  return (m[1] === '-' ? -1 : 1) * (+m[2] * 100 + +(m[3] ?? '').slice(0, 2).padEnd(2, '0')) + 0
}

/** The day in the household's time zone. Banks that give only a date send midnight UTC, which is already the right day. */
export const dayOf = (seconds: number, zone: string) => {
  const d = new Date(seconds * 1000)
  return seconds % 86400 === 0 ? d.toISOString().slice(0, 10) : d.toLocaleDateString('en-CA', { timeZone: zone })
}

/** The store's name without card-machine clutter. */
export function storeName(payee: unknown, description: unknown): string {
  const tidy = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim(), p = tidy(payee), full = tidy(description)
  let name = p.length > 1 ? p : full.replace(/^(?:SQ|TST|PY|SP|PP|PAYPAL)\s?\*\s?/i, '').replace(/\s*#?\s?\d{3,}.*$/, '').trim() || full
  if (name === name.toUpperCase()) name = name.toLowerCase().replace(/(^|[\s\-/&.(])([a-z])/g, (_, a, b) => a + b.toUpperCase())
  return name.slice(0, 200) || 'Bank transaction'
}

type Raw = { id?: unknown; posted?: unknown; transacted_at?: unknown; amount?: unknown; description?: unknown; payee?: unknown; memo?: unknown; pending?: unknown }
export function read(raw: Raw, account_id: string, zone: string, today: string): Incoming | null {
  const amount = cents(raw.amount), at = [raw.transacted_at, raw.posted].map(Number).find((n) => n > 0)
  if (!raw.id || !amount) return null
  const words = [raw.description, raw.memo].map((s) => String(s ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean)
  return { account_id, remote_id: String(raw.id), pending: raw.pending === true || !(Number(raw.posted) > 0), amount, day: at ? dayOf(at, zone) : today, merchant: storeName(raw.payee, raw.description), bank_text: [...new Set(words)].join(' / ').slice(0, 300) }
}

const words = (s: string) => new Set(s.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 2 && !['the', 'inc', 'llc', 'com', 'www', 'pos', 'store', 'purchase', 'payment', 'pending'].includes(w)))
const alike = (a: string, b: string) => { const x = words(a); return [...words(b)].some((w) => x.has(w)) }
const near = <T>(list: T[], score: (x: T) => number) => list.map((x) => [score(x), x] as const).filter(([n]) => n >= 0).sort((a, b) => a[0] - b[0])[0]?.[1]

// Paying a card or moving savings. Words alone are enough only for money arriving on a card.
const MOVED = /\b(payment|pymt|pmt|autopay|transfer|xfer|trnsfr|e-?pay(ment)?|directpay|credit c(a)?rd|thank you)\b/i
const PAID = /payment.{0,12}thank you|\bautopay\b.*\bpayment|\binternet payment\b|\bdirectpay\b|^(online |mobile |electronic )?payment( received)?$/i

/**
 * `incoming` is everything the bank lists now, for the accounts in `complete` that answered in full.
 * A pending charge that disappears waits three days for its finished version before it's removed.
 */
export function plan(incoming: Incoming[], seen: Seen[], txs: Tx[], o: { complete: Set<string>; cards: Set<string>; names: Map<string, string>; starts: string; today: string; newId: () => string }): Steps {
  const out: Steps = { add: [], change: [], remove: [], seen: [], forget: [] }
  const key = (x: { account_id: string; remote_id: string }) => x.account_id + '|' + x.remote_id
  const now = new Map(incoming.map((x) => [key(x), x])), known = new Map(seen.map((s) => [key(s), s]))
  const live = new Map(txs.map((t) => [t.id, { ...t }])), family = (id: string) => { const t = live.get(id); return !t ? [] : t.split_id ? [...live.values()].filter((x) => x.split_id === t.split_id) : [t] }
  const change = (id: string, set: Partial<Tx> & { bank_text?: string }) => {
    const old = out.change.find((c) => c.id === id)
    if (old) Object.assign(old.set, set); else out.change.push({ id, set: { ...set } })
    Object.assign(live.get(id)!, set)
  }

  /** The finished version of a charge we already have. */
  const settle = (s: Seen, x: Incoming) => {
    const parts = family(s.tx_id), diff = x.amount - s.amount
    if (parts.length) {
      for (const p of parts) change(p.id, { pending: x.pending, bank_text: x.bank_text, ...(p.merchant === s.merchant && { merchant: x.merchant }) })
      if (diff) { const big = [...parts].sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))[0]; change(big.id, { amount: big.amount + diff }) }
    }
    if (key(s) !== key(x)) out.forget.push({ account_id: s.account_id, remote_id: s.remote_id })
    known.delete(key(s)); out.seen.push({ ...x, day: s.day, tx_id: s.tx_id, missing_since: null })
  }

  const fresh: Incoming[] = []
  for (const x of now.values()) {
    const s = known.get(key(x))
    if (!s) fresh.push(x)
    else if (s.pending !== x.pending || s.amount !== x.amount) { if (s.pending || !x.pending) settle(s, x) }
    else if (s.missing_since) out.seen.push({ ...s, missing_since: null })
  }
  // Finished charges first, so they claim their pending versions before anything else is considered.
  fresh.sort((a, b) => +a.pending - +b.pending || a.day.localeCompare(b.day))
  const linked = new Set([...seen.map((s) => s.tx_id)].flatMap((id) => family(id).map((t) => t.id)))
  for (const x of fresh) {
    const gone = [...known.values()].filter((s) => s.account_id === x.account_id && !now.has(key(s)) && Math.sign(s.amount) === Math.sign(x.amount))
    // The bank gave the same charge a new number, as it can after signing in again.
    const same = gone.find((s) => s.pending === x.pending && s.amount === x.amount && s.day === x.day && s.bank_text === x.bank_text)
    const held = !x.pending ? near(gone.filter((s) => s.pending), (s) => {
      const days = apart(s.day, x.day), more = Math.abs(x.amount) - Math.abs(s.amount), close = alike(s.merchant + ' ' + s.bank_text, x.merchant + ' ' + x.bank_text)
      if (days < -2 || days > 12) return -1
      if (!more) return Math.abs(days) + (close ? 0 : 20)
      return close && more > 0 && more <= Math.abs(s.amount) * 0.4 ? 100 + Math.abs(days) : -1 // a tip was added
    }) : undefined
    if (same || held) { settle((same ?? held)!, x); continue }
    if (x.day < o.starts) continue

    // Someone already typed it in, or a receipt added it.
    const groups = new Map<string, Tx[]>()
    for (const t of live.values()) if (t.source !== 'bank' && !linked.has(t.id)) groups.set(t.split_id ?? t.id, [...groups.get(t.split_id ?? t.id) ?? [], t])
    const name = o.names.get(x.account_id) ?? ''
    const typed = [...groups.values()].filter((g) => g.reduce((s, t) => s + t.amount, 0) === x.amount && (!g[0].account || g[0].account === name) && apart(g[0].date, x.day) >= -2 && apart(g[0].date, x.day) <= 7)
    const mine = near(typed.filter((g) => alike(g[0].merchant, x.merchant + ' ' + x.bank_text)), (g) => Math.abs(apart(g[0].date, x.day))) ?? (typed.length === 1 && fresh.filter((f) => f.amount === x.amount).length === 1 ? typed[0] : undefined)
    if (mine) {
      for (const t of mine) { linked.add(t.id); change(t.id, { account: name, bank_text: x.bank_text, pending: x.pending }) }
      out.seen.push({ ...x, tx_id: mine[0].id, missing_since: null, merchant: x.merchant }); continue
    }
    const t: Added = { id: o.newId(), item_id: null, month: x.day.slice(0, 7) + '-01', date: x.day, merchant: x.merchant, amount: x.amount, account: name, transfer: false, split_id: null, source: 'bank', pending: x.pending, bank_text: x.bank_text }
    out.add.push(t); live.set(t.id, t); linked.add(t.id); out.seen.push({ ...x, tx_id: t.id, missing_since: null })
  }

  for (const s of known.values()) {
    if (!s.pending || now.has(key(s)) || !o.complete.has(s.account_id)) continue
    if (!s.missing_since) out.seen.push({ ...s, missing_since: o.today })
    else if (apart(s.missing_since, o.today) >= 3) {
      // Typed-in and receipt purchases stay: a person put them there.
      const parts = family(s.tx_id)
      for (const p of parts) if (p.source === 'bank') { out.remove.push(p.id); live.delete(p.id) } else change(p.id, { pending: false })
      out.forget.push({ account_id: s.account_id, remote_id: s.remote_id })
    }
  }

  // Money between the household's own accounts, never something a person has already filed.
  const text = new Map<string, Seen>()
  for (const s of [...seen, ...out.seen]) text.set(s.tx_id, s)
  const free = [...live.values()].filter((t) => text.has(t.id) && !t.item_id && !t.transfer && !t.split_id && t.source === 'bank'), used = new Set<string>()
  const says = (t: Tx) => MOVED.test(t.merchant + ' ' + text.get(t.id)!.bank_text), at = (t: Tx) => text.get(t.id)!.account_id
  const mark = (t: Tx) => { used.add(t.id); const a = out.add.find((x) => x.id === t.id); if (a) { a.transfer = true; t.transfer = true } else change(t.id, { transfer: true }) }
  for (const t of free.filter((x) => x.amount < 0).sort((a, b) => a.date.localeCompare(b.date))) {
    const other = near(free.filter((x) => x.amount === -t.amount && at(x) !== at(t) && !used.has(x.id) && (says(x) || says(t))), (x) => { const d = Math.abs(apart(t.date, x.date)); return d <= 6 ? d : -1 })
    if (other) { mark(t); mark(other) }
  }
  for (const t of free) if (!used.has(t.id) && t.amount > 0 && o.cards.has(at(t)) && [t.merchant, ...text.get(t.id)!.bank_text.split(' / ')].some((w) => PAID.test(w))) mark(t)
  return out
}

/** Not real answers: SimpleFIN was up but too slow, or didn't respond to anything at all. */
export const SLOW = -1, UNREACHED = -2
/** Names the accounts that were too slow when the others were checked. */
export const lateText = (names: string[]) => names.length ? `SimpleFIN took too long with ${names.slice(0, 6).join(', ')}. Your other accounts were checked.` : null
/** SimpleFIN's messages, in words that say what to do. */
export function explain(status: number, when = '', body?: unknown): string {
  // Its own words, when it sends any, say more than the code does.
  const own = problems((body as { errlist?: unknown } | null)?.errlist, new Map())
  if (status === 402) return `SimpleFIN refused the check${when && ' on ' + when} and gave “payment required” as the reason.${own ? ` It said: ${own}` : ''} If your SimpleFIN account looks fine, tap Check now.`
  if (status === 403) return 'SimpleFIN no longer accepts this connection. Disconnect it here, then connect again with a new setup token.'
  const at = when && ` on ${when}`
  if (status === SLOW) return `SimpleFIN is up, but took too long with every one of your accounts${at}. The next check will try again.`
  if (status === UNREACHED) return `The planner’s server couldn’t get through to SimpleFIN at all${at}. The next check will try again.`
  return (status ? status === 503 ? `SimpleFIN was temporarily unavailable${at} (503).` : `SimpleFIN had a problem${at} (${status}).` : `SimpleFIN couldn’t be reached${at}, even on a second try.`) + `${own ? ` It said: ${own}` : ''} The next check will try again.`
}
export function problems(errlist: unknown, banks: Map<string, string>): string | null {
  const list = (Array.isArray(errlist) ? errlist : []).filter((e) => e && !String(e.code ?? '').startsWith('gen.api')).map((e) => {
    const bank = banks.get(String(e.conn_id ?? '')) ?? banks.get(String(e.account_id ?? ''))
    return String(e.code) === 'con.auth' ? `${bank || 'One bank'} needs you to sign in again at SimpleFIN.` : String(e.msg ?? 'A bank couldn’t be read.').replace(/[<>\u0000-\u001f]/g, '').slice(0, 200)
  })
  return list.length ? [...new Set(list)].slice(0, 4).join(' ') : null
}

/** Only SimpleFIN's own secure addresses are ever contacted. */
export function trusted(text: string): URL | null {
  try { const u = new URL(text.trim()); return u.protocol === 'https:' && !u.port && /(^|\.)simplefin\.org$/.test(u.hostname) ? u : null } catch { return null }
}
export const fromToken = (token: string): URL | null => { try { return trusted(atob(token.replace(/\s+/g, ''))) } catch { return null } }
