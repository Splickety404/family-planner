// Runs the real database setup in an in-memory Postgres and checks who can see what.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { A, B, HELPER, STRANGER, setup } from './helpers.mjs'

test('both owners see the household; strangers and signed-out visitors do not', async () => {
  const { as } = await setup()
  for (const u of [A, B]) assert.equal((await as(u, 'select * from public.members')).rows.length, 2)
  for (const t of ['households', 'members', 'member_access']) {
    assert.equal((await as(STRANGER, `select * from public.${t}`)).rows.length, 0)
    await assert.rejects(as('', `select * from public.${t}`, 'anon'), /permission denied/)
  }
})

test('a helper sees only the sections they were given', async () => {
  const { as, h } = await setup()
  const id = (await as(A, `insert into public.members (household_id, user_id, display_name) values ('${h}','${HELPER}','Helper') returning id`)).rows[0].id
  await as(A, `insert into public.member_access values ('${id}','calendar','view'),('${id}','tasks','edit'),('${id}','budget','none')`)
  const can = async (u, s, l) => (await as(u, `select private.can('${h}','${s}','${l}') ok`)).rows[0].ok
  assert.equal(await can(HELPER, 'calendar', 'view'), true)
  assert.equal(await can(HELPER, 'calendar', 'edit'), false)
  assert.equal(await can(HELPER, 'tasks', 'edit'), true)
  for (const s of ['budget', 'home', 'shopping']) assert.equal(await can(HELPER, s, 'view'), false)
  assert.equal(await can(HELPER, 'budget', 'none'), false)
  assert.equal(await can(A, 'budget', 'edit'), true)
  assert.equal(await can(STRANGER, 'budget', 'view'), false)
})

test('helpers and strangers cannot promote or add themselves', async () => {
  const { as, h } = await setup()
  const id = (await as(A, `insert into public.members (household_id, user_id, display_name) values ('${h}','${HELPER}','Helper') returning id`)).rows[0].id
  assert.equal((await as(HELPER, `update public.members set role='owner' where id='${id}' returning id`)).rows.length, 0)
  await assert.rejects(as(HELPER, `insert into public.member_access values ('${id}','budget','edit')`), /row-level security/)
  await assert.rejects(as(STRANGER, `insert into public.members (household_id, user_id, display_name, role) values ('${h}','${STRANGER}','X','owner')`), /row-level security/)
  await assert.rejects(as(A, `delete from public.members`), /permission denied/)
  await assert.rejects(as(A, `update public.members set household_id = gen_random_uuid()`), /permission denied/)
})

test('running the household setup twice changes nothing', async () => {
  const { db, first } = await setup()
  await assert.rejects(db.exec(first), /already exists/)
  assert.equal((await db.query('select count(*)::int n from public.households')).rows[0].n, 1)
})

test('calendar and tasks follow the section rules, and starting data is added once', async () => {
  const { db, as, h } = await setup()
  assert.equal((await as(A, 'select * from public.event_types')).rows.length, 8)
  assert.equal((await as(B, 'select * from public.task_lists')).rows.length, 1)
  const id = (await as(A, `insert into public.members (household_id, user_id, display_name) values ('${h}','${HELPER}','Helper') returning id`)).rows[0].id
  await as(A, `insert into public.member_access values ('${id}','calendar','view')`)
  await as(A, `insert into public.events (household_id, title, starts_on, ends_on) values ('${h}','Party','2026-12-20','2026-12-20')`)
  await as(A, `insert into public.tasks (household_id, title) values ('${h}','Secret gift')`)
  assert.equal((await as(HELPER, 'select * from public.events')).rows.length, 1)
  assert.equal((await as(HELPER, 'select * from public.tasks')).rows.length, 0)
  assert.equal((await as(HELPER, `delete from public.events returning id`)).rows.length, 0)
  await assert.rejects(as(HELPER, `insert into public.events (household_id, title, starts_on, ends_on) values ('${h}','X','2026-12-20','2026-12-20')`), /row-level security/)
  for (const t of ['events', 'tasks', 'task_lists', 'task_steps', 'event_types', 'member_prefs']) {
    assert.equal((await as(STRANGER, `select * from public.${t}`)).rows.length, 0)
    await assert.rejects(as('', `select * from public.${t}`, 'anon'), /permission denied/)
  }
  assert.equal((await db.query(`select count(*)::int n from pg_publication_tables where pubname='supabase_realtime'`)).rows[0].n, 8)
})

test('each person can only see and change their own Home layout', async () => {
  const { as } = await setup()
  assert.equal((await as(A, 'select * from public.member_prefs')).rows.length, 1)
  assert.equal((await as(A, `update public.member_prefs set widgets='[]' returning id`)).rows.length, 1)
  assert.equal((await as(B, 'select * from public.member_prefs')).rows[0].widgets.length, 3)
})
