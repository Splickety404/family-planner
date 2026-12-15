// Pure rules for copying app events to Google Calendar and reading Google's events back.
// No network or database here, so it can be tested on its own.

export type AppEvent = {
  id: string; household_id: string; title: string; starts_on: string; ends_on: string; start_time: string | null; end_time: string | null
  type_id: string | null; member_ids: string[]; color: string | null; location: string; notes: string; guests: string
  travel_minutes: number | null; repeat_unit: 'day' | 'week' | 'month' | 'year' | null; repeat_every: number; repeat_days: number[]
  repeat_until: string | null; skipped: string[]
}
export type Look = { types: Map<string, string | null>; people: Map<string, string>; both: string }
export type GoogleBody = Record<string, unknown> & { id: string }
export type Master = { id: string; status: string; etag: string }
export type Pushed = { event_id: string; hash: string; etag: string }
export type GoogleItem = {
  id: string; status?: string; summary?: string; description?: string; location?: string; htmlLink?: string
  start?: { date?: string; dateTime?: string }; end?: { date?: string; dateTime?: string }
  extendedProperties?: { private?: Record<string, string> }
}
export type Mirror = { id: string; title: string; starts_on: string; ends_on: string; start_time: string | null; end_time: string | null; location: string; notes: string; link: string }

const COLOR_IDS: Record<string, string> = { lavender: '1', sage: '2', plum: '3', blush: '4', gold: '5', ginger: '6', teal: '7', stone: '8', sky: '9' }
const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']
const pad = (n: number) => String(n).padStart(2, '0')
const at = (d: string) => new Date(d + 'T12:00:00Z')
const addDays = (d: string, n: number) => { const x = at(d); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10) }
const compact = (d: string) => d.replaceAll('-', '')
const hm = (t: string) => t.slice(0, 5)

/** Google event ids allow only 0-9 and a-v, which a UUID without dashes already is. */
export const googleId = (uuid: string) => uuid.replaceAll('-', '').toLowerCase()

/** The UTC moment of a wall-clock time in a time zone. */
export function zonedToUtc(date: string, time: string, tz: string): Date {
  const [y, mo, d] = date.split('-').map(Number), [h, mi] = time.split(':').map(Number)
  const want = Date.UTC(y, mo - 1, d, h, mi)
  let guess = want
  for (let i = 0; i < 3; i++) {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      .formatToParts(new Date(guess)).map((x) => [x.type, x.value]))
    const shown = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute)
    guess += want - shown
  }
  return new Date(guess)
}

export function recurrence(e: AppEvent, tz: string): string[] {
  if (!e.repeat_unit) return []
  const n = Math.max(1, e.repeat_every), day = +e.starts_on.slice(8), month = +e.starts_on.slice(5, 7)
  const rule = ['FREQ=' + { day: 'DAILY', week: 'WEEKLY', month: 'MONTHLY', year: 'YEARLY' }[e.repeat_unit], 'INTERVAL=' + n]
  if (e.repeat_unit === 'week') rule.push('WKST=SU', 'BYDAY=' + (e.repeat_days.length ? [...e.repeat_days].sort() : [at(e.starts_on).getUTCDay()]).map((x) => DAYS[x]).join(','))
  // The 29th to 31st fall on the last day of shorter months, as they do in the app.
  const late = (to: number) => 'BYMONTHDAY=' + Array.from({ length: to - 27 }, (_, i) => 28 + i).join(',')
  if (e.repeat_unit === 'month') rule.push(day > 28 ? late(day) : 'BYMONTHDAY=' + day, ...(day > 28 ? ['BYSETPOS=-1'] : []))
  if (e.repeat_unit === 'year' && month === 2 && day === 29) rule.push('BYMONTH=2', late(29), 'BYSETPOS=-1')
  if (e.repeat_until) rule.push('UNTIL=' + (e.start_time ? zonedToUtc(e.repeat_until, e.start_time, tz).toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z' : compact(e.repeat_until)))
  const out = ['RRULE:' + rule.join(';')]
  if (e.skipped.length) out.push(e.start_time ? `EXDATE;TZID=${tz}:` + e.skipped.map((d) => compact(d) + 'T' + hm(e.start_time!).replace(':', '') + '00').join(',') : 'EXDATE;VALUE=DATE:' + e.skipped.map(compact).join(','))
  return out
}

export function colorOf(e: AppEvent, look: Look): string {
  const type = e.type_id ? look.types.get(e.type_id) : null
  return e.color ?? type ?? (e.member_ids.length > 1 ? look.both : look.people.get(e.member_ids[0]) ?? 'stone')
}

export const NOTE = 'Added from the family planner. Make changes there: edits made here are replaced.'

export function toGoogle(e: AppEvent, look: Look, tz: string): GoogleBody {
  const timed = !!e.start_time
  const time = (d: string, t: string) => ({ dateTime: `${d}T${hm(t)}:00`, timeZone: tz })
  const description = [e.notes.trim(), e.guests.trim() && 'Guests: ' + e.guests.trim(), e.travel_minutes && `${e.travel_minutes} minutes to get there`, NOTE].filter(Boolean).join('\n\n')
  return {
    id: googleId(e.id), status: 'confirmed', summary: e.title, location: e.location, description,
    start: timed ? time(e.starts_on, e.start_time!) : { date: e.starts_on },
    end: timed ? time(e.ends_on, e.end_time ?? e.start_time!) : { date: addDays(e.ends_on, 1) },
    recurrence: recurrence(e, tz), colorId: COLOR_IDS[colorOf(e, look)] ?? '8',
    extendedProperties: { private: { planner: e.household_id, plannerId: e.id } },
  }
}

/** `hash` is the exact text last sent, so any change at all is noticed. */
export type Step = { kind: 'insert' | 'update'; event: AppEvent; body: GoogleBody; hash: string } | { kind: 'delete'; id: string }

/** Decides what to send to Google. Google is brought back in line if someone changed an app event there. */
export function plan(events: AppEvent[], masters: Master[], pushed: Pushed[], look: Look, tz: string): Step[] {
  const inGoogle = new Map(masters.map((m) => [m.id, m])), sent = new Map(pushed.map((p) => [p.event_id, p])), steps: Step[] = []
  for (const event of events) {
    const body = toGoogle(event, look, tz), h = JSON.stringify(body), g = inGoogle.get(body.id), p = sent.get(event.id)
    if (!g) steps.push({ kind: 'insert', event, body, hash: h })
    else if (g.status === 'cancelled' || !p || p.hash !== h || p.etag !== g.etag) steps.push({ kind: 'update', event, body, hash: h })
  }
  const kept = new Set(events.map((e) => googleId(e.id)))
  for (const m of masters) if (m.status !== 'cancelled' && !kept.has(m.id)) steps.push({ kind: 'delete', id: m.id })
  return steps
}

/** One event added in Google, as the app shows it. Times arrive already in the household's time zone. */
export function fromGoogle(g: GoogleItem): Mirror | null {
  if (g.status === 'cancelled' || g.extendedProperties?.private?.planner || !g.start || !g.end) return null
  const base = { id: g.id, title: g.summary?.trim() || '(No title)', location: g.location ?? '', notes: g.description ?? '', link: g.htmlLink ?? '' }
  if (g.start.date) return { ...base, starts_on: g.start.date, ends_on: g.end.date ? addDays(g.end.date, -1) : g.start.date, start_time: null, end_time: null }
  if (!g.start.dateTime || !g.end.dateTime) return null
  let ends_on = g.end.dateTime.slice(0, 10), end_time: string | null = g.end.dateTime.slice(11, 16)
  const starts_on = g.start.dateTime.slice(0, 10)
  if (end_time === '00:00' && ends_on > starts_on) { ends_on = addDays(ends_on, -1); end_time = null }
  return { ...base, starts_on, ends_on: ends_on < starts_on ? starts_on : ends_on, start_time: g.start.dateTime.slice(11, 16), end_time }
}

/** Plain-language explanation for the More screen. */
export function explain(status: number, where: string, robot: string): string {
  if (status === 404) return `The calendar couldn’t be found. In Google Calendar, check it is shared with ${robot}.`
  if (status === 403) return `The calendar is shared, but changes aren’t allowed. Share it with ${robot} using “Make changes to events”.`
  if (status === 401) return 'Google didn’t accept the robot’s key. It may need a new key in Supabase.'
  if (status === 429) return 'Google asked to slow down. It will try again shortly.'
  return `Google Calendar had a problem (${where}, ${status}). It will try again.`
}
