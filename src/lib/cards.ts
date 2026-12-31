// Credit card due dates, kept on the calendar as monthly events.
import { idFrom, put, set } from './changes.ts'
import { addMonths, lastDay } from './dates.ts'
import type { CalEvent, Op, Rows } from './types.ts'

const DUE = ' payment due'
/** "Sample Visa *1234" is shown on the calendar without its number. */
export const cardName = (account: string) => account.replace(/\s*\*\d+\s*$/, '').trim()
export const cardId = (household: string, account: string) => idFrom(`${household}|card due|${account.trim().toLowerCase()}`)

/** Accounts in the budget that look like credit cards, most used first, then cards someone added by name. */
export function cardsIn(rows: Rows, household: string): string[] {
  const n = new Map<string, number>()
  for (const t of rows.transactions) if (/card|visa|discover|amex|american express|credit/i.test(t.account) && !/debit|checking|savings/i.test(t.account)) n.set(t.account, (n.get(t.account) ?? 0) + 1)
  const named = rows.events.flatMap((e) => { const name = e.title.endsWith(DUE) ? e.title.slice(0, -DUE.length) : ''; return name && cardId(household, name) === e.id ? [name] : [] })
  return [...new Set([...[...n].sort((x, y) => y[1] - x[1]).map(([a]) => a), ...named])]
}

/** A first date with that day of the month, so shorter months use their last day. */
export function firstDue(day: number, today: string): string {
  const [y, m] = today.split('-').map(Number), month = `${today.slice(0, 7)}-01`
  const from = lastDay(y, m) >= day ? month : addMonths(month, -1), at = `${from.slice(0, 7)}-${String(day).padStart(2, '0')}`
  return at >= today || from !== month ? at : lastDay(...addMonths(month, 1).split('-').slice(0, 2).map(Number) as [number, number]) >= day ? `${addMonths(month, 1).slice(0, 7)}-${String(day).padStart(2, '0')}` : at
}

export function dueOps(rows: Rows, household: string, account: string, day: number, today: string): Op[] {
  const id = cardId(household, account), old = rows.events.find((e) => e.id === id), starts_on = firstDue(day, today)
  if (old) return +old.starts_on.slice(8) === day ? [] : [set('events', id, { starts_on, ends_on: starts_on, skipped: [], repeat_until: null })]
  return [put('events', {
    id, household_id: household, title: cardName(account).slice(0, 180) + DUE, starts_on, ends_on: starts_on, start_time: null, end_time: null, type_id: null, member_ids: [], color: 'gold', icon: null,
    location: '', notes: '', guests: '', travel_minutes: null, repeat_unit: 'month', repeat_every: 1, repeat_days: [], repeat_until: null, skipped: [], remind_minutes: 1800,
  } satisfies CalEvent)]
}
