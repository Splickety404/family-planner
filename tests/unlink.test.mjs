// Leaving Google: every event it had becomes one of the planner's own.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { keep, keepCopies, keptId, lost, plain, readRule, SAVE } from '../supabase/functions/calendar-sync/keep.ts'
import { addDays, lands } from '../supabase/functions/_shared/dates.ts'
import { A, setup } from './helpers.mjs'

const TZ = 'America/Chicago', rule = (r, start = '2026-12-14', time = null) => readRule([].concat(r), start, time, TZ) // a Monday
test('repeat rules the planner shares are kept, and others are not guessed at', () => {
  assert.deepEqual(rule('RRULE:FREQ=WEEKLY;BYDAY=MO,WE'), { repeat_unit: 'week', repeat_every: 1, repeat_days: [1, 3], repeat_until: null, skipped: [] })
  assert.equal(rule('RRULE:FREQ=DAILY;COUNT=5').repeat_until, '2026-12-18')
  assert.equal(rule('RRULE:FREQ=DAILY;UNTIL=20261220T055959Z', '2026-12-14', '09:00').repeat_until, '2026-12-19')
  assert.equal(rule('RRULE:FREQ=DAILY;UNTIL=20261220T120000Z', '2026-12-14', '09:00').repeat_until, '2026-12-19')
  assert.deepEqual(rule(['RRULE:FREQ=YEARLY', `EXDATE;TZID=${TZ}:20271214T090000`], '2026-12-14', '09:00').skipped, ['2027-12-14'])
  for (const r of ['RRULE:FREQ=MONTHLY;BYDAY=2MO', 'RRULE:FREQ=WEEKLY;BYDAY=TU', 'RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=SU,MO', 'RRULE:FREQ=HOURLY', 'RRULE:FREQ=MONTHLY;BYMONTHDAY=-1', 'RRULE:FREQ=DAILY;INTERVAL=100']) assert.equal(rule(r), null, r)
  assert.equal(rule(['RRULE:FREQ=DAILY', 'RDATE:20270101']), null); assert.equal(rule('RRULE:FREQ=MONTHLY', '2026-12-31'), null)
})
const W = { from: '2026-10-05', to: '2028-01-31' }, timed = (d, a = '09:00', b = '10:00') => ({ start: { dateTime: `${d}T${a}:00-06:00`, timeZone: TZ }, end: { dateTime: `${d}T${b}:00-06:00`, timeZone: TZ } })
const whole = (d) => ({ start: { date: d }, end: { date: addDays(d, 1) } })
const copies = (id, summary, days, f = timed) => days.map((d) => ({ id: `${id}_${d}`, recurringEventId: id, summary, status: 'confirmed', ...f(d) }))
const daysOf = (test) => { const out = []; for (let d = W.from; d <= W.to; d = addDays(d, 1)) if (test(d)) out.push(d); return out }

test('everything in Google is kept: single, repeating, moved, removed and odd patterns', async () => {
  const mondays = daysOf((d) => d >= '2026-11-02' && lands({ repeat_unit: 'week', repeat_every: 1, repeat_days: [], repeat_until: null }, '2026-11-02', d)).filter((d) => !['2026-12-28', '2026-11-09'].includes(d))
  const first = daysOf((d) => +d.slice(8) <= 7 && new Date(d + 'T12:00Z').getUTCDay() === 1)
  const moved = { id: 'wk_moved', recurringEventId: 'wk', summary: 'Piano', status: 'confirmed', originalStartTime: { dateTime: '2026-12-28T15:00:00Z' }, ...timed('2026-12-30', '13:00', '14:00') }
  const items = [
    { id: 'one', summary: 'Dentist', status: 'confirmed', location: 'Clinic', description: 'Bring<br>card &amp; form', attendees: [{ self: true, email: 'me' }, { displayName: 'Pat' }], ...timed('2027-01-05') },
    { id: 'old', summary: 'Long ago', status: 'confirmed', ...whole('2019-06-01') },
    { id: 'wk', summary: 'Piano', status: 'confirmed', recurrence: ['RRULE:FREQ=WEEKLY;BYDAY=MO'], ...timed('2026-11-02') }, moved,
    { id: 'wk_gone', recurringEventId: 'wk', status: 'cancelled', originalStartTime: { dateTime: '2026-11-09T15:00:00Z' } },
    { id: 'club', summary: 'Book club', status: 'confirmed', recurrence: ['RRULE:FREQ=MONTHLY;BYDAY=1MO'], ...whole('2026-10-05') },
    { id: 'mine', summary: 'From the app', status: 'confirmed', extendedProperties: { private: { planner: 'h' } }, ...whole('2027-01-01') },
  ]
  const seen = [items[0], ...copies('wk', 'Piano', mondays), moved, ...copies('club', 'Book club', first, whole), items[6]]
  const { events, split } = await keep(items, seen, W, 'h', TZ)
  assert.deepEqual(split, ['club']); assert.deepEqual(events.map((e) => e.title), ['Dentist', 'Long ago', 'Piano', 'Piano'])
  assert.deepEqual([events[0].notes, events[0].guests, events[0].location], ['Bring\ncard & form', 'Pat', 'Clinic'])
  assert.deepEqual([events[2].repeat_unit, events[2].skipped, events[3].starts_on, events[3].start_time], ['week', ['2026-11-09', '2026-12-28'], '2026-12-30', '13:00'])
  assert.ok(lost(seen, events).length > 0) // the club isn't in yet
  events.push(...await keepCopies(seen.filter((c) => c.recurringEventId === 'club'), 'h'))
  assert.deepEqual(lost(seen, events), [])
  // Google shows one date the rule wouldn't: don't trust the rule.
  assert.deepEqual((await keep(items, [...seen, ...copies('wk', 'Piano', ['2026-12-25'])], W, 'h', TZ)).split, ['wk', 'club'])
})
test('kept events save once, belong to the planner and can be edited there', async () => {
  const { db, as, h } = await setup()
  const { events } = await keep([{ id: 'x', summary: 'Swim', status: 'confirmed', recurrence: ['RRULE:FREQ=WEEKLY;BYDAY=TU,TH;COUNT=8'], ...timed('2026-12-15') }, { id: 'y', status: 'confirmed', ...whole('2027-02-01') }],
    copies('x', 'Swim', ['2026-12-15', '2026-12-17', '2026-12-22', '2026-12-24', '2026-12-29', '2026-12-31', '2027-01-05', '2027-01-07']), W, h, TZ)
  for (let i = 0; i < 2; i++) await db.query(SAVE, [JSON.stringify(events)])
  const rows = (await as(A, `select title, starts_on::text, start_time::text, repeat_days, repeat_until::text, skipped, remind_minutes from public.events order by starts_on`)).rows
  assert.deepEqual(rows, [{ title: 'Swim', starts_on: '2026-12-15', start_time: '09:00:00', repeat_days: [2, 4], repeat_until: '2027-01-07', skipped: [], remind_minutes: null }, { title: '(No title)', starts_on: '2027-02-01', start_time: null, repeat_days: [], repeat_until: null, skipped: [], remind_minutes: null }])
  assert.equal((await as(A, `update public.events set title = 'Swim class' where title = 'Swim' returning id`)).rows.length, 1)
  assert.equal(await keptId(h, 'x'), events[0].id); assert.match(events[0].id, /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/)
})
test('web formatting in notes becomes plain text', () => {
  assert.equal(plain('5 < 6 & 7'), '5 < 6 & 7')
  assert.equal(plain('<p>See <a href="https://example.com/a">the form</a></p><ul><li>One</li></ul>'), 'See the form (https://example.com/a)\nOne')
})
