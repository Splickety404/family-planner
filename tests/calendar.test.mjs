// Google Calendar copy: repeat rules, colors, and what gets sent.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { colorOf, fromGoogle, googleId, plan, recurrence, toGoogle, zonedToUtc } from '../supabase/functions/calendar-sync/plan.ts'

const TZ = 'America/Chicago'
const ev = (x) => ({ id: '0b6f8c1e-2d3a-4b5c-8d9e-0f1a2b3c4d5e', household_id: 'h', title: 'E', starts_on: '2026-12-14', ends_on: '2026-12-14', start_time: null, end_time: null, type_id: null, member_ids: [], color: null, location: '', notes: '', guests: '', travel_minutes: null, repeat_unit: null, repeat_every: 1, repeat_days: [], repeat_until: null, skipped: [], ...x })
const look = { types: new Map([['school', 'sky'], ['plain', null]]), people: new Map([['a', 'sage'], ['b', 'blush']]), both: 'gold' }

test('times convert correctly, including daylight saving', () => {
  assert.equal(zonedToUtc('2026-12-14', '09:00', TZ).toISOString(), '2026-12-14T15:00:00.000Z')
  assert.equal(zonedToUtc('2026-07-04', '09:00', TZ).toISOString(), '2026-07-04T14:00:00.000Z')
  assert.equal(zonedToUtc('2027-03-14', '23:30', TZ).toISOString(), '2027-03-15T04:30:00.000Z')
})
test('repeat rules match the app', () => {
  assert.deepEqual(recurrence(ev({}), TZ), [])
  assert.deepEqual(recurrence(ev({ repeat_unit: 'week', repeat_every: 2 }), TZ), ['RRULE:FREQ=WEEKLY;INTERVAL=2;WKST=SU;BYDAY=MO'])
  assert.deepEqual(recurrence(ev({ repeat_unit: 'week', repeat_days: [4, 2] }), TZ), ['RRULE:FREQ=WEEKLY;INTERVAL=1;WKST=SU;BYDAY=TU,TH'])
  assert.deepEqual(recurrence(ev({ starts_on: '2026-01-31', repeat_unit: 'month' }), TZ), ['RRULE:FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=28,29,30,31;BYSETPOS=-1'])
  assert.deepEqual(recurrence(ev({ starts_on: '2026-01-15', repeat_unit: 'month', repeat_every: 3 }), TZ), ['RRULE:FREQ=MONTHLY;INTERVAL=3;BYMONTHDAY=15'])
  assert.deepEqual(recurrence(ev({ starts_on: '2028-02-29', repeat_unit: 'year' }), TZ), ['RRULE:FREQ=YEARLY;INTERVAL=1;BYMONTH=2;BYMONTHDAY=28,29;BYSETPOS=-1'])
  assert.deepEqual(recurrence(ev({ repeat_unit: 'day', repeat_until: '2026-12-31', skipped: ['2026-12-25'] }), TZ), ['RRULE:FREQ=DAILY;INTERVAL=1;UNTIL=20261231', 'EXDATE;VALUE=DATE:20261225'])
  assert.deepEqual(recurrence(ev({ start_time: '19:30', repeat_unit: 'day', repeat_until: '2026-12-31', skipped: ['2026-12-25', '2026-12-26'] }), TZ),
    ['RRULE:FREQ=DAILY;INTERVAL=1;UNTIL=20270101T013000Z', `EXDATE;TZID=${TZ}:20261225T193000,20261226T193000`])
})
test('weekday-of-the-month repeats use the same words Google does', () => {
  assert.deepEqual(recurrence(ev({ repeat_unit: 'month', repeat_days: [0], repeat_nth: 2 }), TZ), ['RRULE:FREQ=MONTHLY;INTERVAL=1;BYDAY=2SU'])
  assert.deepEqual(recurrence(ev({ starts_on: '2026-11-26', repeat_unit: 'year', repeat_days: [5], repeat_nth: -1 }), TZ), ['RRULE:FREQ=YEARLY;INTERVAL=1;BYMONTH=11;BYDAY=-1FR'])
})
test('colors follow event, then type, then person', () => {
  assert.equal(colorOf(ev({ color: 'plum', type_id: 'school' }), look), 'plum')
  assert.equal(colorOf(ev({ type_id: 'school', member_ids: ['a'] }), look), 'sky')
  assert.equal(colorOf(ev({ type_id: 'plain', member_ids: ['b'] }), look), 'blush')
  assert.equal(colorOf(ev({ member_ids: ['a', 'b'] }), look), 'gold')
  assert.equal(colorOf(ev({}), look), 'stone')
})
test('an event becomes a Google event', () => {
  assert.equal(googleId('0B6F8C1E-2d3a-4b5c-8d9e-0f1a2b3c4d5e'), '0b6f8c1e2d3a4b5c8d9e0f1a2b3c4d5e')
  const allDay = toGoogle(ev({ ends_on: '2026-12-16', guests: 'Grandma', notes: 'Bring chairs' }), look, TZ)
  assert.deepEqual([allDay.start, allDay.end], [{ date: '2026-12-14' }, { date: '2026-12-17' }])
  assert.match(allDay.description, /^Bring chairs\n\nGuests: Grandma\n\nAdded from the family planner/)
  const timed = toGoogle(ev({ start_time: '09:00', end_time: '10:30', member_ids: ['a'] }), look, TZ)
  assert.deepEqual([timed.start, timed.end, timed.colorId], [{ dateTime: '2026-12-14T09:00:00', timeZone: TZ }, { dateTime: '2026-12-14T10:30:00', timeZone: TZ }, '2'])
  assert.deepEqual(toGoogle(ev({ start_time: '09:00' }), look, TZ).end, { dateTime: '2026-12-14T09:00:00', timeZone: TZ })
})
test('only real changes are sent, and edits made in Google are put back', () => {
  const a = ev({}), b = ev({ id: '11111111-2222-4333-8444-555555555555', title: 'B' }), body = (e) => toGoogle(e, look, TZ)
  const sent = (e, etag = 'x') => ({ event_id: e.id, hash: JSON.stringify(body(e)), etag })
  const m = (e, etag = 'x', status = 'confirmed') => ({ id: googleId(e.id), etag, status })
  const kinds = (steps) => steps.map((s) => s.kind + ':' + (s.event?.title ?? s.id))
  assert.deepEqual(kinds(plan([a, b], [], [], look, TZ)), ['insert:E', 'insert:B'])
  assert.deepEqual(kinds(plan([a, b], [m(a), m(b)], [sent(a), sent(b)], look, TZ)), [])
  assert.deepEqual(kinds(plan([{ ...a, title: 'New' }, b], [m(a), m(b)], [sent(a), sent(b)], look, TZ)), ['update:New'])
  assert.deepEqual(kinds(plan([a, b], [m(a, 'edited in google'), m(b)], [sent(a), sent(b)], look, TZ)), ['update:E'])
  assert.deepEqual(kinds(plan([a, b], [m(a, 'x', 'cancelled'), m(b)], [sent(a), sent(b)], look, TZ)), ['update:E'])
  assert.deepEqual(kinds(plan([a], [m(a), m(b)], [sent(a), sent(b)], look, TZ)), ['delete:' + googleId(b.id)])
  assert.deepEqual(kinds(plan([a], [m(a), m(b, 'x', 'cancelled')], [sent(a)], look, TZ)), [])
  const lookChanged = { ...look, people: new Map([['a', 'teal']]) }, c = ev({ member_ids: ['a'] })
  assert.deepEqual(kinds(plan([c], [m(c)], [sent(c)], lookChanged, TZ)), ['update:E'])
})
test('Google events are read in, and the app’s own copies are left out', () => {
  assert.equal(fromGoogle({ id: 'x', status: 'confirmed', start: { date: '2026-12-14' }, end: { date: '2026-12-15' }, extendedProperties: { private: { planner: 'h' } } }), null)
  assert.equal(fromGoogle({ id: 'x', status: 'cancelled', start: { date: '2026-12-14' }, end: { date: '2026-12-15' } }), null)
  assert.deepEqual(fromGoogle({ id: 'x', summary: 'Trip', start: { date: '2026-12-14' }, end: { date: '2026-12-17' }, htmlLink: 'L' }),
    { id: 'x', title: 'Trip', location: '', notes: '', link: 'L', starts_on: '2026-12-14', ends_on: '2026-12-16', start_time: null, end_time: null })
  assert.deepEqual(fromGoogle({ id: 'y', start: { dateTime: '2026-12-14T22:00:00-06:00' }, end: { dateTime: '2026-12-15T00:00:00-06:00' } }),
    { id: 'y', title: '(No title)', location: '', notes: '', link: '', starts_on: '2026-12-14', ends_on: '2026-12-14', start_time: '22:00', end_time: null })
  assert.deepEqual(fromGoogle({ id: 'z', summary: 'Dentist', start: { dateTime: '2026-12-14T09:00:00-06:00' }, end: { dateTime: '2026-12-14T09:45:00-06:00' } }).end_time, '09:45')
})
