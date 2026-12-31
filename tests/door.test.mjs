// Claude's door into the budget, and EveryDollar's month-end summary. Made-up numbers only.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { copyPlan, monthView } from '../src/lib/budget.ts'
import { closeOps, readClose, readFile, refreshOps } from '../src/lib/budgetImport.ts'
import { apply } from '../src/lib/changes.ts'
import { TABLES } from '../src/lib/types.ts'
import { A, setup } from './helpers.mjs'

const DEC = '2026-12-01', JAN = '2027-01-01', NAME = '12-2026-EveryDollar-BudgetItems.csv', none = Object.fromEntries(TABLES.map((t) => [t, []]))
const CLOSE = '"Group","Item","Planned","Spent","Remaining"\n"Income","Pay","4000.00","3900.00","100.00"\n"Savings","Rainy "Day Fund"","0.00","0.00","250.00"\n"Fun","Trips","50.00","-80.00","-12.50"\n"Fun","Eating Out","60.00","-40.00","20.00"\n"Fun","Games","5.00","-5.00","0.00"\n'
const G = (n) => `10000000-0000-4000-8000-00000000000${n}`, I = (n) => `20000000-0000-4000-8000-00000000000${n}`
const home = (h) => ({ ...none, budget_groups: [{ id: G(1), household_id: h, name: 'Savings', income: false, position: 0 }, { id: G(2), household_id: h, name: 'Fun', income: false, position: 1 }],
  budget_items: [[I(1), G(1), 'Rainy Day Fund', true, 0], [I(2), G(2), 'Trips', true, 700], [I(3), G(2), 'Eating Out', false, 0], [I(4), G(1), 'Old Pot', true, 900]].map(([id, group_id, name, carries, opening], position) => ({ id, household_id: h, group_id, name, carries, opening, hidden: false, position })) })

test('a month-end summary is read, stray quotes included, and never mistaken for a plan', () => {
  const c = readClose(NAME, CLOSE)
  assert.equal(c.month, DEC); assert.deepEqual(c.lines[1], { group: 'Savings', item: 'Rainy "Day Fund"', planned: 0, spent: 0, left: 25000 }); assert.equal(c.lines[2].left, -1250)
  const f = readFile(NAME, CLOSE, 'h'); assert.match(f.problem, /month-end summary/); assert.equal(f.plan.length, 0)
  assert.match(readClose('x.csv', CLOSE).problem, /which month/); assert.match(readClose(NAME, 'a,b').problem, /isn’t/); assert.match(readClose(NAME, CLOSE.replace('60.00', 'oops')).problem, /Row 5/)
})
test('closing a month opens the next: balances only where the category carries over', () => {
  const rows = home('h'), { lines } = readClose(NAME, CLOSE), c = closeOps(rows, 'h', JAN, DEC, lines), after = apply(rows, c.ops), item = (n) => after.budget_items.find((i) => i.name === n)
  assert.equal(item('Rainy Day Fund').opening, 25000); assert.equal(item('Trips').opening, -1250); assert.equal(item('Eating Out').opening, 0); assert.equal(item('Pay').carries, false); assert.equal(item('Pay').opening, 0)
  assert.deepEqual(c.items.map((i) => i.name), ['Pay', 'Games']); assert.deepEqual(c.dropped.map((d) => d.item.name), ['Eating Out']); assert.deepEqual(c.missing.map((i) => i.name), ['Old Pot'])
  assert.equal(monthView(after, JAN, JAN, JAN).lines.find((l) => l.item.name === 'Trips').left, -1250)
  assert.deepEqual(copyPlan(after, JAN).map((o) => o.row.amount), [400000, 5000, 6000, 500]) // December is there to copy
  assert.equal(closeOps(after, 'h', JAN, DEC, lines).ops.length, 0) // twice changes nothing
  const later = closeOps(rows, 'h', DEC, DEC, lines); assert.equal(later.opens, false); assert.equal(later.balances.length, 0)
})
test('a newer transaction file adds what’s new and follows category changes', () => {
  const file = (rows) => readFile('12-2026-EveryDollar-Transactions.csv', 'Group,Item,Type,Date,Merchant,Account,Amount,Note\n' + rows.join('\n'), 'h').entries
  const one = file(['Fun,Trips,fund,12/02/2026,Mart,,-10,', 'Fun,Trips,fund,12/03/2026,Cafe,,-5,', 'Fun,Trips,fund,12/04/2026,Oops,,-1,']), rows = apply(home('h'), refreshOps(home('h'), 'h', one).ops)
  const r = refreshOps(rows, 'h', file(['Fun,Trips,fund,12/02/2026,Mart,,-10,', 'Fun,Eating Out,expense,12/03/2026,Cafe,,-5,', 'Fun,Trips,fund,12/20/2026,New,,-7,']))
  assert.equal(r.transactions.length, 1); assert.deepEqual(r.moved.map((m) => m.to.name), ['Eating Out']); assert.deepEqual(r.gone.map((t) => t.merchant), ['Oops'])
  assert.equal(apply(rows, r.ops).transactions.find((t) => t.merchant === 'Cafe').item_id, I(3))
})
test('the door needs its key, stays inside the budget and saves all or nothing', async () => {
  const { db, h } = await setup(), key = (await db.query('select key from private.budget_key')).rows[0].key
  const anon = async (sql, v) => { await db.exec('set role anon'); try { return (await db.query(sql, v)).rows[0].out } finally { await db.exec('reset role') } }
  const read = (k = key) => anon('select public.budget_read($1) as out', [k]), save = (ops, k = key) => anon('select public.budget_save($1, $2::jsonb) as out', [k, JSON.stringify(ops)])
  for (const k of ['', 'f'.repeat(64), null]) { await assert.rejects(read(k), /Not allowed/); await assert.rejects(save([], k), /Not allowed/) }
  await assert.rejects(anon('select private.budget_door($1) as out', [key]), /permission denied/); await assert.rejects(anon('select key as out from private.budget_key', []), /permission denied/)
  const start = home(h), put = (table) => start[table].map((row) => ({ table, kind: 'insert', id: row.id, row }))
  await db.query(`update public.households set budget_start = '${JAN}'`)
  assert.deepEqual(await save([...put('budget_groups'), ...put('budget_items')]), { added: 6, changed: 0 })
  // The real path: read it back, close December, save, and check what the database holds.
  const { household, ...rows } = await read(); assert.equal(household.budget_start, JAN)
  const c = closeOps(rows, household.id, household.budget_start, DEC, readClose(NAME, CLOSE).lines)
  assert.equal((await save(c.ops)).changed, 2)
  const next = await read(); assert.equal(next.budget_items.find((i) => i.name === 'Trips').opening, -1250); assert.equal(next.budget_plans.length, 5)
  assert.equal(closeOps(next, h, JAN, DEC, readClose(NAME, CLOSE).lines).ops.length, 0)
  const good = { table: 'budget_items', kind: 'update', id: I(3), row: { name: 'Changed' } }
  for (const [bad, why] of [[{ table: 'members', kind: 'update', id: A, row: { role: 'owner' } }, /isn't open/], [{ ...good, kind: 'delete' }, /Only adding/], [{ ...good, id: A }, /any more/], [{ ...good, row: { 'x" = 1; --': 1 } }, /column/], [{ ...good, row: { household_id: A } }, /no values/], [{ table: 'budget_plans', kind: 'insert', id: A, row: { item_id: I(3), month: JAN, amount: -5 } }, /check constraint/]]) await assert.rejects(save([good, bad]), why)
  assert.equal((await read()).budget_items.find((i) => i.id === I(3)).name, 'Eating Out')
  const other = '30000000-0000-4000-8000-000000000001'
  await db.query(`insert into public.households (id, name) values ('${other}', 'Other')`); await db.query(`insert into public.budget_groups (id, household_id, name) values ('${A}', '${other}', 'Theirs')`)
  await assert.rejects(save([{ table: 'budget_groups', kind: 'update', id: A, row: { name: 'Mine' } }]), /any more/); assert.ok(!(await read()).budget_groups.some((g) => g.id === A))
  assert.deepEqual(await save([{ table: 'transactions', kind: 'insert', id: other, row: { household_id: other, item_id: null, month: DEC, date: DEC, merchant: 'Mart', amount: -5 } }]), { added: 1, changed: 0 })
  assert.equal((await db.query(`select household_id from public.transactions where id = '${other}'`)).rows[0].household_id, h)
})

test('EveryDollar files still find a category that was moved to another group here', () => {
  const file = (g) => readFile('12-2026-EveryDollar-Transactions.csv', `Group,Item,Type,Date,Merchant,Account,Amount,Note\n${g},Trips,fund,12/02/2026,Mart,,-10,`, 'h').entries
  const rows = apply(home('h'), refreshOps(home('h'), 'h', file('Fun')).ops), moved = { ...rows, budget_items: rows.budget_items.map((i) => i.name === 'Trips' ? { ...i, group_id: G(1) } : i) }
  assert.equal(refreshOps(moved, 'h', file('Fun')).ops.length, 0); assert.equal(refreshOps(moved, 'h', file('Gone')).ops.length, 0)
  const c = closeOps(moved, 'h', JAN, DEC, readClose(NAME, CLOSE).lines); assert.ok(!c.items.some((i) => i.name === 'Trips')); assert.deepEqual(c.balances.map((b) => b.item.name).sort(), ['Rainy Day Fund', 'Trips'])
  // Two with the same name: no guessing.
  const two = { ...moved, budget_items: [...moved.budget_items, { ...moved.budget_items[0], id: A, name: 'Trips' }] }; assert.equal(refreshOps(two, 'h', file('Gone')).items.length, 1)
  // Income and spending never stand in for each other.
  assert.equal(refreshOps(moved, 'h', readFile('12-2026-x.csv', 'Group,Item,Type,Date,Merchant,Account,Amount,Note\nIncome,Trips,income,12/02/2026,Work,,10,', 'h').entries).items.length, 1)
})
