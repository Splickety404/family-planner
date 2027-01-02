// The budget's arithmetic. All amounts are whole cents; months are written as their first day.
import { del, idFrom, put, set } from './changes.ts'
import type { Item, Op, Plan, Rows, Tx } from './types.ts'

export const monthOf = (day: string) => day.slice(0, 7) + '-01'
export const addMonths = (month: string, n: number) => {
  const at = +month.slice(0, 4) * 12 + +month.slice(5, 7) - 1 + n
  return `${Math.floor(at / 12)}-${String((at % 12) + 1).padStart(2, '0')}-01`
}
export const money = (cents: number) => (cents < 0 ? '-' : '') + '$' + (Math.abs(cents) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
/** "1,234.5" becomes 123450. Null when it isn't an amount. */
export const cents = (text: string): number | null => {
  const m = /^(-?)\$?(\d{1,7})?(?:\.(\d{0,2}))?$/.exec(text.trim().replace(/,/g, ''))
  if (!m || (!m[2] && !m[3])) return null
  return (m[1] ? -1 : 1) * (+(m[2] ?? 0) * 100 + +(m[3] ?? '').padEnd(2, '0')) + 0
}

const SIGNS: Record<string, string> = { '−': '-', '–': '-', '×': '*', x: '*', X: '*', '÷': '/' }
/** Whether something typed is a sum rather than a plain amount. */
export const isSum = (text: string) => /[-+*/−–×÷x]/i.test(text)
/**
 * What a typed planned amount means: "500" sets it, "100/2" works it out, and starting with a sign changes what's planned, like "+2.50" or "/2".
 * Multiplying and dividing come first. Null when it doesn't make sense or goes below zero.
 */
export function typedPlan(text: string, planned: number): number | null {
  const t = text.trim().replace(/^=\s*/, '').replace(/[−–×÷x]/gi, (c) => SIGNS[c]).replace(/\s*([-+*/])\s*/g, '$1'), [first, ...rest] = t.split(/([-+*/])/)
  if (!rest.length) return cents(first)
  const scaled = /[*/]/.test(t) // "x 1.075" is fine, but amounts on their own have two decimals at most
  const read = (s: string) => /^\$?(\d{1,7}(\.\d*)?|\.\d+)$/.test(s.replace(/,/g, '')) && (scaled || cents(s) !== null) ? +s.replace(/[$,]/g, '') : NaN
  let sum = 0, term = first === '' ? planned / 100 : read(first)
  for (let i = 0; i < rest.length; i += 2) {
    const n = read(rest[i + 1])
    if (rest[i] === '*') term *= n
    else if (rest[i] === '/') term /= n
    else { sum += term; term = rest[i] === '-' ? -n : n }
  }
  const to = Math.round(+((sum + term) * 100).toFixed(4))
  return Number.isFinite(to) && to >= 0 && to < 1e9 ? to : null
}

export type Line = {
  item: Item; planned: number; moved: number
  /** Brought in from earlier months. Only categories that carry over have this. */
  carried: number
  spent: number; left: number
}
export type IncomeLine = { item: Item; planned: number; received: number }
export type MonthView = {
  month: string; history: boolean; over: boolean
  income: IncomeLine[]; lines: Line[]
  planned: number; spent: number; received: number
  /** Income the budget uses: the monthly amount for salaries, and what arrived for anything without one. */
  expected: number
  /** Paychecks minus monthly salary amounts, over every finished month up to this one. */
  payGap: number
  /** Overspending in ordinary categories, which comes out of Overflow. */
  overspent: number
  /** Overspending in carry-over categories, which waits for next month unless Overflow covers it. */
  owed: number
  unsorted: Tx[]; overflow: number
}

const add = (map: Map<string, number>, key: string, n: number) => map.set(key, (map.get(key) ?? 0) + n)

/**
 * Overflow = income - plans - Overflow already given out - overspending.
 * Salaries count as a twelfth of the year every month, whatever the paychecks come to, so an income
 * category with a planned amount always counts as that amount. Others, like refunds, count as they arrive.
 * Once a month ends, whatever ordinary categories didn't spend comes back.
 */
export function monthView(rows: Rows, start: string | null | undefined, month: string, today: string): MonthView {
  const history = !start || month < start, over = month < monthOf(today)
  const planned = new Map<string, number>(), moved = new Map<string, number>(), net = new Map<string, number>(), before = new Map<string, number>()
  const tally = (now: Map<string, number>, id: string, m: string, n: number) => {
    if (m === month) add(now, id, n)
    if (!history && m >= start! && m < month) add(before, id, n)
  }
  for (const p of rows.budget_plans) tally(planned, p.item_id, p.month, p.amount)
  for (const p of rows.budget_moves) tally(moved, p.item_id, p.month, p.amount)
  for (const t of rows.transactions) if (!t.transfer && t.item_id) tally(net, t.item_id, t.month, t.amount)
  const unsorted = rows.transactions.filter((t) => t.month === month && !t.transfer && !t.item_id)

  const isIncome = new Set(rows.budget_groups.filter((g) => g.income).map((g) => g.id)), income: IncomeLine[] = [], lines: Line[] = []
  for (const item of rows.budget_items) {
    const p = planned.get(item.id) ?? 0, n = net.get(item.id) ?? 0
    if (isIncome.has(item.group_id)) { income.push({ item, planned: p, received: n }); continue }
    const mv = moved.get(item.id) ?? 0, carried = item.carries && !history ? item.opening + (before.get(item.id) ?? 0) : 0
    lines.push({ item, planned: p, moved: mv, carried, spent: 0 - n, left: carried + p + mv + n })
  }
  const sum = <T>(list: T[], f: (x: T) => number) => list.reduce((s, x) => s + f(x), 0)
  const plain = lines.filter((l) => !l.item.carries), received = sum(income, (i) => i.received)
  const expected = sum(income, (i) => i.planned > 0 ? i.planned : i.received)
  const pay = new Map<string, number>(), closed = (m: string) => !history && m >= start! && m <= month && m < monthOf(today)
  for (const p of rows.budget_plans) if (p.amount > 0 && closed(p.month) && income.some((i) => i.item.id === p.item_id)) pay.set(p.item_id + p.month, -p.amount)
  for (const t of rows.transactions) if (!t.transfer && t.item_id && pay.has(t.item_id + t.month)) add(pay, t.item_id + t.month, t.amount)
  const overspent = sum(plain, (l) => Math.max(0, -l.left)), unspent = over ? sum(plain, (l) => Math.max(0, l.left)) : 0
  const total = sum(lines, (l) => l.planned), given = sum(lines, (l) => l.moved)
  // Purchases waiting for a category are already gone. Money in might be planned income, so it waits.
  const waiting = sum(unsorted, (t) => Math.min(0, t.amount))
  return {
    month, history, over, income, lines, planned: total, received, expected, payGap: sum([...pay.values()], (n) => n),
    spent: sum(lines, (l) => l.spent) - waiting, overspent, owed: sum(lines.filter((l) => l.item.carries), (l) => Math.max(0, -l.left)), unsorted,
    overflow: history ? received - sum(lines, (l) => l.spent) + waiting : expected - total - given - overspent + unspent + waiting,
  }
}

const planId = (item: string, month: string) => idFrom(item + month)
export function planOp(rows: Rows, item: Item, month: string, amount: number): Op {
  const old = rows.budget_plans.find((p) => p.item_id === item.id && p.month === month)
  return old ? set('budget_plans', old.id, { amount }) : put('budget_plans', { id: planId(item.id, month), household_id: item.household_id, item_id: item.id, month, amount } satisfies Plan)
}

/**
 * What one tap sends to Overflow: the money left, taken from this month's plan first, then from any Overflow added this month.
 * A fund keeps what it saved in earlier months. An ordinary category in a finished month has already given its money back.
 */
export function spare(l: Line, over: boolean): { plan: number; move: number } {
  if (l.left <= 0 || (over && !l.item.carries)) return { plan: 0, move: 0 }
  const plan = Math.min(l.left, l.planned)
  return { plan, move: Math.min(l.left - plan, Math.max(0, l.moved)) }
}

/** Fills categories that have no plan yet this month from the month before. */
export const copyPlan = (rows: Rows, month: string): Op[] => {
  const last = addMonths(month, -1), done = new Set(rows.budget_plans.filter((p) => p.month === month).map((p) => p.item_id))
  return rows.budget_plans.filter((p) => p.month === last && p.amount && !done.has(p.item_id)).flatMap((p) => {
    const item = rows.budget_items.find((i) => i.id === p.item_id)
    return item && !item.hidden ? [planOp(rows, item, month, p.amount)] : []
  })
}

/** Average a month over the last few full months, or null without any history. */
export function typical(rows: Rows, item: string, month: string, today: string, months = 3): number | null {
  const end = [month, monthOf(today)].sort()[0], from = addMonths(end, -months), seen = new Set<string>()
  let total = 0
  for (const t of rows.transactions) if (t.month >= from && t.month < end && !t.transfer) { seen.add(t.month); if (t.item_id === item) total += t.amount }
  return seen.size ? Math.round(Math.abs(total) / seen.size) : null
}

const NOISE = new Set(['the', 'inc', 'llc', 'com', 'www', 'pos', 'purchase', 'store', 'sq', 'tst', 'pp', 'paypal', 'co'])
/** Store numbers, towns and card-machine codes change from visit to visit; the first words rarely do. */
export const storeKey = (m: string) => {
  const w = m.toLowerCase().replace(/['’]/g, '').split(/[^a-z]+/).filter((x) => x.length > 1 && !NOISE.has(x))
  return /^(amzn|amazon)/.test(w[0] ?? '') ? 'amazon' : w.slice(0, 2).join(' ') || merchantKey(m)
}
/** Where a purchase is usually filed, when its store nearly always goes to one category. Null when it varies. */
export function usual(rows: Rows): (t: Tx) => string | null {
  const open = new Set(rows.budget_items.filter((i) => !i.hidden).map((i) => i.id)), exact = new Map<string, Tx[]>(), store = new Map<string, Tx[]>()
  const keep = (map: Map<string, Tx[]>, k: string, t: Tx) => { const l = map.get(k); if (l) l.push(t); else map.set(k, [t]) }
  for (const t of [...rows.transactions].sort((a, b) => b.date.localeCompare(a.date))) if (t.item_id) { keep(exact, merchantKey(t.merchant), t); keep(store, storeKey(t.merchant), t) }
  return (t) => {
    for (const past of [exact.get(merchantKey(t.merchant)), store.get(storeKey(t.merchant))]) {
      const few = past?.filter((x) => Math.sign(x.amount) === Math.sign(t.amount)).slice(0, 10)
      if (!few?.length) continue
      const count = new Map<string, number>()
      for (const x of few) add(count, x.item_id!, 1)
      const [item, n] = [...count].sort((a, b) => b[1] - a[1])[0]
      if (n / few.length >= 0.7) return open.has(item) ? item : null
      if (few.length >= 3) return null
    }
    return null
  }
}

export const merchantKey = (m: string) => m.trim().toLowerCase().replace(/\s+/g, ' ')
/** The category this merchant went to most often lately, from its last ten purchases. */
export function suggest(rows: Rows, merchant: string): string | null {
  const key = merchantKey(merchant), open = new Set(rows.budget_items.filter((i) => !i.hidden).map((i) => i.id)), count = new Map<string, number>()
  if (!key) return null
  const past = rows.transactions.filter((t) => t.item_id && open.has(t.item_id) && merchantKey(t.merchant) === key).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 10)
  for (const t of past) add(count, t.item_id!, 1)
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
}

/** Categories that can take over another's history without changing any totals: same kind, same carry-over choice. */
export function heirs(rows: Rows, item: Item): Item[] {
  const income = (i: Item) => rows.budget_groups.find((g) => g.id === i.group_id)?.income ?? false
  return rows.budget_items.filter((i) => i.id !== item.id && !i.hidden && i.carries === item.carries && income(i) === income(item))
}
/** Deletes a category. With `to`, its transactions, plans, Overflow and balance move there first. */
export function removeItem(rows: Rows, item: Item, to?: Item): Op[] {
  const plans = rows.budget_plans.filter((p) => p.item_id === item.id), moves = rows.budget_moves.filter((m) => m.item_id === item.id)
  if (!to) return [...plans.map((p) => del('budget_plans', p.id)), ...moves.map((m) => del('budget_moves', m.id)), del('budget_items', item.id)]
  return [
    ...rows.transactions.flatMap((t) => t.item_id === item.id || t.suggested_id === item.id ? [set('transactions', t.id, { ...(t.item_id === item.id && { item_id: to.id }), ...(t.suggested_id === item.id && { suggested_id: to.id }) })] : []),
    ...moves.map((m) => set('budget_moves', m.id, { item_id: to.id })),
    ...plans.flatMap((p) => {
      const has = rows.budget_plans.find((x) => x.item_id === to.id && x.month === p.month)
      return has ? [...(p.amount ? [set('budget_plans', has.id, { amount: has.amount + p.amount })] : []), del('budget_plans', p.id)] : [set('budget_plans', p.id, { item_id: to.id })]
    }),
    ...(item.carries && item.opening ? [set('budget_items', to.id, { opening: to.opening + item.opening })] : []),
    del('budget_items', item.id),
  ]
}
/** Deletes a group after moving its categories to the end of another. */
export function removeGroup(rows: Rows, id: string, to?: string): Op[] {
  const place = Math.max(-1, ...rows.budget_items.filter((i) => i.group_id === to).map((i) => i.position)) + 1
  return [...(to ? rows.budget_items.filter((i) => i.group_id === id).sort((a, b) => a.position - b.position).map((i, n) => set('budget_items', i.id, { group_id: to, position: place + n })) : []), del('budget_groups', id)]
}

/** Puts a category in a group, just before another one or at the end. Hidden categories keep their places. */
export function placeItem(rows: Rows, id: string, group: string, before: string | null): Op[] {
  const item = rows.budget_items.find((i) => i.id === id)
  if (!item || before === id) return []
  const list = rows.budget_items.filter((i) => i.group_id === group && i.id !== id).sort((a, b) => a.position - b.position || a.id.localeCompare(b.id)), at = list.findIndex((i) => i.id === before)
  list.splice(at < 0 ? list.length : at, 0, item)
  return list.flatMap((i, position) => i.id === id && i.group_id !== group ? [set('budget_items', id, { group_id: group, position })] : i.position === position ? [] : [set('budget_items', i.id, { position })])
}

/* ---- choosing a category ---- */
/** Categories that can be chosen, in the order the budget shows them. */
export function pickable(rows: Rows, income?: boolean, keep?: string | null): Item[] {
  const place = <T extends { position: number; id: string }>(list: T[]) => [...list].sort((x, y) => x.position - y.position || x.id.localeCompare(y.id))
  return place(rows.budget_groups).filter((g) => income === undefined || g.income === income).flatMap((g) => place(rows.budget_items.filter((i) => i.group_id === g.id && (!i.hidden || i.id === keep))))
}
const wordsOf = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f'’]/g, '').toLowerCase().replace(/&/g, ' and ').split(/[^a-z0-9]+/).filter(Boolean)
/** What someone typing `text` probably means, best first: names that start that way, then words in a name, then anywhere, then the group's name. */
export function findItems(rows: Rows, items: Item[], text: string): Item[] {
  const want = wordsOf(text), groups = new Map(rows.budget_groups.map((g) => [g.id, wordsOf(g.name)]))
  if (!want.length) return []
  const score = (i: Item) => {
    const name = wordsOf(i.name), all = [...name, ...groups.get(i.group_id) ?? []]
    if (name.join(' ').startsWith(want.join(' '))) return 0
    if (want.every((w) => name.some((n) => n.startsWith(w)))) return 1
    if (want.every((w) => name.some((n) => n.includes(w)))) return 2
    return want.every((w) => all.some((n) => n.startsWith(w))) ? 3 : 9
  }
  return items.map((i, n) => ({ i, n, s: score(i) })).filter((x) => x.s < 9).sort((x, y) => x.s - y.s || x.n - y.n).map((x) => x.i)
}
/** The categories purchases went into most recently. */
export function lately(rows: Rows, items: Item[], most = 5): Item[] {
  const last = new Map<string, string>()
  for (const t of rows.transactions) if (t.item_id && t.date > (last.get(t.item_id) ?? '')) last.set(t.item_id, t.date)
  return items.filter((i) => last.has(i.id)).sort((x, y) => last.get(y.id)!.localeCompare(last.get(x.id)!)).slice(0, most)
}
