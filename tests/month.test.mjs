import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cut, weekBars } from '../src/lib/month.ts'

const ev = (id, starts_on, ends_on = starts_on, x = {}) => ({ id, title: id, starts_on, ends_on, start_time: null, repeat_unit: null, repeat_every: 1, repeat_days: [], repeat_until: null, skipped: [], ...x })
const show = (bars) => bars.map((b) => [b.text, b.from, b.days, b.lane, (b.before ? '<' : '') + (b.after ? '>' : '')])

test('an event over several days is one bar, carried into the next week', () => {
  const trip = ev('Trip', '2027-08-18', '2027-08-24') // Wednesday to Tuesday
  assert.deepEqual(show(weekBars([trip], '2027-08-15', [], [])), [['Trip', 3, 4, 0, '>']])
  assert.deepEqual(show(weekBars([trip], '2027-08-22', [], [])), [['Trip', 0, 3, 0, '<']])
  assert.deepEqual(weekBars([trip], '2027-08-29', [], []), [])
})
test('bars never share a spot, and short ones fill the gaps', () => {
  const bars = weekBars([ev('A', '2027-08-16'), ev('Trip', '2027-08-16', '2027-08-18'), ev('Camp', '2027-08-18', '2027-08-20'), ev('B', '2027-08-19')], '2027-08-15', [{ day: '2027-08-16', id: 'h', text: 'Holiday' }], [{ day: '2027-08-20', id: 't', text: 'Task' }])
  const spots = bars.flatMap((b) => Array.from({ length: b.days }, (_, i) => `${b.lane}:${b.from + i}`))
  assert.equal(new Set(spots).size, spots.length)
  assert.deepEqual(show(bars), [['Trip', 1, 3, 0, ''], ['Camp', 3, 3, 1, ''], ['Holiday', 1, 1, 1, ''], ['A', 1, 1, 2, ''], ['B', 4, 1, 0, ''], ['Task', 5, 1, 0, '']])
})
test('repeating trips stay separate bars', () => {
  const daily = ev('Shift', '2027-08-16', '2027-08-16', { repeat_unit: 'day' })
  assert.equal(weekBars([daily], '2027-08-15', [], []).length, 6)
})
test('names are cut with a dash, never longer than the room', () => {
  const w = (s) => [...s].length
  assert.equal(cut('Dentist', 7, w), 'Dentist'); assert.equal(cut('Dentist appointment', 9, w), 'Dentist-'); assert.equal(cut('Dentist appointment', 10, w), 'Dentist a-')
  assert.equal(cut('School drop-off', 13, w), 'School drop-'); assert.equal(cut('🎂🎂🎂', 2, w), '🎂-'); assert.equal(cut('Dentist', 0, w), '')
})
