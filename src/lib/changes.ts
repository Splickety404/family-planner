// Every edit in the app is worked out here as a list of small changes. No screens, no network.
import { clockTime, remindAt, remindMinutes } from '../../supabase/functions/reminders/when.ts'
import { addDays, daysBetween, lands, minusMinutes, nextLanding, nthOf, weekday } from './dates.ts'
import type { CalEvent, Op, Rows, Step, Task } from './types.ts'

export const newId = () => crypto.randomUUID()

/** The same input always gives the same id, so two phones finishing one chore create one next chore. */
export function idFrom(seed: string): string {
  let out = ''
  for (let part = 0; part < 4; part++) {
    let h = 2166136261 ^ Math.imul(part + 1, 0x9e3779b1)
    for (const ch of seed + part) h = Math.imul(h ^ ch.charCodeAt(0), 16777619)
    h ^= h >>> 15; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13
    out += (h >>> 0).toString(16).padStart(8, '0')
  }
  return `${out.slice(0, 8)}-${out.slice(8, 12)}-8${out.slice(13, 16)}-a${out.slice(17, 20)}-${out.slice(20, 32)}`
}

const put = <T extends { id: string }>(table: Op['table'], row: T): Op => ({ table, kind: 'insert', id: row.id, row: { ...row } })
const set = (table: Op['table'], id: string, row: object): Op => ({ table, kind: 'update', id, row: { ...row } })
const del = (table: Op['table'], id: string): Op => ({ table, kind: 'delete', id })
export { put, set, del }

export function nextDue(t: Task, today: string): string | null {
  if (!t.repeat_unit || !t.due) return null
  if (t.repeat_from === 'done') {
    // "Two weeks after it's finished": the pattern restarts from today.
    return nextLanding(t, today, today)
  }
  const anchor = t.repeat_anchor ?? t.due
  return nextLanding(t, anchor, [t.due, today, anchor].sort()[2])
}

/** Moves one occurrence without changing the pattern. */
export function moveTask(t: Task, to: string): Op[] {
  if (!t.repeat_unit || !t.due || t.repeat_from === 'done') return [set('tasks', t.id, { due: to })]
  const anchor = t.repeat_anchor ?? t.due
  let original = t.due > anchor ? t.due : anchor
  while (original > anchor && !lands(t, anchor, original)) original = addDays(original, -1)
  // Moved earlier: remember which day it stood for, so finishing it doesn't bring the same one back.
  return [set('tasks', t.id, { due: to, repeat_anchor: to < original ? original : anchor })]
}

export function completeTask(rows: Rows, t: Task, me: string, today: string, now = new Date().toISOString()): { ops: Op[]; next: string | null } {
  const ops = [set('tasks', t.id, { done_at: now, done_by: me })]
  const next = nextDue(t, today), id = idFrom(t.id)
  if (next && !rows.tasks.some((x) => x.id === id)) {
    ops.push(put('tasks', { ...t, id, due: next, repeat_anchor: t.repeat_from === 'due' ? t.repeat_anchor ?? t.due : null, done_at: null, done_by: null, event_id: null, event_date: null }))
    for (const s of rows.task_steps.filter((s) => s.task_id === t.id)) ops.push(put('task_steps', { ...s, id: idFrom(s.id + id), task_id: id, done: false } satisfies Step))
  }
  return { ops, next }
}

export function reopenTask(rows: Rows, t: Task): Op[] {
  const ops = [set('tasks', t.id, { done_at: null, done_by: null })], next = rows.tasks.find((x) => x.id === idFrom(t.id))
  if (next && !next.done_at) ops.push(...deleteTask(rows, next))
  return ops
}

export const skipTask = (t: Task, today: string): { ops: Op[]; next: string | null } => {
  const anchor = t.repeat_anchor ?? t.due!
  // Skipping always follows the calendar pattern, because nothing was finished.
  const next = nextLanding(t, anchor, [t.due!, today, anchor].sort()[2])
  return { ops: next ? [set('tasks', t.id, { due: next, ...(t.repeat_from === 'due' && { repeat_anchor: anchor }) })] : [], next }
}

export const deleteTask = (rows: Rows, t: Task): Op[] => [...rows.task_steps.filter((s) => s.task_id === t.id).map((s) => del('task_steps', s.id)), del('tasks', t.id)]

/** Saves the step titles typed in the form, keeping ticks on steps whose words did not change. */
export function saveSteps(rows: Rows, t: { id: string; household_id: string }, titles: string[]): Op[] {
  const old = rows.task_steps.filter((s) => s.task_id === t.id), ops: Op[] = [], kept = new Set<string>()
  titles.forEach((title, position) => {
    const match = old.find((s) => s.title === title && !kept.has(s.id))
    if (!match) ops.push(put('task_steps', { id: newId(), household_id: t.household_id, task_id: t.id, title, done: false, position } satisfies Step))
    else { kept.add(match.id); if (match.position !== position) ops.push(set('task_steps', match.id, { position })) }
  })
  return [...ops, ...old.filter((s) => !kept.has(s.id)).map((s) => del('task_steps', s.id))]
}

export type Scope = 'one' | 'next' | 'all'
const linked = (rows: Rows, e: CalEvent, hit: (date: string | null) => boolean, to: string | null): Op[] =>
  rows.tasks.filter((t) => t.event_id === e.id && hit(t.event_date)).map((t) => set('tasks', t.id, to ? { event_id: to } : { event_id: null, event_date: null }))

/** `edited` holds the form's values for the occurrence that began on `date`. */
export function changeEvent(rows: Rows, e: CalEvent, date: string, edited: Partial<CalEvent> & { starts_on: string; ends_on: string }, scope: Scope): Op[] {
  if (scope === 'next' && date <= e.starts_on) scope = 'all'
  if (!e.repeat_unit || scope === 'all') {
    const shift = daysBetween(date, edited.starts_on), starts_on = addDays(e.starts_on, shift)
    return [set('events', e.id, { ...edited, starts_on, ends_on: addDays(starts_on, daysBetween(edited.starts_on, edited.ends_on)), skipped: e.skipped.map((d) => addDays(d, shift)) }),
      ...(shift ? rows.tasks.filter((t) => t.event_id === e.id && t.event_date).map((t) => set('tasks', t.id, { event_date: addDays(t.event_date!, shift) })) : [])]
  }
  const id = newId()
  if (scope === 'one') {
    const single = { ...e, ...edited, id, repeat_unit: null, repeat_every: 1, repeat_days: [], repeat_nth: null, repeat_until: null, skipped: [] }
    return [put('events', single), set('events', e.id, { skipped: [...e.skipped, date] }), ...linked(rows, e, (d) => d === date, id)]
  }
  return [put('events', { ...e, ...edited, id, skipped: e.skipped.filter((d) => d > date) }), set('events', e.id, { repeat_until: addDays(date, -1) }), ...linked(rows, e, (d) => !!d && d >= date, id)]
}

/**
 * An occurrence dragged to another day or time, as if its form had been filled in. `justOne` means the other
 * occurrences can't follow: Monday to Friday has no single day to move.
 */
export function dragged(e: CalEvent, date: string, shift: number, time?: string): { edited: Partial<CalEvent> & { starts_on: string; ends_on: string }; justOne: boolean } {
  const starts_on = addDays(date, shift), edited: Partial<CalEvent> & { starts_on: string; ends_on: string } = { starts_on, ends_on: addDays(starts_on, daysBetween(e.starts_on, e.ends_on)) }
  if (time && e.start_time && time !== e.start_time) {
    const mins = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3, 5), text = (n: number) => minusMinutes('00:00', -n)
    const long = e.end_time && e.starts_on === e.ends_on ? mins(e.end_time) - mins(e.start_time) : 0
    // It keeps its length, so it can't start too late to end the same day.
    const start = Math.min(mins(time), Math.floor((1439 - long) / 15) * 15)
    edited.start_time = text(start)
    if (e.end_time && e.starts_on === e.ends_on) edited.end_time = text(start + long)
    if (e.remind_minutes != null && clockTime(e.remind_minutes, false, e.travel_minutes)) {
      const at = remindAt(e.remind_minutes, e.start_time), m = remindMinutes(at.days, at.time, edited.start_time)
      if (m >= 0) edited.remind_minutes = m
    }
  }
  const day = weekday(starts_on)
  if (shift && e.repeat_nth) { const n = nthOf(starts_on); edited.repeat_days = [day]; edited.repeat_nth = n.nth > 4 || (e.repeat_nth < 0 && n.last) ? -1 : n.nth }
  else if (shift && e.repeat_unit === 'week' && e.repeat_days.length === 1) edited.repeat_days = [day]
  return { edited, justOne: !!shift && e.repeat_unit === 'week' && e.repeat_days.length > 1 }
}

export function deleteEvent(rows: Rows, e: CalEvent, date: string, scope: Scope): Op[] {
  if (scope === 'next' && date <= e.starts_on) scope = 'all'
  if (!e.repeat_unit || scope === 'all') return [...linked(rows, e, () => true, null), del('events', e.id)]
  if (scope === 'one') return [...linked(rows, e, (d) => d === date, null), set('events', e.id, { skipped: [...e.skipped, date] })]
  return [...linked(rows, e, (d) => !!d && d >= date, null), set('events', e.id, { repeat_until: addDays(date, -1) })]
}

/** Applies changes to a copy of the data. Adding something that already exists does nothing. */
export function apply(rows: Rows, ops: Op[]): Rows {
  const out = { ...rows } as Record<string, { id: string }[]>
  for (const op of ops) {
    const list = out[op.table] ?? []
    if (op.kind === 'insert') out[op.table] = list.some((r) => r.id === op.id) ? list : [...list, op.row as { id: string }]
    else if (op.kind === 'update') out[op.table] = list.map((r) => (r.id === op.id ? { ...r, ...op.row } : r))
    else out[op.table] = list.filter((r) => r.id !== op.id)
  }
  return out as unknown as Rows
}

/** The changes that would put everything back. */
export function inverse(rows: Rows, ops: Op[]): Op[] {
  const back: Op[] = []
  for (const op of ops) {
    const row = (rows[op.table] as { id: string }[]).find((r) => r.id === op.id) as Record<string, unknown> | undefined
    if (op.kind === 'insert') { if (!row) back.unshift(del(op.table, op.id)) }
    else if (row && op.kind === 'delete') back.unshift(put(op.table, row as { id: string }))
    else if (row) back.unshift(set(op.table, op.id, Object.fromEntries(Object.keys(op.row!).map((k) => [k, row[k] ?? null]))))
    rows = apply(rows, [op])
  }
  return back
}
