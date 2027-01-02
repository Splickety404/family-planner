// Tasks only some people can see, checked against the real database rules. Also the color list.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addWeek } from '../src/lib/workouts.ts'
import { completeTask } from '../src/lib/changes.ts'
import { COLORS } from '../src/ui/app.ts'
import { A, B, HELPER, read, setup, STRANGER } from './helpers.mjs'

const W = `'{"kind":"strength","plan":"p","moves":[]}'`
const start = async () => {
  const s = await setup(), ids = Object.fromEntries((await s.db.query('select id, user_id from public.members')).rows.map((m) => [m.user_id, m.id]))
  const add = async (who, title, members, more = {}) => (await s.as(who, `insert into public.tasks (household_id, title, member_ids${Object.keys(more).map((k) => ', ' + k).join('')}) values ('${s.h}', '${title}', '{${members.map((m) => ids[m]).join()}}'${Object.values(more).map((v) => ', ' + v).join('')}) returning id, personal`)).rows[0]
  const sees = async (who, table = 'tasks') => (await s.as(who, `select title from public.${table} order by title`)).rows.map((r) => r.title)
  return { ...s, ids, add, sees }
}

test('tasks start out for everyone, workouts for their owner only', async () => {
  const { add, sees } = await start()
  assert.equal((await add(A, 'Trash', [A])).personal, false); assert.equal((await add(A, 'Lift', [A], { workout: W })).personal, true)
  assert.equal((await add(A, 'Shared lift', [A], { workout: W, personal: false })).personal, false); assert.equal((await add(A, 'Anyone lift', [], { workout: W })).personal, false)
  assert.deepEqual(await sees(A), ['Anyone lift', 'Lift', 'Shared lift', 'Trash']); assert.deepEqual(await sees(B), ['Anyone lift', 'Shared lift', 'Trash']); assert.deepEqual(await sees(STRANGER), [])
})
test('a private task and its steps can’t be read, changed or removed by anyone else', async () => {
  const { as, db, h, add, sees } = await start(), t = await add(A, 'Gift', [A], { personal: true }), both = await add(A, 'Trip', [A, B], { personal: true })
  const step = (who, id, title) => as(who, `insert into public.task_steps (household_id, task_id, title) values ('${h}', '${id}', '${title}')`)
  await step(A, t.id, 'Wrap'); await step(B, both.id, 'Pack'); await assert.rejects(step(B, t.id, 'Peek'))
  assert.deepEqual(await sees(B), ['Trip']); assert.deepEqual(await sees(B, 'task_steps'), ['Pack']); assert.deepEqual(await sees(A, 'task_steps'), ['Pack', 'Wrap'])
  await as(B, `update public.tasks set title = 'Seen' where id = '${t.id}'`); await as(B, `delete from public.tasks where id = '${t.id}'`); await as(B, `delete from public.task_steps`)
  assert.deepEqual(await sees(A), ['Gift', 'Trip']); assert.deepEqual(await sees(A, 'task_steps'), ['Wrap'])
  await as(A, `update public.tasks set personal = false where id = '${t.id}'`); assert.deepEqual(await sees(B), ['Gift', 'Trip'])
  await as(B, `update public.tasks set done_at = now() where id = '${t.id}'`); assert.ok((await db.query(`select done_at from public.tasks where id = '${t.id}'`)).rows[0].done_at)
  // Nobody can hide a task from themselves, or from everyone.
  await assert.rejects(as(B, `update public.tasks set personal = true where id = '${t.id}'`)); await assert.rejects(add(A, 'Lost', [], { personal: true }))
  // Being able to see it is not a way around the other rules.
  await db.exec(`update public.member_access set level = 'none' where section = 'tasks'`); await assert.rejects(add(HELPER, 'No', [A])); await assert.rejects(add(STRANGER, 'No', []))
})
test('tasks already there get the same starting points, and a second run changes nothing', async () => {
  const { db, as, h, ids } = await start()
  await db.exec(`drop policy "private ones" on public.tasks; drop policy "with its task" on public.task_steps; drop trigger privacy on public.tasks; alter table public.tasks drop column personal`)
  await db.exec(`insert into public.tasks (household_id, title, member_ids, workout) values ('${h}', 'Trash', '{${ids[A]}}', null), ('${h}', 'Lift', '{${ids[A]}}', ${W}), ('${h}', 'Loose', '{}', ${W})`)
  const now = async () => Object.fromEntries((await db.query('select title, personal from public.tasks')).rows.map((r) => [r.title, r.personal])), sql = await read('../supabase/migrations/0017_private_tasks.sql')
  await db.exec(sql); assert.deepEqual(await now(), { Trash: false, Lift: true, Loose: false })
  await as(A, `update public.tasks set personal = not personal where title <> 'Loose'`); await db.exec(sql); assert.deepEqual(await now(), { Trash: true, Lift: false, Loose: false })
})
test('the next one of a repeating task stays private, and the app waits for the database', () => {
  const [op] = addWeek('h', 'me', '2027-01-04', true), rows = { tasks: [op.row], task_steps: [] }
  assert.equal(completeTask(rows, op.row, 'me', '2027-01-04').ops.find((o) => o.kind === 'insert').row.personal, true)
  assert.ok(!('personal' in addWeek('h', 'me', '2027-01-04')[0].row))
})
test('there are 15 colors, all different, and the newer ones are easy to read', () => {
  const light = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
  const list = Object.values(COLORS); assert.equal(list.length, 15)
  for (const i of [0, 1, 2]) assert.equal(new Set(list.map((c) => c[i])).size, 15)
  for (const [name, dark, pale] of list.slice(9)) assert.ok((light(pale) + 0.05) / (light(dark) + 0.05) >= 4.5, name)
})
