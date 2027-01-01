import { test } from 'node:test'
import assert from 'node:assert/strict'
import { apply, changeEvent, dragged, inverse } from '../src/lib/changes.ts'
import { occurrence } from '../src/lib/dates.ts'
import { remindMinutes } from '../supabase/functions/reminders/when.ts'

const ev = (x) => ({ id: 'e', household_id: 'h', title: 'E', starts_on: '2027-01-10', ends_on: '2027-01-10', start_time: '16:00', end_time: '17:30', travel_minutes: null, remind_minutes: 30, repeat_unit: null, repeat_every: 1, repeat_days: [], repeat_until: null, repeat_nth: null, skipped: [], ...x })
const drop = (e, date, shift, time, scope = 'all') => { const rows = { events: [e], tasks: [] }, ops = changeEvent(rows, e, date, dragged(e, date, shift, time).edited, scope); return { rows, ops, after: apply(rows, ops).events } }

test('dropping on another day keeps the time and length, and can be undone', () => {
  const trip = ev({ ends_on: '2027-01-14', start_time: null, end_time: null }), { rows, ops, after } = drop(trip, '2027-01-10', 3)
  assert.deepEqual([after[0].starts_on, after[0].ends_on], ['2027-01-13', '2027-01-17'])
  assert.deepEqual(apply(apply(rows, ops), inverse(rows, ops)).events, [trip])
})
test('dropping at another time keeps the length and stays within the day', () => {
  const at = (time, x) => { const e = dragged(ev(x), '2027-01-10', 0, time).edited; return [e.start_time, e.end_time] }
  assert.deepEqual(at('09:15'), ['09:15', '10:45'])
  assert.deepEqual(at('23:45'), ['22:15', '23:45'])
  assert.deepEqual(at('09:15', { end_time: null }), ['09:15', undefined])
})
test('a reminder at a chosen time of day stays at that time', () => {
  const e = ev({ remind_minutes: remindMinutes(1, '18:00', '16:00') })
  assert.equal(dragged(e, '2027-01-10', 0, '09:00').edited.remind_minutes, remindMinutes(1, '18:00', '09:00'))
  assert.equal(dragged(ev({}), '2027-01-10', 0, '09:00').edited.remind_minutes, undefined)
})
test('repeating events move one, or the whole pattern', () => {
  const weekly = ev({ repeat_unit: 'week', repeat_days: [0] })
  const one = drop(weekly, '2027-01-17', 1, undefined, 'one').after
  assert.equal(occurrence(one.find((x) => x.id === 'e'), '2027-01-17'), null); assert.equal(one.find((x) => x.id !== 'e').starts_on, '2027-01-18')
  const all = drop(weekly, '2027-01-17', 1).after[0]
  assert.equal(occurrence(all, '2027-01-25'), '2027-01-25'); assert.equal(occurrence(all, '2027-01-24'), null)
  const second = drop(ev({ repeat_unit: 'month', repeat_days: [0], repeat_nth: 2 }), '2027-02-14', 2).after[0] // to the 3rd Tuesday
  assert.deepEqual([second.repeat_nth, second.repeat_days], [3, [2]]); assert.equal(occurrence(second, '2027-02-16'), '2027-02-16')
  assert.ok(dragged(ev({ repeat_unit: 'week', repeat_days: [1, 2, 3, 4, 5] }), '2027-01-12', 1).justOne)
  assert.ok(!dragged(ev({ repeat_unit: 'week', repeat_days: [1, 2, 3, 4, 5] }), '2027-01-12', 0, '09:00').justOne)
})
