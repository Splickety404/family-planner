// Love letters: private to two people, and never reworded.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { A, B, HELPER, STRANGER, setup } from './helpers.mjs'

test('only the writer and the reader can see a letter, and only the reader opens it', async () => {
  const { db, as, h } = await setup(), id = async (u) => (await db.query(`select id from public.members where user_id='${u}'`)).rows[0].id
  const a = await id(A), b = await id(B)
  const helper = (await db.query(`insert into public.members (household_id, user_id, display_name, role) values ('${h}','${HELPER}','Helper','helper') returning id`)).rows[0].id
  const third = '00000000-0000-0000-0000-0000000000ee'
  await db.query(`insert into auth.users values ('${third}','third@example.com')`); await db.query(`insert into public.members (household_id, user_id, display_name, role) values ('${h}','${third}','Third','owner')`)
  const write = (from, to, extra = '') => `insert into public.love_letters (household_id, from_id, to_id, text${extra && ', opened_at'}) values ('${h}','${from}','${to}','I love you'${extra}) returning id`
  const one = (await as(A, write(a, b))).rows[0].id, count = async (u) => (await as(u, 'select * from public.love_letters')).rows.length
  assert.deepEqual([await count(A), await count(B), await count(HELPER), await count(STRANGER), await count(third)], [1, 1, 0, 0, 0])
  await assert.rejects(as('', 'select * from public.love_letters', 'anon'), /permission denied/)
  // No writing as someone else, to or from a helper, to yourself, or already opened.
  for (const [who, sql] of [[A, write(b, a)], [A, write(a, helper)], [HELPER, write(helper, a)], [STRANGER, write(a, b)], [A, write(a, b, ', now()')]]) await assert.rejects(as(who, sql), /row-level security/)
  await assert.rejects(as(A, write(a, a)), /violates check/)
  // The writer can't mark it opened, and nobody can reword it.
  assert.equal((await as(A, `update public.love_letters set opened_at = now() returning id`)).rows.length, 0)
  for (const u of [A, B]) await assert.rejects(as(u, `update public.love_letters set text = 'x'`), /permission denied/)
  assert.equal((await as(B, `delete from public.love_letters returning id`)).rows.length, 0)
  assert.equal((await as(B, `update public.love_letters set opened_at = now() where id = '${one}' returning id`)).rows.length, 1)
  assert.equal((await as(A, `delete from public.love_letters returning id`)).rows.length, 0) // opened letters are kept
  await as(A, write(a, b)); assert.equal((await as(A, `delete from public.love_letters returning id`)).rows.length, 1)
})
test('letters stay out of the nightly Sheet and Claude’s ways in', async () => {
  const { read } = await import('./helpers.mjs')
  for (const f of ['functions/sheet-backup/index.ts', 'functions/sorter/index.ts', 'migrations/0010_budget_door.sql', 'migrations/0011_requests.sql']) assert.ok(!(await read('../supabase/' + f)).includes('love_letters'), f)
})
