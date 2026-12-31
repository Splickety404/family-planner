// Turns everything added in Google into the planner's own events, for leaving Google. No network or database here.
import { addDays, lands, localDate, nextLanding, weekday, zonedToUtc, type Repeat } from '../_shared/dates.ts'
import { fromGoogle, type GoogleItem } from './plan.ts'

type When = { date?: string; dateTime?: string; timeZone?: string }
export type FullItem = GoogleItem & { start?: When; end?: When; recurrence?: string[]; recurringEventId?: string; originalStartTime?: When; attendees?: { email?: string; displayName?: string; self?: boolean; resource?: boolean }[] }
export type Kept = Repeat & { id: string; household_id: string; title: string; starts_on: string; ends_on: string; start_time: string | null; end_time: string | null; location: string; notes: string; guests: string; skipped: string[] }

const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'], ONCE: Repeat = { repeat_unit: null, repeat_every: 1, repeat_days: [], repeat_until: null }
const dashed = (s: string) => `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`
const dayOf = (w: When | undefined, tz: string) => w?.date ?? (w?.dateTime ? localDate(new Date(w.dateTime), tz) : null)
/** "20270101", "20270101T090000" or "20270101T150000Z" as a day in the household's time zone. */
const stamp = (s: string, tz: string) => s.endsWith('Z') ? localDate(new Date(`${dashed(s)}T${s.slice(9, 11)}:${s.slice(11, 13)}:${s.slice(13, 15)}Z`), tz) : dashed(s)

/** A Google repeat rule as the planner's, or null when the planner has no such pattern, like "first Monday". */
export function readRule(lines: string[], start: string, time: string | null, tz: string): (Repeat & { skipped: string[] }) | null {
  const rules = lines.filter((l) => l.startsWith('RRULE')), skipped: string[] = []
  if (rules.length !== 1) return null
  for (const l of lines) {
    if (l.startsWith('RRULE')) continue
    if (!l.startsWith('EXDATE')) return null
    skipped.push(...l.slice(l.indexOf(':') + 1).split(',').map((d) => stamp(d, tz)))
  }
  const rule = Object.fromEntries(rules[0].slice(6).split(';').map((p) => p.split('='))) as Record<string, string>
  if (Object.keys(rule).some((k) => !['FREQ', 'INTERVAL', 'COUNT', 'UNTIL', 'WKST', 'BYDAY', 'BYMONTHDAY', 'BYMONTH'].includes(k))) return null
  const units: Record<string, Repeat['repeat_unit']> = { DAILY: 'day', WEEKLY: 'week', MONTHLY: 'month', YEARLY: 'year' }, unit = units[rule.FREQ], every = +(rule.INTERVAL ?? 1), day = +start.slice(8), month = +start.slice(5, 7)
  if (!unit || !(every >= 1 && every <= 99)) return null
  let days: number[] = []
  if (rule.BYDAY) {
    days = rule.BYDAY.split(',').map((d) => DAYS.indexOf(d)).sort()
    if (unit !== 'week' || days.includes(-1) || !days.includes(weekday(start))) return null
    if (every > 1 && days.length > 1 && rule.WKST !== 'SU') return null // weeks are counted from Sunday here
  }
  if (rule.BYMONTHDAY && (+rule.BYMONTHDAY !== day || unit === 'day' || unit === 'week')) return null
  if (rule.BYMONTH && (+rule.BYMONTH !== month || unit !== 'year')) return null
  // Google leaves out months without a 29th to 31st. The planner uses their last day instead.
  if ((unit === 'month' && day > 28) || (unit === 'year' && month === 2 && day === 29)) return null
  const repeat: Repeat = { repeat_unit: unit, repeat_every: every, repeat_days: days, repeat_until: null }
  if (rule.UNTIL) {
    let until = stamp(rule.UNTIL, tz)
    if (rule.UNTIL.endsWith('Z') && time && zonedToUtc(until, time, tz) > new Date(`${dashed(rule.UNTIL)}T${rule.UNTIL.slice(9, 11)}:${rule.UNTIL.slice(11, 13)}:${rule.UNTIL.slice(13, 15)}Z`)) until = addDays(until, -1)
    if (until < start) return null
    repeat.repeat_until = until
  } else if (rule.COUNT) {
    if (!(+rule.COUNT >= 1 && +rule.COUNT <= 2000)) return null
    let last = start
    for (let i = 1; i < +rule.COUNT; i++) { const d = nextLanding(repeat, start, last); if (!d) return null; last = d }
    repeat.repeat_until = last
  }
  return { ...repeat, skipped }
}

/** Google's notes can hold web formatting. */
export const plain = (s: string) => !/<\/?(br|a|p|b|i|u|ul|ol|li|span|div|html)\b/i.test(s) ? s : s
  .replace(/<a\b[^>]*?href="([^"]*)"[^>]*>(.*?)<\/a>/gis, (_, to, text) => { const t = text.replace(/<[^>]+>/g, ''); return t === to || !t ? to : `${t} (${to})` })
  .replace(/<br\s*\/?>|<\/(p|div|li)>/gi, '\n').replace(/<\/?[a-z][^>]*>/gi, '')
  .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, '’').replace(/&amp;/g, '&').replace(/\n{3,}/g, '\n\n').trim()

/** Always the same id for the same Google event, so nothing can be added twice. */
export async function keptId(household: string, google: string) {
  const h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(household + '|google|' + google)))].map((b) => b.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`
}

async function asEvent(g: FullItem, household: string): Promise<Kept | null> {
  const m = fromGoogle(g)
  if (!m) return null
  const guests = (g.attendees ?? []).filter((p) => !p.self && !p.resource).map((p) => p.displayName || p.email || '').filter(Boolean).join(', ')
  return { id: await keptId(household, g.id), household_id: household, title: m.title.slice(0, 200), starts_on: m.starts_on, ends_on: m.ends_on, start_time: m.start_time, end_time: m.end_time, location: m.location, notes: plain(m.notes), guests, ...ONCE, skipped: [] }
}

export type Window = { from: string; to: string }
/**
 * `items` is the calendar with repeating events left whole. `copies` is the same calendar with each repeat listed, inside `window`.
 * A repeating event is only kept as one when its days match Google's own copies exactly. The rest are named in `split`, to be kept copy by copy.
 */
export async function keep(items: FullItem[], copies: FullItem[], window: Window, household: string, tz: string): Promise<{ events: Kept[]; split: string[] }> {
  const ours = (g: FullItem) => !!g.extendedProperties?.private?.planner, events: Kept[] = [], split: string[] = []
  const masters = new Map(items.filter((g) => g.recurrence?.length).map((g) => [g.id, g])), odd = new Map<string, FullItem[]>()
  for (const g of items) if (g.recurringEventId) odd.set(g.recurringEventId, [...odd.get(g.recurringEventId) ?? [], g])
  for (const g of items) {
    if (g.recurringEventId || g.status === 'cancelled' || ours(g)) continue
    const e = await asEvent(g, household)
    if (!e) continue
    if (!g.recurrence?.length) { events.push(e); continue }
    const changed = odd.get(g.id) ?? [], sameZone = !e.start_time || !g.start?.timeZone || g.start.timeZone === tz
    const rule = sameZone ? readRule(g.recurrence, e.starts_on, e.start_time, tz) : null
    const kept = rule && { ...e, ...rule, skipped: [...new Set([...rule.skipped, ...changed.map((c) => dayOf(c.originalStartTime, tz)).filter((d): d is string => !!d)])].sort() }
    if (!kept || !matches(kept, copies.filter((c) => c.recurringEventId === g.id && !changed.some((x) => x.id === c.id)), window)) { split.push(g.id); continue }
    events.push(kept)
    for (const c of changed) if (c.status !== 'cancelled') { const x = await asEvent(c, household); if (x) events.push(x) }
  }
  // One moved date can be shared without the event it came from.
  for (const [id, list] of odd) if (!masters.has(id) && !items.some((g) => g.id === id)) for (const c of list) if (c.status !== 'cancelled' && !ours(c)) { const x = await asEvent(c, household); if (x) events.push(x) }
  return { events, split }
}
function matches(e: Kept, copies: FullItem[], w: Window) {
  const theirs = new Set<string>()
  for (const c of copies) {
    const m = fromGoogle(c)
    if (!m) continue
    if (m.start_time !== e.start_time || m.end_time !== e.end_time) return false
    if (m.starts_on >= w.from && m.starts_on <= w.to) theirs.add(m.starts_on)
  }
  let n = 0
  for (let d = w.from; d <= w.to; d = addDays(d, 1)) if (lands(e, e.starts_on, d) && !e.skipped.includes(d)) { if (!theirs.has(d)) return false; n++ }
  return n === theirs.size
}
/** Each copy of a repeating event the planner can't repeat itself. */
export const keepCopies = async (copies: FullItem[], household: string) => (await Promise.all(copies.map((c) => asEvent(c, household)))).filter((e): e is Kept => !!e)

/** Google's events that the kept ones don't show on the same day, at the same time, under the same name. There should be none. */
export function lost(copies: FullItem[], events: Kept[]): string[] {
  const byTitle = new Map<string, Kept[]>()
  for (const e of events) byTitle.set(e.title, [...byTitle.get(e.title) ?? [], e])
  return copies.filter((c) => !c.extendedProperties?.private?.planner).map(fromGoogle).filter((m) => !!m).filter((m) => !(byTitle.get(m.title.slice(0, 200)) ?? [])
    .some((e) => e.start_time === m.start_time && lands(e, e.starts_on, m.starts_on) && !e.skipped.includes(m.starts_on))).map((m) => m.title)
}

const COLUMNS = 'id, household_id, title, starts_on, ends_on, start_time, end_time, location, notes, guests, repeat_unit, repeat_every, repeat_days, repeat_until, skipped'
/** Saves the list given as JSON text. Running it twice adds nothing. */
export const SAVE = `insert into public.events (${COLUMNS}) select ${COLUMNS} from jsonb_to_recordset($1::text::jsonb) as x(id uuid, household_id uuid, title text, starts_on date, ends_on date,
  start_time time, end_time time, location text, notes text, guests text, repeat_unit text, repeat_every int, repeat_days int[], repeat_until date, skipped date[]) on conflict (id) do nothing`
