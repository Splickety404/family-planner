// Which events someone else added since this person last looked, and where each one lands on the month view.
import { addDays, addMonths, occurrence } from './dates.ts'
import type { CalEvent, Rows } from './types.ts'

/** `dates` are the days it begins on in its first month. */
export type Landing = { event: CalEvent; month: string; dates: string[] }

/** Before the database step has been run there's nothing to go by, so nothing is new. */
export function unseen(rows: Rows, me: string): CalEvent[] {
  const seen = rows.member_prefs.find((p) => p.id === me)?.events_seen_at
  return seen ? rows.events.filter((e) => e.added_by && e.added_by !== me && !!e.created_at && e.created_at > seen) : []
}
export const newest = (events: CalEvent[]) => events.map((e) => e.created_at!).sort().at(-1)!

export function landings(events: CalEvent[]): Landing[] {
  const out: Landing[] = []
  for (const event of events) {
    let first = event.starts_on, tries = 0
    while (occurrence(event, first) !== first && tries++ < 800) first = addDays(first, 1)
    if (tries > 800) continue // every one of its days was skipped
    const month = first.slice(0, 8) + '01', dates: string[] = []
    for (let d = first, end = addMonths(month, 1); d < end; d = addDays(d, 1)) if (occurrence(event, d) === d) dates.push(d)
    out.push({ event, month, dates })
  }
  const at = (l: Landing) => l.dates[0] + (l.event.start_time ?? '')
  return out.sort((a, b) => at(a).localeCompare(at(b)))
}

/** Time between one event and the next, and between one event's own repeats. Long lists go faster. */
export const gap = (events: number) => Math.round(Math.max(130, Math.min(480, 4000 / events)))
export const beat = (l: Landing) => Math.round(Math.min(110, 1300 / l.dates.length))
