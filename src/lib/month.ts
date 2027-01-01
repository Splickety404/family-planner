// Lays out one week of the month view. An event over several days is one bar; the rest stack beneath each other.
import { addDays, daysBetween, eventsOn } from './dates.ts'
import type { CalEvent } from './types.ts'

export type Bar = { key: string; text: string; from: number; days: number; lane: number; /** Carries on from, or into, another week. */ before: boolean; after: boolean; event?: CalEvent; date?: string; task?: string; holiday?: boolean }
type Extra = { day: string; id: string; text: string }

export function weekBars(events: CalEvent[], start: string, holidays: Extra[], tasks: Extra[], /** Events to put in the top rows. */ top?: Set<string>): Bar[] {
  const found = new Map<string, Bar>()
  for (let i = 0; i < 7; i++) for (const { event, date } of eventsOn(events, addDays(start, i))) {
    const key = event.id + date, old = found.get(key)
    if (old) old.days = i - old.from + 1
    else found.set(key, { key, text: event.title, from: i, days: 1, lane: 0, before: date < addDays(start, i), after: false, event, date })
  }
  for (const b of found.values()) b.after = addDays(b.date!, daysBetween(b.event!.starts_on, b.event!.ends_on)) > addDays(start, b.from + b.days - 1)
  const one = (x: Extra, more: Partial<Bar>): Bar => ({ key: x.id + x.day, text: x.text, from: daysBetween(start, x.day), days: 1, lane: 0, before: false, after: false, ...more })
  const all = [...found.values()], long = (b: Bar) => b.days > 1 || b.before || b.after
  const bars = [...all.filter(long).sort((a, b) => a.from - b.from || b.days - a.days), ...holidays.map((h) => one(h, { holiday: true })), ...all.filter((b) => !long(b)), ...tasks.map((t) => one(t, { task: t.id }))]
  if (top) { const rank = (b: Bar) => +!(b.event && top.has(b.event.id)); bars.sort((a, b) => rank(a) - rank(b)) }
  const taken: boolean[][] = []
  for (const b of bars) {
    const cells = Array.from({ length: b.days }, (_, i) => b.from + i)
    while (cells.some((c) => taken[b.lane]?.[c])) b.lane++
    for (const c of cells) (taken[b.lane] ??= [])[c] = true
  }
  return bars
}

/** As much of a name as fits, ending in "-" when some is left out. */
export function cut(name: string, room: number, width: (s: string) => number): string {
  const tidy = (n: number) => letters.slice(0, n).join('').replace(/[\s,.:-]+$/, '')
  if (width(name) <= room) return name
  const letters = [...name]
  let low = 0, high = letters.length
  while (low < high) { const mid = Math.ceil((low + high) / 2); if (width(tidy(mid) + '-') <= room) low = mid; else high = mid - 1 }
  return low ? tidy(low) + '-' : ''
}
