// What counts as calendar news, in the real database setup.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { A, B, HELPER, STRANGER, setup } from './helpers.mjs'

test('adding or really changing an event is noted once for each change, by the right person', async () => {
  const { db, as, h } = await setup(), notes = async () => (await db.query(`select m.user_id, n.added from private.event_news n join public.members m on m.id = n.by_id order by n.id`)).rows.map((r) => [r.user_id, r.added])
  const id = (await as(A, `insert into public.events (household_id, title, starts_on, ends_on) values ('${h}', 'Dentist', '2027-02-01', '2027-02-01') returning id`)).rows[0].id
  assert.deepEqual(await notes(), [[A, true]])
  await as(B, `update public.events set color = 'sky', remind_minutes = 30, skipped = '{2027-02-08}' where id = '${id}'`)
  assert.equal((await notes()).length, 1)
  await as(B, `update public.events set starts_on = '2027-02-02', ends_on = '2027-02-02' where id = '${id}'`)
  assert.deepEqual(await notes(), [[A, true], [B, false]])
  // The server's own changes have nobody behind them.
  await db.exec(`select set_config('test.uid', '', false); update public.events set title = 'Moved' where id = '${id}'`)
  assert.equal((await notes()).length, 2)
  for (const who of [A, HELPER, STRANGER]) await assert.rejects(as(who, 'select * from private.event_news'))
})
test('only sensible weekday patterns are kept, and each person sets their own notices', async () => {
  const { as, h } = await setup(), add = (x) => as(A, `insert into public.events (household_id, title, starts_on, ends_on, repeat_unit, repeat_days, repeat_nth) values ('${h}', 'Club', '2027-01-10', '2027-01-10', ${x})`)
  await add(`'month', '{0}', 2`); await add(`'year', '{4}', -1`); await add(`'month', '{}', null`)
  await assert.rejects(add(`'month', '{0}', 5`)); await assert.rejects(add(`'week', '{0}', 2`)); await assert.rejects(add(`'month', '{}', 2`))
  await as(A, `update public.member_prefs set event_news = false`)
  assert.equal((await as(A, 'select event_news from public.member_prefs')).rows[0].event_news, false)
  assert.equal((await as(B, 'select event_news from public.member_prefs')).rows[0].event_news, true)
})
