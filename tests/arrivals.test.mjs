// Events someone else added: who sees them as new, and where they land.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { landings, newest, unseen } from '../src/lib/arrivals.ts'
import { changeEvent } from '../src/lib/changes.ts'
import { weekBars } from '../src/lib/month.ts'
import { A, B, HELPER, setup } from './helpers.mjs'

const ev = (id, starts_on, x = {}) => ({ id, title: id, starts_on, ends_on: starts_on, start_time: null, repeat_unit: null, repeat_every: 1, repeat_days: [], repeat_until: null, skipped: [], member_ids: [], added_by: 'sam', created_at: '2027-01-05T10:00:00+00:00', ...x })
const rows = (events, seen = '2027-01-04T10:00:00+00:00') => ({ events, tasks: [], member_prefs: [{ id: 'alex', widgets: [], events_seen_at: seen }] })
const names = (r) => unseen(r, 'alex').map((e) => e.id)

test('only later events from someone else are new', () => {
  assert.deepEqual(names(rows([ev('new', '2027-01-09'), ev('mine', '2027-01-09', { added_by: 'alex' }), ev('old', '2027-01-09', { created_at: '2027-01-03T10:00:00+00:00' }), ev('server', '2027-01-09', { added_by: null })])), ['new'])
  assert.deepEqual(names(rows([ev('new', '2027-01-09')])), ['new'])
  assert.deepEqual(unseen({ events: [ev('new', '2027-01-09')], member_prefs: [{ id: 'alex', widgets: [] }] }, 'alex'), [], 'before the database step')
  const both = [ev('a', '2027-01-09', { created_at: '2027-01-05T10:00:00.5+00:00' }), ev('b', '2027-01-09')]
  assert.deepEqual(names(rows(both, newest(both))), [], 'once shown, not again')
})
test('changing one day of an older repeating event is not a new event', () => {
  const club = ev('club', '2027-01-04', { repeat_unit: 'week', created_at: '2027-01-01T10:00:00+00:00' }), r = rows([club])
  for (const scope of ['one', 'next']) assert.equal(changeEvent(r, club, '2027-01-11', { starts_on: '2027-01-12', ends_on: '2027-01-12' }, scope)[0].row.created_at, club.created_at)
})
test('a repeating event lands on every day of its first month only, and events go in date order', () => {
  const list = landings([ev('late', '2027-02-02'), ev('weekly', '2027-01-15', { repeat_unit: 'week', skipped: ['2027-01-22'] }), ev('early', '2027-01-03')])
  assert.deepEqual(list.map((l) => [l.event.id, l.month, l.dates]), [['early', '2027-01-01', ['2027-01-03']], ['weekly', '2027-01-01', ['2027-01-15', '2027-01-29']], ['late', '2027-02-01', ['2027-02-02']]])
  assert.deepEqual(landings([ev('moved on', '2027-01-29', { repeat_unit: 'week', skipped: ['2027-01-29'] })])[0].dates, ['2027-02-05', '2027-02-12', '2027-02-19', '2027-02-26'])
  assert.deepEqual(landings([ev('gone', '2027-01-29', { repeat_unit: 'week', repeat_until: '2027-01-30', skipped: ['2027-01-29'] })]), [])
  assert.deepEqual(landings([ev('trip', '2027-01-30', { ends_on: '2027-02-03' })])[0].dates, ['2027-01-30'])
})
test('a new event on a full day can be brought to the top row', () => {
  const day = ['a', 'b', 'c', 'd', 'e'].map((id, i) => ev(id, '2027-01-05', { start_time: `0${i + 1}:00` }))
  const lane = (top) => weekBars(day, '2027-01-03', [], [], top).find((b) => b.text === 'e').lane
  assert.equal(lane(), 4); assert.equal(lane(new Set(['e'])), 0)
})
test('the database records who added an event, and each person keeps their own place', async () => {
  const { db, as, h } = await setup(), member = async (u) => (await db.query(`select id from public.members where user_id = '${u}'`)).rows[0].id
  const [a, b] = [await member(A), await member(B)], add = (who, extra = '', value = '') => as(who, `insert into public.events (household_id, title, starts_on, ends_on${extra}) values ('${h}', 'Dentist', '2027-02-01', '2027-02-01'${value}) returning added_by, created_at > (select events_seen_at from public.member_prefs limit 1) as later`)
  assert.deepEqual((await add(A)).rows[0], { added_by: a, later: true })
  assert.equal((await add(B, ', added_by', `, '${a}'`)).rows[0].added_by, b, 'nobody can add one in another name')
  await db.exec(`select set_config('test.uid', '', false); insert into public.events (household_id, title, starts_on, ends_on) values ('${h}', 'Server', '2027-02-01', '2027-02-01')`)
  assert.equal((await db.query(`select added_by from public.events where title = 'Server'`)).rows[0].added_by, null)
  await as(A, `update public.member_prefs set events_seen_at = '2030-01-01'`)
  assert.equal((await db.query(`select count(*)::int n from public.member_prefs where events_seen_at > '2029-01-01'`)).rows[0].n, 1)
  assert.equal((await as(HELPER, 'select * from public.events')).rows.length, 0)
})
