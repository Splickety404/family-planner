// Workouts: typed intervals, timing, sets and last time, the ready-made week, and who can see a log.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { apply, completeTask } from '../src/lib/changes.ts'
import { weekday } from '../src/lib/dates.ts'
import { exercise } from '../src/lib/exercises.ts'
import { addWeek, lastTime, logged, logId, logSet, minutes, nextMonday, partAt, readParts, total, WEEK_PLAN, writeParts } from '../src/lib/workouts.ts'
import { A, B, HELPER, setup } from './helpers.mjs'

test('intervals are read the way people write them', () => {
  assert.deepEqual(readParts('walk 5 mins, run 3 mins, walk 5 mins'), { parts: [{ say: 'Walk', seconds: 300 }, { say: 'Run', seconds: 180 }, { say: 'Walk', seconds: 300 }], bad: [] })
  assert.deepEqual(readParts('rest 1 min\nplank 1 minute\n30 sec sit ups\nRun 1 min 30 sec\nJog for 1:15\nHop 45s\n20 seconds').parts.map((p) => [p.say, p.seconds]), [['Rest', 60], ['Plank', 60], ['Sit ups', 30], ['Run', 90], ['Jog', 75], ['Hop', 45], ['Go', 20]])
  assert.deepEqual(readParts('plank\nrun 0 min\nwalk 2 min').bad, ['plank', 'run 0 min'])
  for (const w of WEEK_PLAN) if (w.workout.kind === 'timed') assert.deepEqual(readParts(writeParts(w.workout.parts)).parts, w.workout.parts)
})
test('the timer knows which command it is on, even after a long gap', () => {
  const { parts } = readParts('walk 5 min, run 3 min'), at = (s) => { const p = partAt(parts, s); return [p.at, p.left] }
  assert.deepEqual([at(0), at(299.2), at(300), at(479.9), at(480), at(9999)], [[0, 300], [0, 1], [1, 180], [1, 1], [2, 0], [2, 0]])
})
const bench = { id: '1', name: 'Dumbbell bench press', sets: 3, reps: '8-12', rest: 90 }
const task = (id, x = {}) => ({ id, household_id: 'h', list_id: null, title: 'Push', notes: '', due: '2027-01-04', member_ids: ['me'], priority: 'medium', repeat_unit: 'week', repeat_every: 1, repeat_days: [], repeat_until: null, repeat_from: 'due', repeat_anchor: null, event_id: null, event_date: null, done_at: null, done_by: null, workout: { kind: 'strength', plan: 'p', moves: [bench] }, ...x })
test('sets can be logged, changed and cleared, and next week shows them', () => {
  const t = task('t1'); let rows = { tasks: [t], task_steps: [], workout_logs: [] }
  const log = (task, day, at, done) => { rows = apply(rows, logSet(rows, task, 'me', day, bench, at, done)) }
  log(t, '2027-01-04', 0, [40, 10]); log(t, '2027-01-04', 2, [40, 8]); log(t, '2027-01-04', 0, [45, 9])
  assert.equal(rows.workout_logs.length, 1)
  assert.deepEqual(rows.workout_logs[0].sets['1'].s, [[45, 9], null, [40, 8]])
  assert.equal(lastTime(rows.workout_logs, 'p', bench, logId('t1', 'me')), null, 'today isn’t last time')
  rows = apply(rows, completeTask(rows, t, 'me', '2027-01-04').ops)
  const next = rows.tasks.find((x) => !x.done_at)
  assert.equal(next.due, '2027-01-11'); assert.deepEqual(next.workout, t.workout)
  const last = () => lastTime(rows.workout_logs, 'p', bench, logId(next.id, 'me'))
  assert.deepEqual(last(), { day: '2027-01-04', sets: [[45, 9], [40, 8]] })
  log(next, '2027-01-11', 0, [50, 8]); assert.equal(last().day, '2027-01-04')
  log(next, '2027-01-11', 0, null); assert.deepEqual(logged(rows.workout_logs[1], '1'), [])
  // The same exercise in a different workout is the next best thing.
  assert.equal(lastTime(rows.workout_logs, 'other', { ...bench, id: '9', name: 'dumbbell  Bench Press' }, 'x').day, '2027-01-04')
  assert.equal(lastTime(rows.workout_logs, 'other', { ...bench, id: '9', name: 'bench press' }, 'x'), null, 'the barbell lift is a different one')
  assert.equal(lastTime(rows.workout_logs, 'p', { ...bench, name: 'Something else' }, 'x'), null)
})
test('the ready-made week is five days of about 40 minutes, with a drawing for everything', () => {
  assert.equal(nextMonday('2027-01-01'), '2027-01-04'); assert.equal(nextMonday('2027-01-04'), '2027-01-04'); assert.equal(nextMonday('2027-01-03'), '2027-01-04')
  const tasks = addWeek('h', 'me', '2027-01-04').map((o) => o.row)
  assert.deepEqual(tasks.map((t) => [weekday(t.due), t.workout.kind]), [[1, 'strength'], [2, 'timed'], [3, 'strength'], [4, 'timed'], [5, 'strength']])
  for (const { workout: w } of WEEK_PLAN) {
    // Strength days add a five-minute warm-up.
    const m = w.kind === 'timed' ? total(w.parts) / 60 : minutes(w) + 5
    assert.ok(m >= 35 && m <= 43, `${w.plan} is ${m} minutes`)
    for (const name of w.kind === 'timed' ? w.parts.map((p) => p.say) : w.moves.map((m) => m.name)) assert.ok(exercise(name), name)
  }
})
test('only the person who logged a workout can see or change it', async () => {
  const { db, as, h } = await setup(), id = async (u) => (await db.query(`select id from public.members where user_id = '${u}'`)).rows[0].id, a = await id(A), b = await id(B)
  const add = (who, m) => as(who, `insert into public.workout_logs (household_id, member_id, plan, day, sets) values ('${h}', '${m}', 'p', '2027-01-04', '{"1":{"n":"Row","s":[[40,10]]}}')`)
  await add(A, a); await assert.rejects(add(A, b)); await assert.rejects(add(HELPER, a))
  const seen = async (u) => (await as(u, 'select * from public.workout_logs')).rows.length
  assert.deepEqual([await seen(A), await seen(B), await seen(HELPER)], [1, 0, 0])
  assert.equal((await as(B, `update public.workout_logs set sets = '{}' returning id`)).rows.length, 0)
  assert.equal((await as(A, `update public.workout_logs set sets = '{}' returning id`)).rows.length, 1)
  await assert.rejects(as(A, `update public.workout_logs set member_id = '${b}'`), /permission denied/)
  for (const [, row] of addWeek(h, a, '2027-01-04').map((o) => [o.id, o.row])) await as(A, `insert into public.tasks (id, household_id, title, due, member_ids, repeat_unit, workout) values ('${row.id}', '${h}', '${row.title}', '${row.due}', '{${a}}', 'week', '${JSON.stringify(row.workout).replace(/'/g, "''")}')`)
  await assert.rejects(as(A, `insert into public.tasks (household_id, title, workout) values ('${h}', 'x', '{"kind":"nap"}')`))
  // Running the step twice does no harm.
  await db.exec(await (await import('./helpers.mjs')).read('../supabase/migrations/0015_workouts.sql')); assert.equal(await seen(A), 1)
})
