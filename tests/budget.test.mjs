// Overflow, carry-over balances and the EveryDollar import. Made-up numbers only.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addMonths, cents, copyPlan, heirs, money, monthView, placeItem, removeGroup, removeItem, spare, suggest, typedPlan, typical } from '../src/lib/budget.ts'
import { importRows, parseCsv, planRows, readFile } from '../src/lib/budgetImport.ts'
import { apply, inverse } from '../src/lib/changes.ts'
import { Store } from '../src/lib/store.ts'
import { TABLES } from '../src/lib/types.ts'
import { A, HELPER, STRANGER, setup } from './helpers.mjs'

const JAN = '2027-01-01', FEB = '2027-02-01', none = Object.fromEntries(TABLES.map((t) => [t, []]))
let n = 0
const item = (id, group_id, x = {}) => ({ id, household_id: 'h', group_id, name: id, carries: false, opening: 0, hidden: false, position: 0, ...x })
const plan = (item_id, amount, month = JAN) => ({ id: 'p' + n++, household_id: 'h', item_id, month, amount })
const move = (item_id, amount, month = JAN) => ({ id: 'm' + n++, household_id: 'h', item_id, month, amount, made_at: '' })
const tx = (item_id, amount, x = {}) => ({ id: 't' + n++, household_id: 'h', item_id, month: JAN, date: x.month ?? JAN, merchant: 'Shop', amount, account: '', note: '', transfer: false, split_id: null, source: 'app', ...x })
const base = (x) => ({ ...none, budget_groups: [{ id: 'in', income: true }, { id: 'out', income: false }], budget_items: [item('pay', 'in'), item('food', 'out'), item('fun', 'out', { carries: true, opening: 1000 }), item('save', 'out', { carries: true })], budget_plans: [plan('pay', 500000), plan('food', 60000), plan('fun', 5000)], ...x })
const view = (rows, month = JAN, today = '2027-01-15') => monthView(rows, JAN, month, today)

test('Overflow is what the plan leaves, and overspending comes out of it', () => {
  assert.equal(view(base()).overflow, 435000)
  assert.equal(view(base({ transactions: [tx('food', -50000)] })).overflow, 435000) // within plan
  const v = view(base({ transactions: [tx('food', -70000)] }))
  assert.equal(v.overflow, 425000); assert.equal(v.overspent, 10000)
  assert.equal(v.lines.find((l) => l.item.id === 'food').planned, 60000) // the plan itself never moves
  assert.equal(view(base({ transactions: [tx('food', -70000), tx('food', 15000)] })).overflow, 435000) // a refund restores it
})
test('a salary counts as its monthly amount, during the month and after it ends', () => {
  for (const got of [0, 200000, 520000]) {
    const rows = base({ transactions: [tx('pay', got)] })
    assert.equal(view(rows).expected, 500000); assert.equal(view(rows).received, got); assert.equal(view(rows).overflow, 435000)
    // January is over: 50 went to fun, and nothing was spent on food.
    assert.equal(view(rows, JAN, '2027-02-02').overflow, 495000)
  }
})
test('income with no monthly amount counts as it arrives', () => {
  const rows = base({ transactions: [tx('refund', 1500)] }); rows.budget_items.push(item('refund', 'in'))
  assert.equal(view(rows).expected, 501500); assert.equal(view(rows).payGap, 0); assert.equal(view(rows, JAN, '2027-02-02').expected, 501500)
})
test('paychecks are compared with the monthly amounts over finished months only', () => {
  const rows = base({ transactions: [tx('pay', 480000), tx('pay', 530000, { month: FEB }), tx('pay', 9999, { month: '2026-12-01' })] }); rows.budget_plans.push(plan('pay', 500000, FEB))
  assert.equal(view(rows).payGap, 0)
  assert.equal(view(rows, FEB, '2027-02-10').payGap, -20000) // February is still running
  assert.equal(view(rows, FEB, '2027-03-01').payGap, 10000); assert.equal(view(rows, JAN, '2027-03-01').payGap, -20000)
  assert.equal(view(rows, '2026-12-01', '2027-03-01').payGap, 0)
})
test('Overflow can go to several categories, and come back', () => {
  const v = view(base({ budget_moves: [move('save', 400000), move('food', 20000), move('fun', -1000)] }))
  assert.equal(v.overflow, 16000)
  assert.equal(v.lines.find((l) => l.item.id === 'fun').left, 5000)
  assert.equal(v.lines.find((l) => l.item.id === 'save').left, 400000)
})
test('carry-over categories bring their balance along, including when overspent', () => {
  const rows = base({ transactions: [tx('fun', -9000)], budget_moves: [move('save', 100000)], budget_plans: [plan('fun', 5000), plan('fun', 5000, FEB)] })
  const jan = view(rows), feb = view(rows, FEB)
  assert.equal(jan.owed, 3000); assert.equal(jan.lines.find((l) => l.item.id === 'fun').left, -3000)
  assert.equal(feb.lines.find((l) => l.item.id === 'fun').left, 2000)
  assert.equal(feb.lines.find((l) => l.item.id === 'save').left, 100000)
  assert.equal(feb.lines.find((l) => l.item.id === 'food').carried, 0)
})
test('money is never lost: balances plus Overflow, and the paycheck difference, equal what came in minus what went out', () => {
  const rows = base({ transactions: [tx('pay', 480000), tx('food', -65000), tx('fun', -9000), tx(null, -1234), tx(null, -5000, { transfer: true })], budget_moves: [move('save', 90000)] }), v = view(rows, JAN, '2027-02-02')
  assert.equal(v.overflow + v.payGap + v.lines.filter((l) => l.item.carries).reduce((s, l) => s + l.left, 0), 1000 + 480000 - 65000 - 9000 - 1234)
})
test('transfers are ignored, unsorted purchases still count, and old months are history', () => {
  assert.equal(view(base({ transactions: [tx(null, -5000, { transfer: true })] })).overflow, 435000)
  const v = view(base({ transactions: [tx(null, -5000), tx(null, 9999)] }))
  assert.equal(v.overflow, 430000); assert.equal(v.unsorted.length, 2)
  const past = view(base({ transactions: [tx('fun', -700, { month: '2026-12-01' }), tx('pay', 1000, { month: '2026-12-01' })] }), '2026-12-01')
  assert.ok(past.history); assert.equal(past.overflow, 300)
  assert.equal(view(base({ transactions: [tx('fun', -700, { month: '2026-12-01' })] })).lines.find((l) => l.item.id === 'fun').carried, 1000)
})
test('copying a plan fills only what is missing', () => {
  const rows = base({ budget_plans: [plan('food', 60000), plan('fun', 5000), plan('food', 1, FEB)] }), next = apply(rows, copyPlan(rows, FEB))
  assert.deepEqual(next.budget_plans.filter((p) => p.month === FEB).map((p) => [p.item_id, p.amount]), [['food', 1], ['fun', 5000]])
  assert.equal(copyPlan(next, FEB).length, 0)
})
test('amounts, months, averages and suggestions', () => {
  assert.deepEqual(['1,234.5', '$12', '.75', '-3.10', '', 'abc', '1.234', '-0'].map(cents), [123450, 1200, 75, -310, null, null, null, 0])
  assert.equal(money(-123456), '-$1,234.56'); assert.equal(addMonths('2026-12-01', 1), JAN); assert.equal(addMonths(JAN, -13), '2025-12-01')
  const at = (month, id, amount) => tx(id, amount, { month, date: month })
  const rows = base({ transactions: [at('2026-10-01', 'food', -30000), at('2026-11-01', 'food', -60000), at('2026-12-01', 'fun', -9000), at('2026-12-01', 'food', -90000)] })
  assert.equal(typical(rows, 'food', JAN, '2026-12-22'), 45000) // December isn't finished, so it isn't counted
  assert.equal(typical(rows, 'food', JAN, '2027-01-02'), 60000); assert.equal(typical(none, 'food', JAN, '2027-01-02'), null)
  assert.equal(suggest(rows, ' shop '), 'food'); assert.equal(suggest(rows, 'New place'), null)
})

const FILE = '\uFEFFGroup,Item,Type,Date,Merchant,Account,Amount,Note\r\nFood,Groceries,expense,12/31/2025,"Mart, The ""Big"" One",Card *1,-1,"x\ny"\r\nFood,Groceries,expense,01/05/2026,Mart,Card *1,-10.50,\r\nFood,Groceries,expense,01/05/2026,Mart,Card *1,-10.50,\r\nFun,Trips,fund,01/06/2026,Mart,,-10.50,\r\nIncome,Pay,income,01/02/2026,Work,,"2,000.00",\r\n'
test('EveryDollar files are read by budget month, and never added twice', () => {
  assert.equal(parseCsv(FILE)[0].Merchant, 'Mart, The "Big" One')
  const f = readFile('01-2026-EveryDollar-Transactions.csv', FILE, 'h')
  assert.deepEqual([...new Set(f.entries.map((e) => e.month))], ['2026-01-01']); assert.equal(f.entries[0].date, '2025-12-31')
  assert.deepEqual(f.entries.map((e) => e.repeat), [false, false, true, false, false])
  const made = importRows(none, 'h', f.entries), rows = { ...none, budget_groups: made.groups, budget_items: made.items, transactions: made.transactions }
  assert.equal(new Set(made.transactions.map((t) => t.id)).size, 5)
  assert.deepEqual(made.items.map((i) => [i.name, i.carries]), [['Groceries', false], ['Trips', true], ['Pay', false]])
  assert.equal(made.transactions.at(-1).amount, 200000)
  const again = importRows(rows, 'h', f.entries)
  assert.equal(again.transactions.length + again.items.length + again.groups.length, 0)
  assert.match(readFile('x.csv', 'a,b\n1,2', 'h').problem, /can read/)
  assert.match(readFile('x.csv', FILE.replace('-10.50', 'oops'), 'h').problem, /Row 3/)
})
test('a plan file sets amounts and balances, and points out categories it leaves out', () => {
  const rows = base({ budget_groups: [{ id: 'g', household_id: 'h', name: 'Food', income: false, position: 0 }], budget_items: [item('gro', 'g', { name: 'Groceries' }), item('old', 'g', { name: 'Old' })], budget_plans: [plan('gro', 1)] })
  const f = readFile('plan.csv', 'Group,Item,Planned,Carries over,Balance\nfood,groceries,500,no,\nIncome,Pay,4000,no,0\nFood,Treats,20,yes,-12.34', 'h'), p = planRows(rows, 'h', JAN, true, f.plan)
  assert.deepEqual(p.planned.map((x) => [x.item.id, x.amount]), [['gro', 50000]])
  assert.deepEqual(p.items.map((i) => [i.name, i.opening, i.carries]), [['Pay', 0, false], ['Treats', -1234, true]])
  assert.equal(planRows(rows, 'h', FEB, false, f.plan).items[1].opening, 0); assert.ok(!('opening' in planRows(rows, 'h', FEB, false, f.plan).changes[0].row))
  assert.equal(p.groups[0].income, true); assert.deepEqual(p.extra.map((i) => i.id), ['old'])
})

test('the budget is closed to helpers and strangers unless an owner allows it', async () => {
  const { db, as, h } = await setup()
  await as(A, `insert into public.budget_groups (id, household_id, name) values ('${A}', '${h}', 'Food')`)
  await as(A, `insert into public.budget_items (id, household_id, group_id, name) values ('${A}', '${h}', '${A}', 'Groceries')`)
  await as(A, `insert into public.transactions (household_id, item_id, month, date, merchant, amount) values ('${h}', '${A}', '${JAN}', '${JAN}', 'Mart', -1050)`)
  const id = (await as(A, `insert into public.members (household_id, user_id, display_name) values ('${h}','${HELPER}','Helper') returning id`)).rows[0].id
  await as(A, `insert into public.member_access values ('${id}','calendar','edit'),('${id}','tasks','edit')`)
  for (const t of ['budget_groups', 'budget_items', 'budget_months', 'budget_plans', 'budget_moves', 'transactions']) {
    for (const u of [HELPER, STRANGER]) assert.equal((await as(u, `select * from public.${t}`)).rows.length, 0)
    await assert.rejects(as('', `select * from public.${t}`, 'anon'), /permission denied/)
  }
  await assert.rejects(as(HELPER, `insert into public.transactions (household_id, month, date, merchant, amount) values ('${h}', '${JAN}', '${JAN}', 'X', 1)`), /row-level security/)
  assert.equal((await as(HELPER, `delete from public.transactions returning id`)).rows.length, 0)
  assert.equal((await as(HELPER, `update public.households set budget_start = '${JAN}' returning id`)).rows.length, 0)
  assert.equal((await as(A, `update public.households set budget_start = '${JAN}' returning id`)).rows.length, 1)
  await assert.rejects(as(A, `insert into public.transactions (household_id, month, date, merchant, amount) values ('${h}', '2027-01-02', '${JAN}', 'X', 1)`), /check constraint/)
  await db.query(`delete from public.budget_items`)
  assert.equal((await as(A, 'select item_id from public.transactions')).rows[0].item_id, null) // purchases outlive their category
})
test('imported rows fit the real database, even when sent twice', async () => {
  const { db, as, h } = await setup(), made = importRows(none, h, readFile('01-2026-x.csv', FILE, h).entries)
  const box = new Map(), sent = async (table, rows) => { for (const r of rows) await as(A, `insert into public.${table} (${Object.keys(r).join()}) values (${Object.values(r).map((v) => v === null ? 'null' : `'${String(v).replace(/'/g, "''")}'`).join()}) on conflict (id) do nothing`); return true }
  const store = new Store({ fetch: async () => [], send: async () => 'ok', addMany: sent, watch: () => () => {} }, 'u', { get: (k) => box.get(k) ?? null, set: (k, v) => box.set(k, v), remove: (k) => box.delete(k), keys: () => [...box.keys()] })
  for (let i = 0; i < 2; i++) assert.equal(await store.addMany([['budget_groups', made.groups], ['budget_items', made.items], ['transactions', made.transactions]]), true)
  assert.equal((await db.query('select count(*)::int n from public.transactions')).rows[0].n, 5)
})

test('deleting a category moves its history without changing totals, and can be undone', () => {
  const rows = base({ transactions: [tx('fun', -9000), tx('save', -100), tx('food', -500), tx(null, -5, { suggested_id: 'fun' })], budget_moves: [move('fun', 3000), move('save', 100)], budget_plans: [plan('pay', 500000), plan('fun', 5000), plan('fun', 700, FEB), plan('save', 200)] })
  const it = (id) => rows.budget_items.find((i) => i.id === id), ops = removeItem(rows, it('fun'), it('save')), after = apply(rows, ops)
  assert.deepEqual(heirs(rows, it('fun')).map((i) => i.id), ['save']); assert.deepEqual(heirs(rows, it('food')), []) // never income, or one that doesn't carry over
  for (const m of [JAN, FEB]) {
    const was = view(rows, m, '2027-03-02'), now = view(after, m, '2027-03-02'), left = (v) => v.lines.reduce((s, l) => s + l.left, 0)
    assert.equal(now.overflow, was.overflow); assert.equal(now.planned, was.planned); assert.equal(now.spent, was.spent); assert.equal(left(now), left(was))
  }
  for (const t of ['transactions', 'budget_plans', 'budget_moves']) assert.ok(!after[t].some((r) => r.item_id === 'fun' || r.suggested_id === 'fun'), t)
  const sorted = (r) => Object.fromEntries(TABLES.map((t) => [t, [...r[t]].sort((a, b) => a.id.localeCompare(b.id))]))
  assert.deepEqual(sorted(apply(after, inverse(rows, ops))), sorted(rows))
})
test('deleting a group keeps its categories in another', () => {
  const rows = base(), after = apply(rows, removeGroup({ ...rows, budget_groups: [...rows.budget_groups, { id: 'new', income: false }] }, 'out', 'new'))
  assert.deepEqual(after.budget_items.filter((i) => i.group_id === 'new').map((i) => i.position), [0, 1, 2]); assert.ok(!after.budget_groups.some((g) => g.id === 'out'))
})
test('deleting works in the real database, one change at a time, and so does undoing it', async () => {
  const { as, h } = await setup(), id = (n) => `40000000-0000-4000-8000-00000000000${n}`, q = (v) => v === null ? 'null' : `'${String(v).replace(/'/g, "''")}'`
  const send = async (ops) => { for (const o of ops) await as(A, o.kind === 'insert' ? `insert into public.${o.table} (${Object.keys(o.row)}) values (${Object.values(o.row).map(q)})` : o.kind === 'update' ? `update public.${o.table} set ${Object.entries(o.row).map(([k, v]) => `${k}=${q(v)}`)} where id='${o.id}'` : `delete from public.${o.table} where id='${o.id}'`) }
  const g = [1, 2].map((n) => ({ id: id(n), household_id: h, name: 'G' + n, income: false, position: n })), i = [3, 4].map((n) => ({ id: id(n), household_id: h, group_id: id(1), name: 'I' + n, carries: true, opening: n, hidden: false, position: n }))
  const p = [[5, 3, JAN], [6, 4, JAN], [7, 3, FEB]].map(([n, c, month]) => ({ id: id(n), household_id: h, item_id: id(c), month, amount: 10 })), t = [{ id: id(8), household_id: h, item_id: id(3), month: JAN, date: JAN, merchant: 'Shop', amount: -5, account: '', note: '', transfer: false, split_id: null, source: 'app' }]
  const rows = { ...none, budget_groups: g, budget_items: i, budget_plans: p, transactions: t }
  await send([['budget_groups', g], ['budget_items', i], ['budget_plans', p], ['transactions', t]].flatMap(([table, l]) => l.map((row) => ({ table, kind: 'insert', id: row.id, row }))))
  const one = removeItem(rows, i[0], i[1]), mid = apply(rows, one), two = removeGroup(mid, id(1), id(2))
  await send([...one, ...two])
  const read = async (sql) => (await as(A, sql)).rows
  assert.deepEqual(await read(`select name, group_id, opening from public.budget_items`), [{ name: 'I4', group_id: id(2), opening: 7 }]); assert.deepEqual((await read(`select amount from public.budget_plans order by month`)).map((r) => r.amount), [20, 10])
  await send([...inverse(mid, two), ...inverse(rows, one)])
  assert.equal((await read(`select item_id from public.transactions`))[0].item_id, id(3)); assert.equal((await read(`select * from public.budget_plans`)).length, 3); assert.equal((await read(`select * from public.budget_groups`)).length, 2)
})

test('a dragged category lands where it was dropped, and hidden ones keep their places', () => {
  const rows = { ...none, budget_items: [['a', 'x', 0], ['b', 'x', 1, { hidden: true }], ['c', 'x', 2], ['d', 'y', 5], ['e', 'y', 5]].map(([id, g, position, x]) => item(id, g, { position, ...x })) }
  const order = (ops, g) => apply(rows, ops).budget_items.filter((i) => i.group_id === g).sort((p, q) => p.position - q.position).map((i) => i.id).join('')
  assert.equal(order(placeItem(rows, 'c', 'x', 'a'), 'x'), 'cab'); assert.equal(order(placeItem(rows, 'a', 'x', null), 'x'), 'bca'); assert.equal(order(placeItem(rows, 'a', 'x', 'c'), 'x'), 'bac')
  const over = placeItem(rows, 'a', 'y', 'e'); assert.equal(order(over, 'y'), 'dae'); assert.equal(order(over, 'x'), 'bc')
  assert.equal(order(placeItem(rows, 'a', 'empty', null), 'empty'), 'a'); assert.equal(placeItem(rows, 'c', 'x', null).length, 0); assert.equal(placeItem(rows, 'c', 'x', 'c').length, 0)
  assert.deepEqual(apply(apply(rows, over), inverse(rows, over)).budget_items, rows.budget_items)
})

test('a typed amount sets the plan, and a plus or minus changes it', () => {
  assert.deepEqual(['500', '$1,234.50', '+25', '- 25.50', '-100', '0'].map((x) => typedPlan(x, 10000)), [50000, 123450, 12500, 7450, 0, 0])
  for (const bad of ['-100.01', 'abc', '', '+', '1.234', '1.234+1', '--5', '5+', '5 5', '100/0', '5*-2', '9999999*9', '5-6', '1e3', '1/3/']) assert.equal(typedPlan(bad, 10000), null, bad)
  // Sums, on their own or starting from the $100.00 already planned.
  const sums = { '100/2': 5000, '=100/2': 5000, '+2.50': 10250, '-1.70': 9830, '5+5': 1000, '2+3*4': 1400, '10-4-3': 300, '100/3': 3333, '200/3': 6667, '1,200 / 12': 10000, '$40 × 1.075': 4300, '/2': 5000, '÷4': 2500, '*1.5': 15000, '+100/2': 15000, '−1.70': 9830, '0.1+0.2': 30, '1.005*1': 101, '60x3': 18000, '500.00+20': 52000 }
  for (const [typed, is] of Object.entries(sums)) assert.equal(typedPlan(typed, 10000), is, typed)
})

test('sending what is left to Overflow empties the category, but never a fund\'s earlier savings', () => {
  const line = (rows, id, month, today) => view(rows, month, today).lines.find((l) => l.item.id === id)
  const rows = base({ transactions: [tx('food', -20000)] }), food = line(rows, 'food'), before = view(rows).overflow
  assert.deepEqual(spare(food, false), { plan: 40000, move: 0 })
  const sent = structuredClone(rows); sent.budget_plans.find((p) => p.item_id === 'food' && p.month === JAN).amount -= 40000
  assert.equal(view(sent).overflow, before + 40000); assert.equal(line(sent, 'food').left, 0); assert.equal(line(sent, 'food').planned, 20000)
  assert.deepEqual(spare(line(sent, 'food'), false), { plan: 0, move: 0 })
  const l = (x, carries = false) => ({ item: { carries }, planned: 0, moved: 0, carried: 0, spent: 0, left: 0, ...x })
  assert.deepEqual(spare(l({ planned: 5000, carried: 90000, left: 95000 }, true), false), { plan: 5000, move: 0 })
  assert.deepEqual(spare(l({ carried: 90000, left: 90000 }, true), false), { plan: 0, move: 0 })
  assert.deepEqual(spare(l({ planned: 5000, moved: 3000, left: 8000 }), false), { plan: 5000, move: 3000 })
  assert.deepEqual(spare(l({ planned: 5000, left: -100 }), false), { plan: 0, move: 0 })
  assert.deepEqual(spare(l({ planned: 5000, left: 5000 }), true), { plan: 0, move: 0 }) // a finished month already gave it back
})
