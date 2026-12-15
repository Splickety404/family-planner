// Decides which reminders are due. No network or database here.
import { addDays, fmtTime, localDate, occurrence, zonedToUtc, type EventLike } from '../_shared/dates.ts'

export type Person = { id: string; user_id: string | null; display_name: string; event_reminders: boolean; morning_summary: boolean }
export type Ev = EventLike & { id: string; member_ids: string[]; remind_minutes: number | null; location: string; travel_minutes: number | null }
export type Todo = { id: string; title: string; due: string | null; done_at: string | null; member_ids: string[] }
export type Message = { key: string; to: string[]; title: string; body: string; url: string }

export const MORNING = '08:00'

/** People to notify: those on it who sign in, or everyone who signs in if none of them do (a child's events reach the parents). */
export function recipients(ids: string[], people: Person[], wants: (p: Person) => boolean): string[] {
  const signed = people.filter((p) => p.user_id), named = signed.filter((p) => ids.includes(p.id))
  return (named.length ? named : signed).filter(wants).map((p) => p.id)
}

export function describeRemind(m: number | null, allDay: boolean, travel: number | null): string {
  if (m == null) return 'No reminder'
  if (allDay) return m === -480 ? 'Morning of, at 8 am' : m === 360 ? 'Day before, at 6 pm' : m === 1800 ? 'Two days before, at 6 pm' : `${m} minutes before`
  if (travel && m === travel) return `When it’s time to leave (${travel} minutes before)`
  if (m === 0) return 'When it starts'
  if (m % 1440 === 0) return m === 1440 ? '1 day before' : `${m / 1440} days before`
  if (m % 60 === 0) return m === 60 ? '1 hour before' : `${m / 60} hours before`
  return `${m} minutes before`
}

const list = (names: string[], most = 3) => names.length <= most ? names.join(', ') : `${names.slice(0, most).join(', ')} and ${names.length - most} more`

export function due(now: Date, from: Date, tz: string, events: Ev[], todos: Todo[], people: Person[]): Message[] {
  const out: Message[] = [], today = localDate(now, tz)
  for (let d = addDays(localDate(from, tz), -2); d <= addDays(today, 3); d = addDays(d, 1)) {
    for (const e of events) {
      if (e.remind_minutes == null || occurrence(e, d) !== d) continue
      const starts = zonedToUtc(d, e.start_time ?? '00:00', tz), at = new Date(+starts - e.remind_minutes * 60000)
      if (at <= from || at > now) continue
      const to = recipients(e.member_ids, people, (p) => p.event_reminders)
      if (!to.length) continue
      const day = d === today ? 'Today' : d === addDays(today, 1) ? 'Tomorrow' : new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' })
      const leave = !!e.start_time && !!e.travel_minutes && e.remind_minutes === e.travel_minutes
      const body = (leave ? `Time to leave. Starts at ${fmtTime(e.start_time!)}` : e.start_time ? `${day} at ${fmtTime(e.start_time)}` : `${day}, all day`) + (e.location ? `, ${e.location}` : '')
      out.push({ key: `event:${e.id}:${d}:${e.remind_minutes}`, to, title: e.title, body, url: './#calendar' })
    }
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
