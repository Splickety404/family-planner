// Tasks with a time of day and a reminder.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { completeTask, moveTask } from '../src/lib/changes.ts'
import { byTime, canTime } from '../src/ui/app.ts'
import { due } from '../supabase/functions/reminders/when.ts'
import { A, read, setup } from './helpers.mjs'

const people = [{ id: 'a', user_id: 'ua', display_name: 'Alex', event_reminders: true, morning_summary: true }, { id: 'b', user_id: 'ub', display_name: 'Sam', event_reminders: true, morning_summary: true }, { id: 'k', user_id: null, display_name: 'Kid', event_reminders: true, morning_summary: true }]
const call = (x = {}) => ({ id: 't', title: 'Call the vet', due: '2027-01-05', due_time: '15:00', remind_minutes: 5, done_at: null, member_ids: ['a'], ...x })
const run = (now, todo, who = people) => due(new Date(now), new Date(+new Date(now) - 5 * 60000), 'America/Chicago', [], [todo], who)

test('a task’s reminder goes out once, 5 minutes before, to whoever it’s for', () => {
  // 3 pm Central is 21:00 UTC.
  assert.deepEqual(run('2027-01-05T20:50:00Z', call()), []); assert.deepEqual(run('2027-01-05T21:00:00Z', call()), [])
  assert.deepEqual(run('2027-01-05T20:55:00Z', call()), [{ key: 'task:t:2027-01-05:15:00:5', to: ['a'], title: 'Call the vet', body: 'Due today at 3 pm', url: './#tasks' }])
  assert.equal(run('2027-01-05T21:00:00Z', call({ remind_minutes: 0 })).length, 1)
  assert.equal(run('2027-01-04T21:00:00Z', call({ remind_minutes: 1440 }))[0].body, 'Due tomorrow at 3 pm')
  assert.deepEqual(run('2027-01-05T20:55:00Z', call({ member_ids: ['k'] }))[0].to, ['a', 'b'])
})
test('nothing goes out without a time or a reminder, once it’s done, or to someone who turned reminders off', () => {
  for (const x of [{ due_time: null }, { remind_minutes: null }, { due_time: undefined, remind_minutes: undefined }, { done_at: 'x' }, { due: null }]) assert.deepEqual(run('2027-01-05T20:55:00Z', call(x)), [])
  assert.deepEqual(run('2027-01-05T20:55:00Z', call(), people.map((p) => ({ ...p, event_reminders: false }))), [])
})
test('the time and reminder carry to the next one, and follow a moved one', () => {
  const t = call({ repeat_unit: 'week', repeat_every: 1, repeat_days: [], repeat_until: null, repeat_from: 'due', repeat_anchor: null }), next = completeTask({ tasks: [t], task_steps: [] }, t, 'a', '2027-01-05').ops[1].row
  assert.deepEqual([next.due, next.due_time, next.remind_minutes], ['2027-01-12', '15:00', 5])
  assert.equal(run('2027-01-06T20:55:00Z', { ...t, ...moveTask(t, '2027-01-06')[0].row }).length, 1)
})
test('timed tasks come first, in order, and the app waits for the database', () => {
  assert.deepEqual([{ i: 1 }, { i: 2, due_time: '15:00' }, { i: 3, due_time: null }, { i: 4, due_time: '08:30' }].sort(byTime).map((t) => t.i), [4, 2, 1, 3])
  assert.ok(!canTime({ rows: { tasks: [{ id: 'x' }] } })); assert.ok(canTime({ rows: { tasks: [{ id: 'x', due_time: null }] } }))
})
test('the database keeps both, and the reminders program can read tasks before and after the step is run', async () => {
  const { db, as, h } = await setup(), ask = async () => (await db.query(`select left(to_jsonb(t)->>'due_time', 5) due_time, (to_jsonb(t)->>'remind_minutes')::int remind_minutes from public.tasks t`)).rows[0]
  await as(A, `insert into public.tasks (household_id, title, due, due_time, remind_minutes) values ('${h}', 'Call', '2027-01-05', '15:00', 5)`)
  assert.deepEqual(await ask(), { due_time: '15:00', remind_minutes: 5 }); await assert.rejects(as(A, 'update public.tasks set remind_minutes = -5'))
  await db.exec(await read('../supabase/migrations/0018_task_times.sql')); assert.equal((await ask()).due_time, '15:00')
  await db.exec('alter table public.tasks drop column due_time, drop column remind_minutes'); assert.deepEqual(await ask(), { due_time: null, remind_minutes: null })
})
