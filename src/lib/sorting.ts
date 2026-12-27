// Matches receipts to purchases and works out the split. No screens, no network.
import { addDays } from './dates.ts'
import { monthOf } from './budget.ts'
import { del, newId, put, set } from './changes.ts'
import type { Op, Receipt, ReceiptLine, Rows, Tx } from './types.ts'

const key = (store: string, l: { name: string; code: string }) => `${store}|${l.code || l.name}`.toLowerCase()

/** What was chosen the last time each thing was bought. */
export function remembered(rows: Rows): Map<string, string> {
  const open = new Set(rows.budget_items.filter((i) => !i.hidden).map((i) => i.id)), out = new Map<string, string>()
  for (const r of rows.receipts.filter((r) => r.sorted_at).sort((a, b) => a.sorted_at!.localeCompare(b.sorted_at!))) for (const l of r.lines) if (l.item_id && open.has(l.item_id)) out.set(key(r.store, l), l.item_id)
  return out
}
export const withMemory = (rows: Rows, r: Receipt): ReceiptLine[] => { const m = remembered(rows); return r.lines.map((l) => ({ ...l, item_id: l.item_id ?? m.get(key(r.store, l)) ?? null })) }

/** Purchases at this store around the receipt's date that haven't been matched to a receipt. */
export const nearby = (rows: Rows, r: Receipt): Tx[] => !r.bought_on ? [] : rows.transactions
  .filter((t) => t.amount < 0 && !t.transfer && t.source !== 'receipt' && t.merchant.toLowerCase().includes(r.store.toLowerCase()) && t.date >= addDays(r.bought_on!, -1) && t.date <= addDays(r.bought_on!, 14))
  .sort((a, b) => a.date.localeCompare(b.date))

const same = (a: Tx, b: Tx) => a.date === b.date && a.merchant === b.merchant && a.account === b.account && a.month === b.month

/** The purchase on one day that adds up to the receipt exactly. It may already be split into parts. */
export function matchFor(rows: Rows, r: Receipt): Tx[] | null {
  const near = nearby(rows, r), days = near.filter((t, i) => near.findIndex((x) => same(x, t)) === i).map((t) => near.filter((x) => same(x, t)))
  const one = near.find((t) => -t.amount === r.total)
  if (one) return [one]
  for (const day of days) {
    const few = day.slice(0, 14)
    if (-day.reduce((s, t) => s + t.amount, 0) === r.total) return day
    for (let bits = 1; bits < 1 << few.length; bits++) { const some = few.filter((_, i) => bits >> i & 1); if (-some.reduce((s, t) => s + t.amount, 0) === r.total) return some }
  }
  return null
}

export function byCategory(lines: ReceiptLine[]): Map<string, number> {
  const out = new Map<string, number>()
  for (const l of lines) if (l.item_id) out.set(l.item_id, (out.get(l.item_id) ?? 0) + l.amount)
  return out
}

/** Records the split. Every bank charge keeps its own total, even when one order was charged in several parts. */
export function sortReceipt(r: Receipt, lines: ReceiptLine[], picked: Tx[], now = new Date().toISOString()): Op[] {
  const parts = [...byCategory(lines)].filter(([, n]) => n > 0), total = parts.reduce((s, [, n]) => s + n, 0)
  if (lines.some((l) => !l.item_id)) throw new Error('Every item needs a category.')
  if (total !== r.total || (picked.length && -picked.reduce((s, t) => s + t.amount, 0) !== r.total)) throw new Error('The split doesn’t match the total.')
  const ops: Op[] = [set('receipts', r.id, { lines, sorted_at: now, question: '' })]
  const charges = picked.length ? picked.filter((t, i) => picked.findIndex((x) => same(x, t)) === i).map((t) => picked.filter((x) => same(x, t)))
    : r.total ? [[{ id: '', household_id: r.household_id, item_id: null, month: monthOf(r.bought_on!), date: r.bought_on!, merchant: r.store, amount: -r.total!, account: '', note: '', transfer: false, split_id: null, source: 'receipt' } satisfies Tx]] : []
  let at = 0, left = parts[0]?.[1] ?? 0
  for (const charge of charges) {
    let need = -charge.reduce((s, t) => s + t.amount, 0)
    const cut: [string, number][] = []
    while (need > 0) { const take = Math.min(need, left); cut.push([parts[at][0], take]); need -= take; left -= take; if (!left) left = parts[++at]?.[1] ?? 0 }
    const split_id = cut.length > 1 ? charge.find((t) => t.split_id)?.split_id ?? newId() : null, old = charge.filter((t) => t.id)
    cut.forEach(([item_id, amount], i) => {
      const row = { item_id, amount: -amount, split_id, source: 'receipt' }
      ops.push(old[i] ? set('transactions', old[i].id, row) : put('transactions', { ...charge[0], ...row, id: newId() }))
    })
    for (const t of old.slice(cut.length)) ops.push(del('transactions', t.id))
  }
  return ops
}

/** Money back from a store: finds the returned item, so the refund goes to the category it came from. */
export function refundFor(rows: Rows, t: Tx): { line: ReceiptLine; receipt: Receipt } | null {
  if (t.amount <= 0 || t.item_id || t.transfer) return null
  const hits = rows.receipts.filter((r) => r.sorted_at && r.bought_on && r.bought_on <= t.date && t.merchant.toLowerCase().includes(r.store.toLowerCase())).flatMap((r) => r.lines.filter((l) => l.item_id && [l.amount, l.full].includes(t.amount)).map((line) => ({ line, receipt: r })))
  return hits.find((h) => h.line.returned) ?? hits[0] ?? null
}
export const waiting = (rows: Rows) => rows.receipts.filter((r) => !r.sorted_at).sort((a, b) => a.added_at.localeCompare(b.added_at))
