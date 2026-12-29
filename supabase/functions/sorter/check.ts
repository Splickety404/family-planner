// Checks what the sorter sends before anything is saved. No network or database here.
import { finalize, type Line, type Raw } from '../_shared/receipts.ts'

export type Saved = { store: string; total: number | null; lines: Line[]; sorted_at: string | null }
export type Sent = { id?: unknown; receipt?: Raw; categories?: unknown; question?: unknown; purchases?: unknown }
const DAY = /^\d{4}-\d{2}-\d{2}$/

/** The new values for a receipt, or a reason to refuse. Suggestions never replace a choice someone made. */
export function accept(saved: Saved, sent: Sent, allowed: Set<string>): { row: { lines: Line[]; question: string; store?: string; ref?: string; bought_on?: string; total?: number } } | { error: string } {
  if (saved.sorted_at) return { error: 'This receipt is already sorted.' }
  const question = typeof sent.question === 'string' ? sent.question.slice(0, 300) : ''
  let lines = saved.lines, extra = {}
  if (sent.receipt) {
    const r = sent.receipt
    if (saved.total !== null) return { error: 'This receipt has already been read.' }
    if (typeof r.store !== 'string' || !r.store || typeof r.ref !== 'string' || !DAY.test(r.bought_on) || !Array.isArray(r.lines) || r.lines.some((l) => typeof l?.name !== 'string' || !l.name)) return { error: 'The store, number, date or items are missing.' }
    const sum = r.lines.reduce((s, l) => s + l.price, 0) + r.tax - (r.discount ?? 0)
    if (sum !== r.total) return { error: `Items plus tax minus discount come to ${sum}, but the total is ${r.total}.` }
    try { lines = finalize(r) } catch (e) { return { error: (e as Error).message } }
    extra = { store: r.store.slice(0, 60), ref: r.ref.slice(0, 60), bought_on: r.bought_on, total: r.total }
  }
  if (sent.categories !== undefined) {
    const c = sent.categories
    if (!Array.isArray(c) || c.length !== lines.length) return { error: `Send one category for each of the ${lines.length} items, or null.` }
    if (c.some((x) => x !== null && !allowed.has(x))) return { error: 'One of the categories doesn’t exist.' }
    lines = lines.map((l, i) => ({ ...l, item_id: l.item_id ?? c[i] }))
  }
  return { row: { lines, question, ...extra } }
}

const ID = /^[0-9a-f-]{36}$/i
/** Suggested categories for purchases, or a reason to refuse. Ones it wasn't sure about are left out. */
export function suggestions(sent: unknown, allowed: Set<string>): { id: string; category: string }[] | { error: string } {
  if (!Array.isArray(sent) || sent.length > 200) return { error: 'Send a list of up to 200 purchases.' }
  if (sent.some((p) => !ID.test(String(p?.id)))) return { error: 'A purchase is missing its id.' }
  const sure = sent.filter((p) => p.category !== null && p.category !== undefined)
  return sure.some((p) => !allowed.has(p.category)) ? { error: 'One of the categories doesn’t exist.' } : sure.map((p) => ({ id: p.id, category: p.category }))
}
