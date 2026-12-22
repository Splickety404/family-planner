// Reads EveryDollar's transaction files, and a simple plan file. Nothing leaves the device here.
import { cents, merchantKey } from './budget.ts'
import { idFrom } from './changes.ts'
import type { Group, Item, Plan, Rows, Tx } from './types.ts'

export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [[]]
  let cell = '', quoted = false
  const s = text.replace(/^\uFEFF/, '')
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (quoted) { if (c !== '"') cell += c; else if (s[i + 1] === '"') { cell += c; i++ } else quoted = false }
    else if (c === '"') quoted = true
    else if (c === ',') { rows.at(-1)!.push(cell); cell = '' }
    else if (c === '\n') { rows.at(-1)!.push(cell); cell = ''; rows.push([]) }
    else if (c !== '\r') cell += c
  }
  rows.at(-1)!.push(cell)
  const [head, ...body] = rows
  return body.filter((r) => r.some((x) => x.trim())).map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? '').trim()])))
}

export type Entry = { id: string; group: string; item: string; income: boolean; carries: boolean; month: string; date: string; merchant: string; amount: number; account: string; note: string; repeat: boolean }
export type PlanEntry = { group: string; item: string; planned: number; carries: boolean; balance: number }
export type FileResult = { name: string; entries: Entry[]; plan: PlanEntry[]; problem?: string }

const has = (row: Record<string, string> | undefined, ...names: string[]) => !!row && names.every((n) => n in row)

export function readFile(name: string, text: string, household: string): FileResult {
  const rows = parseCsv(text), out: FileResult = { name, entries: [], plan: [] }
  if (has(rows[0], 'Group', 'Item', 'Planned')) {
    for (const [i, r] of rows.entries()) {
      const planned = cents(r.Planned), balance = cents(r.Balance || '0')
      if (!r.Group || !r.Item || planned === null || planned < 0 || balance === null) return { ...out, plan: [], problem: `Row ${i + 2} has an amount or name that can’t be read.` }
      out.plan.push({ group: r.Group, item: r.Item, planned, carries: /^(yes|true|1)$/i.test(r['Carries over'] ?? ''), balance })
    }
    return out
  }
  if (!has(rows[0], 'Group', 'Item', 'Type', 'Date', 'Merchant', 'Amount')) return { ...out, problem: 'This isn’t a file the budget can read.' }
  const named = /(?:^|\D)(\d{2})-(\d{4})(?:\D|$)/.exec(name), seen = new Map<string, number>(), exact = new Set<string>()
  for (const [i, r] of rows.entries()) {
    const d = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(r.Date), amount = cents(r.Amount)
    if (!d || amount === null || !r.Group || !r.Item) return { ...out, entries: [], problem: `Row ${i + 2} has a date, name or amount that can’t be read.` }
    const date = `${d[3]}-${d[1].padStart(2, '0')}-${d[2].padStart(2, '0')}`
    // EveryDollar files a purchase under a budget month that can differ from its date, so the file's name decides.
    const month = named ? `${named[2]}-${named[1]}-01` : date.slice(0, 8) + '01'
    const merchant = (r.Merchant || 'Unnamed').slice(0, 200), key = [household, month, date, merchantKey(merchant), amount].join('|'), nth = seen.get(key) ?? 0
    const same = [key, r.Item, r.Account].join('|')
    seen.set(key, nth + 1)
    // The same file read twice gives the same ids, so nothing is added twice.
    out.entries.push({ id: idFrom(key + '|' + nth), group: r.Group, item: r.Item, income: r.Type === 'income', carries: r.Type === 'fund', month, date, merchant, amount, account: r.Account ?? '', note: r.Note ?? '', repeat: exact.has(same) })
    exact.add(same)
  }
  return out
}

export const nameKey = (group: string, item: string) => group.trim().toLowerCase() + '|' + item.trim().toLowerCase()

/** Finds or makes the groups and categories that some entries need. */
function places(rows: Rows, household: string, needed: { group: string; item: string; income: boolean; carries: boolean; opening?: number }[]) {
  const groups: Group[] = [], items: Item[] = [], ids = new Map<string, Item>()
  for (const n of needed) {
    const key = nameKey(n.group, n.item), known = [...rows.budget_groups, ...groups]
    if (ids.has(key)) continue
    let g = known.find((x) => x.name.toLowerCase() === n.group.trim().toLowerCase())
    if (!g) groups.push(g = { id: idFrom(household + '|group|' + n.group.trim().toLowerCase()), household_id: household, name: n.group.trim().slice(0, 60), income: n.income, position: Math.max(-1, ...known.map((x) => x.position)) + 1 })
    let it = rows.budget_items.find((x) => x.group_id === g.id && x.name.toLowerCase() === n.item.trim().toLowerCase())
    if (!it) items.push(it = { id: idFrom(household + '|item|' + key), household_id: household, group_id: g.id, name: n.item.trim().slice(0, 80), carries: n.carries, opening: n.opening ?? 0, hidden: false, position: Math.max(-1, ...[...rows.budget_items, ...items].filter((x) => x.group_id === g.id).map((x) => x.position)) + 1 })
    ids.set(key, it)
  }
  return { groups, items, ids }
}

export function importRows(rows: Rows, household: string, entries: Entry[]) {
  // The newest file decides whether a category carries over.
  const newest = new Map<string, Entry>()
  for (const e of entries) { const k = nameKey(e.group, e.item), old = newest.get(k); if (!old || e.month > old.month) newest.set(k, e) }
  const { groups, items, ids } = places(rows, household, [...newest.values()]), have = new Set(rows.transactions.map((t) => t.id))
  const transactions: Tx[] = entries.filter((e) => !have.has(e.id)).map((e) => ({
    id: e.id, household_id: household, item_id: ids.get(nameKey(e.group, e.item))!.id, month: e.month, date: e.date, merchant: e.merchant, amount: e.amount, account: e.account, note: e.note, transfer: false, split_id: null, source: 'everydollar',
  }))
  return { groups, items, transactions }
}

/** A plan file sets the month's plan and carry-over choices, and starting balances if it's the first month. */
export function planRows(rows: Rows, household: string, month: string, first: boolean, plan: PlanEntry[]) {
  const { groups, items, ids } = places(rows, household, plan.map((p) => ({ ...p, income: p.group.trim().toLowerCase() === 'income', opening: first ? p.balance : 0 })))
  const made = new Set(items.map((i) => i.id)), keep = new Set([...ids.values()].map((i) => i.id)), plans: Plan[] = [], changes: { id: string; row: Partial<Item> }[] = [], planned: { item: Item; amount: number }[] = []
  for (const p of plan) {
    const item = ids.get(nameKey(p.group, p.item))!, old = rows.budget_plans.find((x) => x.item_id === item.id && x.month === month)
    if (!made.has(item.id)) changes.push({ id: item.id, row: { carries: p.carries, hidden: false, ...(first && { opening: p.balance }) } })
    if (old) planned.push({ item, amount: p.planned })
    else plans.push({ id: idFrom(item.id + month), household_id: household, item_id: item.id, month, amount: p.planned })
  }
  return { groups, items, plans, planned, changes, extra: rows.budget_items.filter((i) => !i.hidden && !keep.has(i.id)) }
}
