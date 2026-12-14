// Runs the real database setup in an in-memory Postgres and checks who can see what.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

const A = '00000000-0000-0000-0000-00000000000a', B = '00000000-0000-0000-0000-00000000000b'
const HELPER = '00000000-0000-0000-0000-00000000000c', STRANGER = '00000000-0000-0000-0000-00000000000d'
const read = (p) => readFile(new URL(p, import.meta.url), 'utf8')

async function setup() {
  const db = new PGlite()
  await db.exec(`create role anon; create role authenticated; create schema auth;
    grant usage on schema auth, public to anon, authenticated;
    create table auth.users (id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    insert into auth.users values ('${A}','first@example.com'),('${B}','second@example.com'),('${HELPER}','helper@example.com'),('${STRANGER}','stranger@example.com');`)
  await db.exec(await read('../supabase/migrations/0001_foundation.sql'))
  const first = (await read('../supabase/setup/first-household.sql')).replace('FIRST_EMAIL', 'First@example.com').replace('SECOND_EMAIL', 'second@example.com')
  await db.exec(first)
  const as = async (uid, sql, role = 'authenticated') => {
    await db.exec(`select set_config('test.uid', '${uid}', false); set role ${role}`)
    try { return await db.query(sql) } finally { await db.exec('reset role') }
  }
  const h = (await db.query('select id from public.households')).rows[0].id
  return { db, as, h, first }
}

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
