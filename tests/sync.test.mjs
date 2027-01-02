// Chores, event edits and offline syncing, including against the real database setup.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { apply, changeEvent, completeTask, deleteEvent, idFrom, inverse, moveTask, newId, put, reopenTask, saveSteps, set, skipTask } from '../src/lib/changes.ts'
import { eventsOn } from '../src/lib/dates.ts'
import { Store } from '../src/lib/store.ts'
import { TABLES } from '../src/lib/types.ts'
import { A, setup } from './helpers.mjs'

const none = { repeat_unit: null, repeat_every: 1, repeat_days: [], repeat_until: null }
const rows0 = (x = {}) => ({ ...Object.fromEntries(TABLES.map((t) => [t, []])), ...x })
const task = (x) => ({ id: newId(), household_id: 'h', list_id: null, title: 'T', notes: '', due: null, member_ids: [], priority: 'medium', ...none, repeat_from: 'due', repeat_anchor: null, event_id: null, event_date: null, done_at: null, done_by: null, ...x })
const event = (x) => ({ id: newId(), household_id: 'h', title: 'E', ends_on: x.starts_on, start_time: null, end_time: null, type_id: null, member_ids: [], color: null, icon: null, location: '', notes: '', guests: '', travel_minutes: null, ...none, skipped: [], ...x })
const weekly = { repeat_unit: 'week' }, M = 'me', today = '2026-12-14'

test('a late chore comes back once, on its normal day', () => {
  const trash = task({ due: '2026-11-23', ...weekly }), rows = rows0({ tasks: [trash] })
  const { ops, next } = completeTask(rows, trash, M, today)
  assert.equal(next, '2026-12-21')
  const after = apply(rows, ops)
  assert.equal(after.tasks.length, 2); assert.ok(after.tasks[0].done_at)
  assert.deepEqual(apply(after, inverse(rows, ops)), rows)
  assert.deepEqual(apply(after, reopenTask(after, after.tasks[0])).tasks.length, 1)
})
test('counting from completion restarts from today', () => {
  const t = task({ due: '2026-12-01', ...weekly, repeat_every: 2, repeat_from: 'done' })
  assert.equal(completeTask(rows0(), t, M, today).next, '2026-12-28')
})
test('a chore on the 3rd Thursday stays on it, done early, late, moved or skipped', () => {
  const t = task({ due: '2027-01-21', repeat_unit: 'month', repeat_days: [4], repeat_nth: 3 }), next = (x, day) => completeTask(rows0(), x, M, day).next
  assert.equal(next(t, '2027-01-10'), '2027-02-18'); assert.equal(next(t, '2027-02-20'), '2027-03-18'); assert.equal(skipTask(t, '2027-01-10').next, '2027-02-18')
  const made = completeTask(rows0(), t, M, '2027-01-21').ops.find((o) => o.kind === 'insert').row
  assert.deepEqual([made.due, made.repeat_nth, made.repeat_days], ['2027-02-18', 3, [4]])
  for (const day of ['2027-01-19', '2027-01-25']) assert.equal(next({ ...t, ...moveTask(t, day)[0].row }, day), '2027-02-18')
  assert.equal(next({ ...t, repeat_every: 3 }, '2027-01-21'), '2027-04-15'); assert.equal(next({ ...t, due: '2027-01-29', repeat_days: [5], repeat_nth: -1 }, '2027-01-29'), '2027-02-26')
})
test('the database keeps only sensible weekday patterns for tasks', async () => {
  const { as, h } = await setup(), add = (x) => as(A, `insert into public.tasks (household_id, title, due, repeat_unit, repeat_days, repeat_nth) values ('${h}', 'Filter', '2027-01-21', ${x}) returning repeat_nth`)
  assert.equal((await add(`'month', '{4}', 3`)).rows[0].repeat_nth, 3); await add(`'year', '{5}', -1`); await add(`'month', '{}', null`)
  await assert.rejects(add(`'month', '{4}', 5`)); await assert.rejects(add(`'week', '{4}', 3`)); await assert.rejects(add(`'month', '{}', 3`))
})
test('moving one occurrence keeps the pattern, and finishing early does not repeat the same one', () => {
  const t = task({ due: '2026-12-15', repeat_anchor: '2026-12-14', ...weekly })
  assert.equal(completeTask(rows0(), t, M, today).next, '2026-12-21')
  const early = task({ due: '2026-12-21', ...weekly })
  assert.equal(completeTask(rows0(), early, M, today).next, '2026-12-28')
  assert.equal(skipTask(early, today).next, '2026-12-28')
})
test('a moved chore never comes back for the same day', () => {
  const t = task({ due: '2026-12-21', ...weekly }), move = (t, d) => ({ ...t, ...moveTask(t, d)[0].row }), next = (t) => completeTask(rows0(), t, M, today).next
  assert.equal(next(move(t, '2026-12-20')), '2026-12-28'); assert.equal(next(move(t, '2026-12-23')), '2026-12-28')
  assert.equal(next(move(move(t, '2026-12-23'), '2026-12-19')), '2026-12-28'); assert.equal(next(move(move(t, '2026-12-19'), '2026-12-22')), '2026-12-28')
})
test('two phones finishing the same chore make one next chore', () => {
  const t = task({ due: today, ...weekly }), rows = rows0({ tasks: [t], task_steps: [{ id: newId(), household_id: 'h', task_id: t.id, title: 's', done: true, position: 0 }] })
  const a = completeTask(rows, t, 'a', today).ops, b = completeTask(rows, t, 'b', today).ops, both = apply(apply(rows, a), b)
  assert.equal(both.tasks.length, 2); assert.equal(both.task_steps.length, 2); assert.equal(both.task_steps[1].done, false)
  assert.match(idFrom('x'), /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/)
  assert.equal(new Set(Array.from({ length: 20000 }, (_, i) => idFrom('t' + i))).size, 20000)
})
test('editing step words keeps ticks on the others', () => {
  const s = (title, done, position) => ({ id: newId(), household_id: 'h', task_id: 't', title, done, position }), rows = rows0({ task_steps: [s('a', true, 0), s('b', false, 1)] })
  assert.deepEqual(apply(rows, saveSteps(rows, { id: 't', household_id: 'h' }, ['c', 'a'])).task_steps.map((x) => [x.title, x.done, x.position]).sort(), [['a', true, 1], ['c', false, 0]])
})
test('changing one, later, or every event', () => {
  const e = event({ starts_on: '2026-12-07', ...weekly }), gift = task({ event_id: e.id, event_date: '2026-12-21' }), rows = rows0({ events: [e], tasks: [gift] })
  const edit = (d) => ({ title: 'New', starts_on: d, ends_on: d }), on = (r, d) => eventsOn(r.events, d).map((o) => o.event.title)
  const one = apply(rows, changeEvent(rows, e, '2026-12-21', edit('2026-12-22'), 'one'))
  assert.deepEqual([on(one, '2026-12-21'), on(one, '2026-12-22'), on(one, '2026-12-28')], [[], ['New'], ['E']]); assert.notEqual(one.tasks[0].event_id, e.id)
  const later = apply(rows, changeEvent(rows, e, '2026-12-21', { ...edit('2026-12-21'), ...weekly }, 'next'))
  assert.deepEqual([on(later, '2026-12-14'), on(later, '2026-12-21'), on(later, '2026-12-28')], [['E'], ['New'], ['New']])
  const all = apply(rows, changeEvent(rows, e, '2026-12-21', { ...edit('2026-12-22'), ...weekly }, 'all'))
  assert.deepEqual([on(all, '2026-12-08'), on(all, '2026-12-07')], [['New'], []]); assert.equal(all.tasks[0].event_date, '2026-12-22')
  const gone = apply(rows, deleteEvent(rows, e, '2026-12-21', 'next'))
  assert.deepEqual([on(gone, '2026-12-14'), on(gone, '2026-12-28')], [['E'], []]); assert.equal(gone.tasks[0].event_id, null); assert.equal(gone.tasks.length, 1)
})

const box = (m = new Map()) => ({ get: (k) => m.get(k) ?? null, set: (k, v) => m.set(k, v), remove: (k) => m.delete(k), keys: () => [...m.keys()] })
const fake = () => { const s = { rows: rows0(), up: true, refuse: null, async fetch(t) { return s.up ? structuredClone(s.rows[t]) : null }, async send(op) { if (!s.up) return 'retry'; if (s.refuse === op.id) return 'refused'; s.rows = apply(s.rows, [op]); return 'ok' }, watch: () => () => {} }; return s }

test('offline changes survive closing the app and are sent once, in order', async () => {
  const server = fake(), b = box(), t = task({})
  server.rows.tasks.push(t)
  const s1 = new Store(server, 'u', b); await s1.sync()
  server.up = false
  s1.change([set('tasks', t.id, { title: 'one' })]); s1.change([set('tasks', t.id, { title: 'two' })]); await s1.sync(); s1.stop()
  const s2 = new Store(server, 'u', b)
  assert.equal(s2.get().ready, true); assert.equal(s2.get().rows.tasks[0].title, 'two'); assert.equal(s2.get().waiting, 2)
  server.rows = apply(server.rows, [set('tasks', t.id, { notes: 'from the other phone' })]); server.up = true
  await s2.sync()
  assert.deepEqual([server.rows.tasks[0].title, server.rows.tasks[0].notes, s2.get().rows.tasks[0].notes, s2.get().waiting], ['two', 'from the other phone', 'from the other phone', 0]); s2.stop()
})
test('a refused change is undone and reported without blocking the rest', async () => {
  const server = fake(), s = new Store(server, 'u', box()); await s.sync()
  const bad = task({}), good = task({}); server.refuse = bad.id
  s.change([put('tasks', bad), put('tasks', good)]); await s.sync()
  assert.deepEqual(server.rows.tasks.map((x) => x.id), [good.id]); assert.deepEqual(s.get().rows.tasks.map((x) => x.id), [good.id]); assert.match(s.get().problem, /couldn’t be saved/); s.stop()
})
test('someone else signing in on the same device never sees the old copy', async () => {
  const server = fake(), b = box(); server.rows.tasks.push(task({})); const s = new Store(server, 'u', b); await s.sync(); s.stop()
  assert.equal(new Store(server, 'other', b).get().rows.tasks.length, 0); assert.equal(b.keys().length, 0)
})

test('real changes are accepted by the real database', async () => {
  const { db, as, h } = await setup()
  const lit = (v) => v === null ? 'null' : Array.isArray(v) ? `'{${v.join(',')}}'` : typeof v === 'object' ? `'${JSON.stringify(v)}'` : typeof v === 'string' ? `'${v.replaceAll("'", "''")}'` : String(v)
  const send = async (ops) => { for (const o of ops) { const r = Object.entries(o.row ?? {}); await as(A, o.kind === 'insert' ? `insert into public.${o.table} (${r.map(([k]) => k)}) values (${r.map(([, v]) => lit(v))}) on conflict (id) do nothing` : o.kind === 'update' ? `update public.${o.table} set ${r.map(([k, v]) => `${k}=${lit(v)}`)} where id='${o.id}'` : `delete from public.${o.table} where id='${o.id}'`) } }
  const me = (await db.query(`select id from public.members order by display_name limit 1`)).rows[0].id, list = (await db.query('select id from public.task_lists')).rows[0].id, type = (await db.query('select id from public.event_types limit 1')).rows[0].id
  const e = event({ household_id: h, starts_on: '2026-12-07', start_time: '09:00', end_time: '10:00', type_id: type, member_ids: [me], ...weekly, repeat_days: [1, 3] })
  const t = task({ household_id: h, list_id: list, due: '2026-12-21', member_ids: [me], ...weekly, event_id: e.id, event_date: '2026-12-21' }), step = { id: newId(), household_id: h, task_id: t.id, title: "Grandma's", done: false, position: 0 }
  let rows = rows0({})
  const go = async (ops) => { await send(ops); rows = apply(rows, ops) }
  await go([put('events', e), put('tasks', t), put('task_steps', step)])
  await go(completeTask(rows, t, me, today).ops); await go(completeTask(rows, t, me, today).ops)
  await go(changeEvent(rows, e, '2026-12-21', { title: 'X', starts_on: '2026-12-22', ends_on: '2026-12-22' }, 'one'))
  await go(changeEvent(rows, e, '2026-12-28', { title: 'Y', starts_on: '2026-12-28', ends_on: '2026-12-28' }, 'next'))
  await go(deleteEvent(rows, rows.events.find((x) => x.id === e.id), '2026-12-07', 'all'))
  for (const n of ['events', 'tasks', 'task_steps']) assert.deepEqual((await db.query(`select id from public.${n} order by id`)).rows.map((r) => r.id), rows[n].map((r) => r.id).sort(), n)
  assert.equal(rows.tasks.length, 2)
  await assert.rejects(send([put('tasks', task({ household_id: h, list_id: newId() }))]), /foreign key/)
})
