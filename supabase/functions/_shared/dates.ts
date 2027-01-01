// Shared by the app and the server programs, so both agree on when things happen.
export type Unit = 'day' | 'week' | 'month' | 'year'
export type Repeat = { repeat_unit: Unit | null; repeat_every: number; repeat_days: number[]; repeat_until: string | null; /** Monthly or yearly on a weekday: 1 to 4, or -1 for the last. The weekday is in repeat_days. */ repeat_nth?: number | null }
export type EventLike = Repeat & { starts_on: string; ends_on: string; skipped: string[]; start_time: string | null; title: string }

// Dates are plain 'YYYY-MM-DD' text. Math runs at UTC noon so clock changes can never shift a day.
const at = (s: string) => new Date(s + 'T12:00:00Z')
const text = (d: Date) => d.toISOString().slice(0, 10)
const pad = (n: number) => String(n).padStart(2, '0')

export const todayLocal = (now = new Date()) => `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
export const addDays = (s: string, n: number) => { const d = at(s); d.setUTCDate(d.getUTCDate() + n); return text(d) }
export const daysBetween = (a: string, b: string) => Math.round((+at(b) - +at(a)) / 864e5)
export const weekday = (s: string) => at(s).getUTCDay()
export const weekStart = (s: string) => addDays(s, -weekday(s))
export const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate() // m is 1-12
export const addMonths = (s: string, n: number) => {
  const [y, m, d] = s.split('-').map(Number)
  const total = y * 12 + m - 1 + n, ny = Math.floor(total / 12), nm = (total % 12) + 1
  return `${ny}-${pad(nm)}-${pad(Math.min(d, lastDay(ny, nm)))}`
}
export const fmt = (s: string, o: Intl.DateTimeFormatOptions) => at(s).toLocaleDateString('en-US', { ...o, timeZone: 'UTC' })
export const shortDate = (s: string, today: string) => {
  const n = daysBetween(today, s)
  if (n === 0) return 'Today'
  if (n === 1) return 'Tomorrow'
  if (n === -1) return 'Yesterday'
  return fmt(s, { weekday: 'short', month: 'short', day: 'numeric', ...(s.slice(0, 4) !== today.slice(0, 4) && { year: 'numeric' }) })
}
export const fmtTime = (t: string) => {
  const [h, m] = t.split(':')
  return `${+h % 12 || 12}${m === '00' ? '' : ':' + m} ${+h < 12 ? 'am' : 'pm'}`
}
export const minusMinutes = (t: string, n: number) => {
  const [h, m] = t.split(':').map(Number), total = (((h * 60 + m - n) % 1440) + 1440) % 1440
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`
}

/** Which of its weekdays in the month a day is: the 2nd Sunday is 2. Also whether it's the last one. */
export const nthOf = (s: string) => { const [y, m, d] = s.split('-').map(Number); return { nth: Math.ceil(d / 7), last: d + 7 > lastDay(y, m) } }
const onNth = (d: string, nth: number, day: number) => { const n = nthOf(d); return weekday(d) === day && (nth < 0 ? n.last : n.nth === nth) }

/** Does a repeat pattern that began on `start` land on day `d`? */
export function lands(r: Repeat, start: string, d: string): boolean {
  if (d < start || (r.repeat_until && d > r.repeat_until)) return false
  if (!r.repeat_unit) return d === start
  const [y, m, day] = d.split('-').map(Number), [sy, sm, sd] = start.split('-').map(Number)
  if (r.repeat_unit === 'day') return daysBetween(start, d) % r.repeat_every === 0
  if (r.repeat_unit === 'week') {
    const days = r.repeat_days.length ? r.repeat_days : [weekday(start)]
    return days.includes(weekday(d)) && (daysBetween(weekStart(start), weekStart(d)) / 7) % r.repeat_every === 0
  }
  // A pattern on the 31st uses the last day of shorter months.
  if (r.repeat_nth ? !onNth(d, r.repeat_nth, r.repeat_days[0]) : day !== Math.min(sd, lastDay(y, m))) return false
  if (r.repeat_unit === 'month') return ((y - sy) * 12 + m - sm) % r.repeat_every === 0
  return m === sm && (y - sy) % r.repeat_every === 0
}

/** The occurrence of `e` that covers day `d`, named by its first day, or null. */
export function occurrence(e: EventLike, d: string): string | null {
  for (let i = 0, span = daysBetween(e.starts_on, e.ends_on); i <= span; i++) {
    const first = addDays(d, -i)
    if (lands(e, e.starts_on, first) && !e.skipped.includes(first)) return first
  }
  return null
}

export const eventsOn = <E extends EventLike>(events: E[], d: string): { event: E; date: string }[] =>
  events.flatMap((event) => { const date = occurrence(event, d); return date ? [{ event, date }] : [] })
    .sort((a, b) => (a.event.start_time ?? '').localeCompare(b.event.start_time ?? '') || a.event.title.localeCompare(b.event.title))

/** First day after `after` that the pattern lands on. */
export function nextLanding(r: Repeat, start: string, after: string): string | null {
  for (let d = addDays(after < start ? addDays(start, -1) : after, 1), i = 0; i < 366 * 100; i++, d = addDays(d, 1)) {
    if (r.repeat_until && d > r.repeat_until) return null
    if (lands(r, start, d)) return d
  }
  return null
}

const DAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export const nthText = (nth: number, day: number) => `${nth < 0 ? 'last' : ['1st', '2nd', '3rd', '4th'][nth - 1]} ${DAY[day]}`
/** `start` names the month of a yearly one: "the 3rd Thursday of November". */
export function describeRepeat(r: Repeat, start?: string): string {
  if (!r.repeat_unit) return 'Does not repeat'
  const n = r.repeat_every, u = r.repeat_unit
  const base = n === 1 ? `Every ${u}` : n === 2 ? `Every other ${u}` : `Every ${n} ${u}s`
  if (r.repeat_nth) return `${base} on the ${nthText(r.repeat_nth, r.repeat_days[0])}` + (u === 'year' && start ? ' of ' + fmt(start, { month: 'long' }) : '')
  return base + (u === 'week' && r.repeat_days.length ? ' on ' + [...r.repeat_days].sort().map((d) => (r.repeat_days.length > 2 ? DAY[d].slice(0, 3) : DAY[d])).join(', ') : '')
}

/** The UTC moment of a wall-clock time in a time zone. */
export function zonedToUtc(date: string, time: string, tz: string): Date {
  const [y, mo, d] = date.split('-').map(Number), [h, mi] = time.split(':').map(Number)
  const want = Date.UTC(y, mo - 1, d, h, mi)
  let guess = want
  for (let i = 0; i < 3; i++) {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      .formatToParts(new Date(guess)).map((x) => [x.type, x.value]))
    guess += want - Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute)
  }
  return new Date(guess)
}
/** The calendar date at a moment, in a time zone. */
export const localDate = (at: Date, tz: string) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at)
