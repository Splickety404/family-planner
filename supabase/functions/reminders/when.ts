// Decides which reminders are due. No network or database here.
import { addDays, fmtTime, localDate, occurrence, shortDate, zonedToUtc, type EventLike } from '../_shared/dates.ts'

export type Person = { id: string; user_id: string | null; display_name: string; event_reminders: boolean; morning_summary: boolean; event_news?: boolean }
export type Ev = EventLike & { id: string; member_ids: string[]; remind_minutes: number | null; location: string; travel_minutes: number | null }
export type Todo = { id: string; title: string; due: string | null; done_at: string | null; member_ids: string[]; due_time?: string | null; remind_minutes?: number | null }
export type Message = { key: string; to: string[]; title: string; body: string; url: string }

export type News = { id: string; event_id: string; by_id: string; added: boolean; title: string; starts_on: string; start_time: string | null }

export const MORNING = '08:00'

/** People to notify: those on it who sign in, or everyone who signs in if none of them do (a child's events reach the parents). */
export function recipients(ids: string[], people: Person[], wants: (p: Person) => boolean): string[] {
  const signed = people.filter((p) => p.user_id), named = signed.filter((p) => ids.includes(p.id))
  return (named.length ? named : signed).filter(wants).map((p) => p.id)
}

const mins = (t: string | null) => t ? +t.slice(0, 2) * 60 + +t.slice(3, 5) : 0
/** A reminder as a day and a time of day, for an event starting at `start` (empty = all day). */
export function remindAt(m: number, start: string | null): { days: number; time: string } {
  const past = mins(start) - m, days = Math.max(0, -Math.floor(past / 1440)), t = past + days * 1440
  return { days, time: `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}` }
}
export const remindMinutes = (days: number, time: string, start: string | null) => days * 1440 + mins(start) - mins(time)
export const daysBefore = (n: number) => n === 0 ? 'On the day' : n === 1 ? 'Day before' : n === 2 ? 'Two days before' : n === 7 ? 'One week before' : n === 14 ? 'Two weeks before' : `${n} days before`

/** Picked as a time of day, such as "day before, at 8 pm", instead of a length of time ahead. */
export const clockTime = (m: number, allDay: boolean, travel: number | null) => allDay || (m !== travel && m > 120 && m % 1440 !== 0)

export function describeRemind(m: number | null, allDay: boolean, travel: number | null, start: string | null = null): string {
  if (m == null) return 'No reminder'
  if (allDay && m === -480) return 'Morning of, at 8 am'
  // Anything besides the usual choices was picked as a time of day.
  if (allDay || (start && clockTime(m, allDay, travel))) { const { days, time } = remindAt(m, allDay ? null : start); return `${daysBefore(days)}, at ${fmtTime(time)}` }
  if (travel && m === travel) return `When it’s time to leave (${travel} minutes before)`
  if (m === 0) return 'When it starts'
  if (m % 1440 === 0) return m === 1440 ? '1 day before' : `${m / 1440} days before`
  if (m % 60 === 0) return m === 60 ? '1 hour before' : `${m / 60} hours before`
  return `${m} minutes before`
}

const list = (names: string[], most = 3) => names.length <= most ? names.join(', ') : `${names.slice(0, most).join(', ')} and ${names.length - most} more`

/** Tells everyone else who can see the calendar what a person added or changed. Many at once become one message. */
export function news(rows: News[], readers: string[], people: Person[], today: string): Message[] {
  const out: Message[] = []
  for (const by of new Set(rows.map((r) => r.by_id))) {
    const who = people.find((p) => p.id === by)?.display_name ?? 'Someone', to = people.filter((p) => p.user_id && p.id !== by && p.event_news && readers.includes(p.id)).map((p) => p.id)
    if (!to.length) continue
    // Adding an event and then fixing it is one piece of news.
    const events = new Map<string, News>()
    for (const r of rows.filter((r) => r.by_id === by)) events.set(r.event_id, { ...r, added: r.added || !!events.get(r.event_id)?.added })
    const all = [...events.values()], key = `news:${rows.at(-1)!.id}:${by}`
    if (all.length > 3) { const added = all.filter((e) => e.added).length; out.push({ key, to, title: `${who} ${added === all.length ? 'added' : added ? 'added or changed' : 'changed'} ${all.length} events`, body: list(all.map((e) => e.title)), url: './#calendar' }); continue }
    for (const e of all) out.push({ key: `${key}:${e.event_id}`, to, title: `${who} ${e.added ? 'added' : 'changed'}: ${e.title}`, body: shortDate(e.starts_on, today) + (e.start_time ? ` at ${fmtTime(e.start_time)}` : ', all day'), url: './#calendar' })
  }
  return out
}

export function due(now: Date, from: Date, tz: string, events: Ev[], todos: Todo[], people: Person[]): Message[] {
  const out: Message[] = [], today = localDate(now, tz)
  // Far enough ahead for the earliest reminder anyone chose.
  const ahead = Math.ceil(Math.max(0, ...events.map((e) => e.remind_minutes ?? 0)) / 1440) + 1
  for (let d = addDays(localDate(from, tz), -2); d <= addDays(today, ahead); d = addDays(d, 1)) {
    for (const e of events) {
      if (e.remind_minutes == null || occurrence(e, d) !== d) continue
      const starts = zonedToUtc(d, e.start_time ?? '00:00', tz), at = new Date(+starts - e.remind_minutes * 60000)
      if (at <= from || at > now) continue
      const to = recipients(e.member_ids, people, (p) => p.event_reminders)
      if (!to.length) continue
      const day = d === today ? 'Today' : d === addDays(today, 1) ? 'Tomorrow' : new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC', ...(d > addDays(today, 6) && { month: 'long', day: 'numeric' }) })
      const leave = !!e.start_time && !!e.travel_minutes && e.remind_minutes === e.travel_minutes
      const body = (leave ? `Time to leave. Starts at ${fmtTime(e.start_time!)}` : e.start_time ? `${day} at ${fmtTime(e.start_time)}` : `${day}, all day`) + (e.location ? `, ${e.location}` : '')
      out.push({ key: `event:${e.id}:${d}:${e.remind_minutes}`, to, title: e.title, body, url: './#calendar' })
    }
  }
  for (const t of todos) {
    if (t.done_at || !t.due || !t.due_time || t.remind_minutes == null) continue
    const at = new Date(+zonedToUtc(t.due, t.due_time, tz) - t.remind_minutes * 60000)
    if (at <= from || at > now) continue
    const to = recipients(t.member_ids, people, (p) => p.event_reminders)
    if (to.length) out.push({ key: `task:${t.id}:${t.due}:${t.due_time}:${t.remind_minutes}`, to, title: t.title, body: `Due ${shortDate(t.due, today).replace(/^To/, 'to')} at ${fmtTime(t.due_time)}`, url: './#tasks' })
  }
  // One morning message per person, listing what's theirs.
  const morning = zonedToUtc(today, MORNING, tz)
  if (morning > from && morning <= now) {
    for (const p of people.filter((x) => x.user_id && x.morning_summary)) {
      const mine = todos.filter((t) => !t.done_at && t.due && t.due <= today && recipients(t.member_ids, people, () => true).includes(p.id))
      if (!mine.length) continue
      const late = mine.filter((t) => t.due! < today).map((t) => t.title), now_ = mine.filter((t) => t.due === today).map((t) => t.title)
      const body = [now_.length && 'Due today: ' + list(now_), late.length && 'Overdue: ' + list(late)].filter(Boolean).join('. ')
      out.push({ key: `morning:${p.id}:${today}`, to: [p.id], title: mine.length === 1 ? '1 task for today' : `${mine.length} tasks for today`, body, url: './#tasks' })
    }
  }
  return out
}
