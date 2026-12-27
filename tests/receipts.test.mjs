// Reading receipts, matching them to purchases, and what the sorter is allowed to do. Made-up orders only.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { finalize, readAmazon, spread } from '../supabase/functions/_shared/receipts.ts'
import { accept } from '../supabase/functions/sorter/check.ts'
import { apply, inverse } from '../src/lib/changes.ts'
import { matchFor, refundFor, sortReceipt, withMemory } from '../src/lib/sorting.ts'
import { TABLES } from '../src/lib/types.ts'
import { A, HELPER, STRANGER, setup } from './helpers.mjs'

const none = Object.fromEntries(TABLES.map((t) => [t, []])), sum = (l, f = (x) => x) => l.reduce((s, x) => s + f(x), 0)
const PAGE = `Order Summary
Order placed November 1, 2026 Order # 111-2222222-3333333
Ship to
Pat Example
1 SAMPLE ST
Order Summary
Item(s) Subtotal: $80.00
Estimated tax to be
collected:
$4.00
Sample Road Improvement
and Food Delivery Fee
$0.50
Gift Card Amount: -$4.50
Grand Total: $80.00
Refund Total $10.00
Delivered November 4
Your package was left near the front door or porch.
Kids Winter Mittens | warm and
dry
Sold by: Shop
Return or replace items: Eligible through January 31, 2027
$10.00
12/22/26, 9:07 AM Order Details
https://www.example.com 1/2
Humidifier, Top Fill
Sold by: Shop
$50.00
Return started
Your refund will be processed when we receive your item.
Snow Jacket
Sold by: Shop
$20.00
Back to top
Conditions of Use`.split('\n')

test('amounts are shared to the cent', () => {
  assert.deepEqual(spread(100, [1, 1, 1]), [34, 33, 33]); assert.deepEqual(spread(5, [0, 0]), [3, 2]); assert.equal(sum(spread(35455, [1999, 3654, 77])), 35455)
})
test('an Amazon order is read without the name or address, and tax goes to the taxed item', () => {
  const r = readAmazon(PAGE)
  assert.deepEqual([r.ref, r.bought_on, r.total, r.tax], ['111-2222222-3333333', '2026-11-01', 8000, 450])
  assert.deepEqual(r.lines.map((l) => [l.name, l.price, l.returned]), [['Kids Winter Mittens', 1000, undefined], ['Humidifier, Top Fill', 5000, undefined], ['Snow Jacket', 2000, 'started']])
  assert.doesNotMatch(JSON.stringify(r), /Pat|SAMPLE/)
  const l = finalize(r)
  assert.equal(sum(l, (x) => x.amount), 8000); assert.deepEqual(l.map((x) => x.full), [1000, 5450, 2000])
})
test('a page that doesn’t add up is left for someone to read', () => {
  assert.equal(readAmazon(PAGE.map((l) => l.replace('$50.00', '$25.00'))), null)
  assert.equal(readAmazon(PAGE.slice(0, 10)), null); assert.equal(readAmazon(['']), null)
})
test('a store receipt takes the discount off before tax', () => {
  const l = finalize({ store: 'Target', ref: '1', bought_on: '2026-11-02', total: 1945, tax: 95, discount: 150, lines: [{ name: 'Shirt', price: 1000, taxed: false }, { name: 'Toy', price: 1000, taxed: true }] })
  assert.deepEqual(l.map((x) => x.amount), [925, 1020])
})

const line = (name, amount, item_id = null, x = {}) => ({ name, code: '', amount, item_id, ...x })
const receipt = (x) => ({ id: 'r', household_id: 'h', store: 'Target', ref: '1', bought_on: '2026-11-02', total: 6000, lines: [], question: '', added_at: '1', sorted_at: null, ...x })
const tx = (id, amount, x = {}) => ({ id, household_id: 'h', item_id: null, month: '2026-11-01', date: '2026-11-04', merchant: 'TARGET 123', amount, account: 'Card', note: '', transfer: false, split_id: null, source: 'everydollar', ...x })
const items = [{ id: 'food', hidden: false }, { id: 'pets', hidden: false }, { id: 'old', hidden: true }], lines = [line('Bread', 4000, 'food'), line('Litter', 2000, 'pets')]
const total = (rows) => sum(rows.transactions, (t) => t.amount)

test('a receipt replaces one charge, or parts already split by hand, and undo restores them', () => {
  for (const txs of [[tx('a', -6000), tx('z', -999)], [tx('a', -1000), tx('b', -2000), tx('c', -3000), tx('z', -999)]]) {
    const rows = { ...none, budget_items: items, transactions: txs, receipts: [receipt({ lines })] }, hit = matchFor(rows, rows.receipts[0])
    assert.equal(-sum(hit, (t) => t.amount), 6000)
    const ops = sortReceipt(rows.receipts[0], lines, hit), after = apply(rows, ops)
    assert.equal(total(after), total(rows)); assert.deepEqual(after.transactions.filter((t) => t.source === 'receipt').map((t) => [t.item_id, t.amount]).sort(), [['food', -4000], ['pets', -2000]])
    assert.ok(after.transactions.some((t) => t.id === 'a')); assert.ok(after.receipts[0].sorted_at)
    assert.equal(matchFor(after, receipt({ id: 'r2' })), null) // the same purchase isn't used twice
    const back = apply(after, inverse(rows, ops)), order = (l) => [...l].sort((x, y) => x.id.localeCompare(y.id))
    assert.deepEqual(order(back.transactions), order(rows.transactions))
  }
})
test('an order charged in two parts keeps both charges whole', () => {
  const a = tx('a', -4500), b = tx('b', -1500, { date: '2026-11-06' }), rows = { ...none, budget_items: items, transactions: [a, b], receipts: [receipt({ lines })] }
  assert.equal(matchFor(rows, rows.receipts[0]), null) // never guessed
  const after = apply(rows, sortReceipt(rows.receipts[0], lines, [a, b])).transactions
  assert.equal(sum(after.filter((t) => t.date === '2026-11-04'), (t) => t.amount), -4500); assert.equal(sum(after.filter((t) => t.date === '2026-11-06'), (t) => t.amount), -1500)
  assert.equal(sum(after.filter((t) => t.item_id === 'pets'), (t) => t.amount), -2000)
})
test('with no matching purchase it adds one, and it refuses anything unfinished', () => {
  const r = receipt({ lines }), after = apply({ ...none, receipts: [r] }, sortReceipt(r, lines, []))
  assert.deepEqual(after.transactions.map((t) => [t.merchant, t.date, t.amount]), [['Target', '2026-11-02', -4000], ['Target', '2026-11-02', -2000]])
  assert.throws(() => sortReceipt(r, [line('Bread', 6000)], []), /category/); assert.throws(() => sortReceipt(r, lines, [tx('a', -5999)]), /match/)
  assert.equal(sortReceipt(receipt({ total: 0, lines: [line('Free', 0, 'food')] }), [line('Free', 0, 'food')], []).length, 1)
})
test('past choices are remembered, and refunds go back where they came from', () => {
  const past = receipt({ id: 'p', sorted_at: '2', lines: [line('Litter', 2000, 'pets', { code: '77', full: 2170, returned: 'started' }), line('Gone', 5, 'old')] })
  const next = receipt({ id: 'n', lines: [line('LITTER BIG', 1, null, { code: '77' }), line('Gone', 5), line('New', 5)] }), rows = { ...none, budget_items: items, receipts: [past, next] }
  assert.deepEqual(withMemory(rows, next).map((l) => l.item_id), ['pets', null, null])
  assert.equal(refundFor(rows, tx('a', 2170, { date: '2026-11-20' })).line.item_id, 'pets'); assert.equal(refundFor(rows, tx('a', 2170, { date: '2026-10-20' })), null); assert.equal(refundFor(rows, tx('a', 9)), null)
})

const raw = { store: 'Target', ref: '9', bought_on: '2026-11-02', total: 1945, tax: 95, discount: 150, lines: [{ name: 'Shirt', price: 1000, taxed: false }, { name: 'Toy', price: 1000, taxed: true }] }
test('the sorter can only read a receipt once, must add up, and never overrides a person', () => {
  const blank = { store: 'Receipt', total: null, lines: [], sorted_at: null }, ok = new Set(['food', 'pets'])
  const good = accept(blank, { receipt: raw, categories: ['food', null], question: 'What is Toy?' }, ok)
  assert.deepEqual([good.row.total, good.row.lines.map((l) => l.item_id), good.row.question], [1945, ['food', null], 'What is Toy?'])
  for (const [saved, sent] of [[blank, { receipt: { ...raw, total: 1946 } }], [blank, { receipt: { ...raw, lines: [] } }], [blank, { receipt: { ...raw, bought_on: 'yesterday' } }], [blank, { receipt: raw, categories: ['nope', null] }], [blank, { receipt: raw, categories: ['food'] }], [{ ...blank, total: 5 }, { receipt: raw }], [{ ...blank, sorted_at: 'x' }, { categories: [] }]])
    assert.ok('error' in accept(saved, sent, ok), JSON.stringify(sent))
  assert.deepEqual(accept({ ...blank, total: 6000, lines }, { categories: ['pets', 'pets'] }, ok).row.lines.map((l) => l.item_id), ['food', 'pets'])
})
test('receipts are private, their pictures go once sorted, and the sorter’s key is hidden', async () => {
  const { db, as, h } = await setup()
  await as(A, `insert into public.receipts (id, household_id, store, ref, bought_on, total) values ('${A}', '${h}', 'Target', '9', '2026-11-02', 100)`)
  await as(A, `insert into public.receipt_files (id, household_id, pages) values ('${A}', '${h}', array['data:x'])`)
  await as(A, `insert into public.members (household_id, user_id, display_name) values ('${h}','${HELPER}','Helper')`)
  for (const t of ['receipts', 'receipt_files']) {
    for (const u of [HELPER, STRANGER]) assert.equal((await as(u, `select * from public.${t}`)).rows.length, 0)
    await assert.rejects(as('', `select * from public.${t}`, 'anon'), /permission denied/)
  }
  await assert.rejects(as(A, `insert into public.receipts (household_id, store, ref) values ('${h}', 'Target', '9')`), /duplicate key/)
  await assert.rejects(as(A, 'select * from private.sorter_key'), /permission denied/)
  assert.equal((await db.query('select length(key) n from private.sorter_key')).rows[0].n, 64)
  await as(A, `update public.receipts set question = 'x'`); assert.equal((await as(A, 'select * from public.receipt_files')).rows.length, 1)
  await as(A, `update public.receipts set sorted_at = now()`); assert.equal((await as(A, 'select * from public.receipt_files')).rows.length, 0)
})
