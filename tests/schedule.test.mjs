import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addMonths, describeRepeat, eventsOn, lands, minusMinutes, nextLanding, occurrence, weekday } from '../src/lib/dates.ts'
import { HOLIDAYS, holidaysOn } from '../src/lib/holidays.ts'

const R = (unit, every = 1, days = [], until = null) => ({ repeat_unit: unit, repeat_every: every, repeat_days: days, repeat_until: until })
const ev = (x) => ({ title: 'E', start_time: null, skipped: [], ends_on: x.starts_on, ...R(null), ...x })

test('daily, weekly, every other week, chosen weekdays and end dates', () => {
  assert.equal(weekday('2026-12-14'), 1)
  assert.ok(lands(R('day', 3), '2026-12-14', '2026-12-17')); assert.ok(!lands(R('day', 3), '2026-12-14', '2026-12-16'))
  assert.ok(lands(R('week'), '2026-12-14', '2027-01-04')); assert.ok(!lands(R('week'), '2026-12-14', '2026-12-15'))
  assert.ok(!lands(R('week', 2), '2026-12-14', '2026-12-21')); assert.ok(lands(R('week', 2), '2026-12-14', '2026-12-28'))
  const mwf = R('week', 2, [1, 3, 5])
  assert.deepEqual(['14', '16', '18', '21', '23', '28', '30'].filter((d) => lands(mwf, '2026-12-14', '2026-12-' + d)), ['14', '16', '18', '28', '30'])
  assert.ok(!lands(R('day', 1, [], '2026-12-20'), '2026-12-14', '2026-12-21')); assert.ok(!lands(R('day'), '2026-12-14', '2026-12-13'))
})
test('months and years handle short months and leap days without drifting', () => {
  assert.ok(lands(R('month'), '2026-01-31', '2026-02-28')); assert.ok(lands(R('month'), '2026-01-31', '2026-03-31')); assert.ok(!lands(R('month'), '2026-01-31', '2026-03-28'))
  assert.ok(lands(R('year'), '2024-02-29', '2025-02-28')); assert.ok(lands(R('year'), '2024-02-29', '2028-02-29')); assert.ok(!lands(R('year'), '2024-02-29', '2028-02-28'))
  assert.ok(lands(R('month', 3), '2026-11-30', '2027-02-28')); assert.equal(addMonths('2026-11-30', 3), '2027-02-28'); assert.equal(addMonths('2026-01-31', -2), '2025-11-30')
  assert.equal(nextLanding(R('week', 1, [], '2026-12-20'), '2026-12-14', '2026-12-14'), null)
})
test('multi-day events cover each day, and skipped ones disappear whole', () => {
  const trip = ev({ starts_on: '2026-12-29', ends_on: '2027-01-02' })
  assert.equal(occurrence(trip, '2027-01-01'), '2026-12-29'); assert.equal(occurrence(trip, '2027-01-03'), null)
  const camp = ev({ starts_on: '2026-12-04', ends_on: '2026-12-06', ...R('week'), skipped: ['2026-12-11'] })
  assert.equal(occurrence(camp, '2026-12-12'), null); assert.equal(occurrence(camp, '2026-12-19'), '2026-12-18')
  assert.deepEqual(eventsOn([ev({ starts_on: '2026-12-14', start_time: '15:00', title: 'b' }), ev({ starts_on: '2026-12-14', title: 'a' })], '2026-12-14').map((o) => o.event.title), ['a', 'b'])
})
test('holidays fall on the right days', () => {
  const on = (id, y) => HOLIDAYS.find((h) => h.id === id).date(y)
  assert.deepEqual([on('easter', 2026), on('easter', 2027), on('thanksgiving', 2026), on('memorial', 2027), on('labor', 2026), on('mothers', 2027), on('mlk', 2027)], ['2026-04-05', '2027-03-28', '2026-11-26', '2027-05-31', '2026-09-07', '2027-05-09', '2027-01-18'])
  assert.deepEqual(holidaysOn('2026-12-25', ['christmas']), ['Christmas Day']); assert.deepEqual(holidaysOn('2026-12-25', []), [])
})
test('plain-language descriptions', () => {
  assert.equal(describeRepeat(R('week', 2)), 'Every other week'); assert.equal(describeRepeat(R('month', 3)), 'Every 3 months'); assert.equal(describeRepeat(R('week', 1, [4, 2])), 'Every week on Tuesday, Thursday')
  assert.equal(minusMinutes('00:10', 30), '23:40')
})

test('the 2nd Sunday, the 3rd Thursday and the last Friday', () => {
  const nth = (unit, n, day, every = 1) => ({ ...R(unit, every, [day]), repeat_nth: n })
  const year = (r, start) => { const out = []; for (let d = start; d && d < '2028-01-01'; d = nextLanding(r, start, d)) if (lands(r, start, d)) out.push(d); return out }
  assert.deepEqual(year(nth('month', 2, 0), '2027-01-10').slice(0, 5), ['2027-01-10', '2027-02-14', '2027-03-14', '2027-04-11', '2027-05-09'])
  assert.deepEqual(year(nth('month', 3, 4, 3), '2027-01-21'), ['2027-01-21', '2027-04-15', '2027-07-15', '2027-10-21'])
  assert.deepEqual(year(nth('month', -1, 5), '2027-01-29').slice(0, 5), ['2027-01-29', '2027-02-26', '2027-03-26', '2027-04-30', '2027-05-28'])
  assert.equal(nextLanding(nth('year', 4, 4), '2026-11-26', '2026-11-26'), '2027-11-25')
  // A start date that isn't on the pattern waits for the first one that is.
  assert.equal(nextLanding(nth('month', 1, 1), '2027-01-20', '2027-01-19'), '2027-02-01')
  assert.equal(describeRepeat(nth('month', 2, 0)), 'Every month on the 2nd Sunday'); assert.equal(describeRepeat(nth('year', 4, 4), '2026-11-26'), 'Every year on the 4th Thursday of November')
  assert.equal(describeRepeat(nth('month', -1, 5, 2)), 'Every other month on the last Friday')
})
