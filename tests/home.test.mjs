// Home layouts, card due dates and app requests.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cardName, cardsIn, dueOps, firstDue } from '../src/lib/cards.ts'
import { lands } from '../src/lib/dates.ts'
import { LOOK, moveCard, nextOn, parts, readHome, START, writeHome } from '../src/lib/home.ts'
import { A, HELPER, STRANGER, setup } from './helpers.mjs'

test('a Home layout survives saving, and older layouts still work', () => {
  assert.deepEqual(readHome(START), { cards: [{ key: 'next', size: 1, color: null }, { key: 'today', size: 1, color: null }, { key: 'soon', size: 2, color: null }], look: LOOK })
  const cards = [{ key: 'cat:abc', size: 2, color: 'plum' }, { key: 'today', size: 1, color: null }], look = { ...LOOK, days: 0, scene: false }
  assert.deepEqual(readHome(JSON.parse(JSON.stringify(writeHome(cards, look)))), { cards, look })
  assert.equal(writeHome(cards, LOOK).length, 2)
  assert.deepEqual(moveCard(cards, 'today', -1).map((c) => c.key), ['today', 'cat:abc']); assert.equal(moveCard(cards, 'today', 1), cards)
  assert.deepEqual([parts('cat:a:b'), parts('next')], [['cat', 'a:b'], ['next', '']])
})
test('a countdown finds the next date, skipping removed ones', () => {
  const e = { starts_on: '2020-03-05', ends_on: '2020-03-05', repeat_unit: 'year', repeat_every: 1, repeat_days: [], repeat_until: null, skipped: ['2027-03-05'] }
  assert.equal(nextOn(e, '2026-12-31'), '2028-03-05'); assert.equal(nextOn({ ...e, repeat_unit: null }, '2026-12-31'), null); assert.equal(nextOn(e, '2028-03-05'), '2028-03-05')
})
test('card payments land on the right day of every month', () => {
  assert.equal(cardName('Sample Visa *1234'), 'Sample Visa')
  assert.deepEqual(cardsIn({ transactions: ['Sample Visa *1', 'Everyday Checking *2', 'CASHBACK DEBIT card *3', 'Other Card *4', 'Other Card *4', ''].map((account) => ({ account })), events: [] }, 'h'), ['Other Card *4', 'Sample Visa *1'])
  assert.deepEqual([firstDue(5, '2026-12-31'), firstDue(31, '2026-12-31'), firstDue(31, '2027-02-10'), firstDue(10, '2027-02-10'), firstDue(30, '2027-01-31')], ['2027-01-05', '2026-12-31', '2027-01-31', '2027-02-10', '2027-01-30'])
  for (const today of ['2026-12-31', '2027-01-31', '2027-02-10', '2027-04-30']) for (let day = 1; day <= 31; day++) assert.equal(+firstDue(day, today).slice(8), day)
  const rows = { events: [] }, [op] = dueOps(rows, 'h', 'Sample Visa *1', 31, '2027-02-10')
  assert.equal(op.row.title, 'Sample Visa payment due')
  assert.ok(lands(op.row, op.row.starts_on, '2027-02-28') && lands(op.row, op.row.starts_on, '2027-03-31') && !lands(op.row, op.row.starts_on, '2027-03-28'))
  rows.events.push(op.row)
  assert.deepEqual(cardsIn({ transactions: [], events: [dueOps(rows, 'h', 'Store Card', 4, '2027-02-10')[0].row] }, 'h'), ['Store Card'])
  assert.deepEqual(dueOps(rows, 'h', 'Sample Visa *1', 31, '2027-02-10'), []); assert.equal(dueOps(rows, 'h', 'Sample Visa *1', 7, '2027-02-10')[0].kind, 'update')
})
test('owners make requests, and the daily task can only read and answer them', async () => {
  const { db, as, h } = await setup()
  await as(A, `insert into public.app_requests (household_id, text) values ('${h}', 'Bigger buttons')`)
  for (const who of [HELPER, STRANGER]) { assert.equal((await as(who, 'select * from public.app_requests')).rows.length, 0); await assert.rejects(as(who, `insert into public.app_requests (household_id, text) values ('${h}', 'X')`), /row-level security/) }
  await assert.rejects(as('', 'select * from public.app_requests', 'anon'), /permission denied/)
  const key = (await db.query('select key from private.sorter_key')).rows[0].key, door = (sql) => as('', sql, 'anon')
  const [r] = (await door(`select public.requests_read('${key}') x`)).rows[0].x
  assert.equal(r.text, 'Bigger buttons')
  for (const bad of ['', 'x'.repeat(64)]) await assert.rejects(door(`select public.requests_read('${bad}')`), /Not allowed/)
  await assert.rejects(door(`select public.requests_reply('${key}', '${r.id}', 'new', 'x')`), /Use question/)
  await door(`select public.requests_reply('${key}', '${r.id}', 'live', 'Done')`)
  assert.deepEqual((await as(A, 'select status, reply, text from public.app_requests')).rows, [{ status: 'live', reply: 'Done', text: 'Bigger buttons' }])
  assert.equal((await door(`select public.requests_read('${key}') x`)).rows[0].x.length, 0)
})
