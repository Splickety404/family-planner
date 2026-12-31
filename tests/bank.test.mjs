// Bringing in bank transactions: nothing twice, nothing lost, transfers not counted. Made-up purchases only.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cents, dayOf, explain, fromToken, lateText, plan, problems, read, SLOW, storeName, trusted, UNREACHED } from '../supabase/functions/bank-sync/plan.ts'
import { ask } from '../supabase/functions/bank-sync/ask.ts'
import { suggestions } from '../supabase/functions/sorter/check.ts'
import { storeKey, usual } from '../src/lib/budget.ts'
import { A, HELPER, STRANGER, setup } from './helpers.mjs'

const names = new Map([['card', 'Visa 1'], ['bank', 'Checking 2']])
const inc = (remote_id, amount, x = {}) => ({ account_id: 'card', remote_id, pending: false, amount, day: '2027-01-05', merchant: 'Corner Market', bank_text: 'CORNER MARKET', ...x })
/** A small bank: `check` runs one visit and keeps the result. */
function world(txs = []) {
  const w = { txs, seen: [], n: 0 }
  w.check = (incoming, x = {}) => {
    const s = plan(incoming, w.seen, w.txs, { complete: new Set(['card', 'bank']), cards: new Set(['card']), names, starts: '2027-01-01', today: '2027-01-08', newId: () => 'n' + ++w.n, ...x })
    w.txs = [...w.txs, ...s.add].filter((t) => !s.remove.includes(t.id)).map((t) => ({ ...t, ...s.change.find((c) => c.id === t.id)?.set }))
    const k = (o) => o.account_id + '|' + o.remote_id, gone = new Set(s.forget.map(k)), m = new Map(w.seen.filter((o) => !gone.has(k(o))).map((o) => [k(o), o]))
    for (const o of s.seen) m.set(k(o), o)
    w.seen = [...m.values()]; return s
  }
  return w
}
const sum = (w) => w.txs.filter((t) => !t.transfer).reduce((s, t) => s + t.amount, 0)
const typed = (id, amount, x = {}) => ({ id, item_id: 'food', date: '2027-01-04', merchant: 'Corner Market', amount, account: '', transfer: false, split_id: null, source: 'app', pending: false, ...x })

test('amounts, days and names are read exactly', () => {
  assert.deepEqual(['-33293.43', '100', '.5', '-0.10', '1.005', '1.500', 'x', ''].map(cents), [-3329343, 10000, 50, -10, null, 150, null, null])
  assert.equal(dayOf(Date.parse('2027-01-02T00:00:00Z') / 1000, 'America/Chicago'), '2027-01-02') // date only
  assert.equal(dayOf(Date.parse('2027-01-02T03:00:00Z') / 1000, 'America/Chicago'), '2027-01-01') // a real time
  assert.deepEqual([storeName('Target', 'TARGET 00012 X'), storeName('', 'SQ *NOODLE HOUSE 0042 SOMEWHERE'), storeName(null, '')], ['Target', 'Noodle House', 'Bank transaction'])
  const r = read({ id: 1, posted: 0, amount: '-4.00', description: 'CAFE' }, 'card', 'America/Chicago', '2027-01-08')
  assert.deepEqual([r.pending, r.day, r.amount], [true, '2027-01-08', -400]); assert.equal(read({ id: 1, amount: '0.00' }, 'card', 'UTC', ''), null)
})
test('checking again adds nothing, and two equal purchases both count', () => {
  const w = world(), list = [inc('1', -500), inc('2', -500), inc('1', -500, { account_id: 'bank' })]
  w.check(list); assert.equal(w.txs.length, 3); w.check(list); w.check(list); assert.equal(w.txs.length, 3)
  assert.deepEqual([w.txs[0].month, w.txs[0].account, w.txs[0].item_id, w.txs[0].source], ['2027-01-01', 'Visa 1', null, 'bank'])
})
test('nothing before the starting day comes in', () => { const w = world(); w.check([inc('1', -500, { day: '2026-12-31' }), inc('2', -600, { day: '2027-01-01' })]); assert.deepEqual(w.txs.map((t) => t.amount), [-600]) })
test('a deleted transaction stays deleted, even when it finishes later', () => {
  const w = world(); w.check([inc('1', -500), inc('p', -900, { pending: true })]); w.txs = []
  w.check([inc('1', -500), inc('q', -900, { day: '2027-01-06' })]); assert.equal(w.txs.length, 0)
})
test('a pending charge becomes the finished one, keeping its category', () => {
  const w = world(); w.check([inc('p', -2000, { pending: true })]); w.txs[0].item_id = 'food'
  w.check([inc('real', -2000, { day: '2027-01-07', merchant: 'Corner Market #4' })])
  assert.deepEqual(w.txs.map((t) => [t.item_id, t.amount, t.pending, t.date]), [['food', -2000, false, '2027-01-05']]); assert.equal(w.seen.length, 1)
})
test('a tip changes the amount, and a split keeps adding up', () => {
  const w = world(); w.check([inc('p', -4000, { pending: true })])
  const t = w.txs[0]; w.txs = [{ ...t, amount: -3000, split_id: 's', item_id: 'food' }, { ...t, id: 'x', amount: -1000, split_id: 's', item_id: 'fun' }]
  w.check([inc('real', -4800)]); assert.deepEqual(w.txs.map((x) => [x.amount, x.pending]), [[-3800, false], [-1000, false]])
})
test('a different, larger purchase isn’t mistaken for a tip', () => {
  const w = world(); w.check([inc('p', -4000, { pending: true })])
  w.check([inc('p', -4000, { pending: true }), inc('z', -4100)]); assert.equal(sum(w), -8100)
  w.check([inc('z', -4100), inc('y', -4100, { merchant: 'Gas Stop', bank_text: 'GAS STOP' })]); assert.equal(w.txs.length, 3)
})
test('a cancelled pending charge goes after three days, but not while the bank has trouble', () => {
  const w = world(); w.check([inc('p', -100, { pending: true })]); w.check([]); assert.equal(w.txs.length, 1)
  w.check([], { today: '2027-01-12', complete: new Set() }); assert.equal(w.txs.length, 1)
  w.check([], { today: '2027-01-11' }); assert.equal(w.txs.length, 0); assert.equal(w.seen.length, 0)
})
test('a pending charge that comes back isn’t removed later', () => {
  const w = world(), p = inc('p', -100, { pending: true }); w.check([p]); w.check([]); w.check([p], { today: '2027-01-10' }); w.check([], { today: '2027-01-12' }); assert.equal(w.txs.length, 1)
})
test('new numbers after signing in again don’t repeat purchases', () => {
  const w = world(); w.check([inc('1', -500), inc('2', -500)]); w.check([inc('a', -500), inc('b', -500)]); assert.equal(w.txs.length, 2)
  w.check([inc('a', -500), inc('b', -500), inc('c', -500)]); assert.equal(w.txs.length, 3)
})
test('purchases typed in or split from a receipt are matched, not added again', () => {
  const w = world([typed('t', -2500), typed('r1', -4000, { split_id: 's', source: 'receipt' }), typed('r2', -2000, { split_id: 's', source: 'receipt' })])
  w.check([inc('1', -2500), inc('2', -6000), inc('3', -2500, { merchant: 'Gas Stop', bank_text: 'GAS' })])
  assert.equal(w.txs.length, 4); assert.equal(sum(w), -11000); assert.equal(w.txs[0].account, 'Visa 1')
  w.check([inc('1', -2500), inc('2', -6000), inc('3', -2500, { merchant: 'Gas Stop', bank_text: 'GAS' })]); assert.equal(w.txs.length, 4)
})
test('a bank purchase sorted with a receipt isn’t used for another charge', () => {
  const w = world(); w.check([inc('1', -6000)]); const t = w.txs[0]
  w.txs = [{ ...t, amount: -4000, split_id: 's', source: 'receipt', item_id: 'a' }, { ...t, id: 'k', amount: -2000, split_id: 's', source: 'receipt', item_id: 'b' }]
  w.check([inc('1', -6000), inc('2', -6000, { day: '2027-01-06' })]); assert.equal(sum(w), -12000)
})
test('paying a card and moving savings count as transfers', () => {
  const w = world(), out = inc('1', -30000, { account_id: 'bank', merchant: 'Visa Payment', bank_text: 'VISA E-PAYMENT' }), back = inc('2', 30000, { day: '2027-01-07', merchant: 'Payment Received', bank_text: 'PAYMENT - THANK YOU' })
  w.check([out]); assert.equal(sum(w), -30000)
  w.check([out, back]); assert.equal(sum(w), 0); assert.ok(w.txs.every((t) => t.transfer))
})
test('a refund on one card isn’t paired with a purchase on another', () => {
  const w = world(); w.check([inc('1', -5000, { account_id: 'bank' }), inc('2', 5000)]); assert.ok(w.txs.every((t) => !t.transfer))
})
test('a filed payment is left the way someone filed it', () => {
  const w = world(), out = inc('1', -30000, { account_id: 'bank', bank_text: 'VISA PAYMENT' }); w.check([out]); w.txs[0].item_id = 'debt'
  w.check([out, inc('2', 30000, { merchant: 'Refund', bank_text: 'REFUND' })]); assert.equal(w.txs[0].transfer, false)
})
test('only SimpleFIN is ever contacted, and its messages are plain', () => {
  assert.ok(trusted('https://u:p@beta-bridge.simplefin.org/simplefin')); assert.ok(fromToken(btoa('https://bridge.simplefin.org/simplefin/claim/x') + '\n'))
  for (const bad of ['http://bridge.simplefin.org/x', 'https://simplefin.org.evil.test/', 'https://evilsimplefin.org/', 'https://127.0.0.1/', 'https://bridge.simplefin.org:8443/', 'nonsense']) { assert.equal(trusted(bad), null, bad); assert.equal(fromToken(btoa(bad)), null) }
  assert.equal(fromToken('%%%'), null)
  assert.equal(problems([], new Map()), null); assert.match(problems([{ code: 'con.auth', conn_id: 'c', msg: 'x' }], new Map([['c', 'Discover']])), /^Discover needs you to sign in/)
  assert.doesNotMatch(problems([{ code: 'act.failed', msg: '<b>Try later' }], new Map()), /</)
})
test('a refused check says when it happened and what SimpleFIN said', () => {
  assert.match(explain(402, 'Jan 5, 6:17 AM'), /on Jan 5, 6:17 AM and gave “payment required”.*Check now/); assert.doesNotMatch(explain(402, 'x', '<html>'), /It said/)
  assert.match(explain(402, 'x', { errlist: [{ code: 'gen.', msg: 'Subscription lapsed' }] }), /It said: Subscription lapsed/)
  assert.match(explain(500), /\(500\)/); assert.match(explain(503, 'Jan 5'), /temporarily unavailable on Jan 5 \(503\)/); assert.match(explain(0, 'Jan 5'), /^SimpleFIN couldn’t be reached on Jan 5, even on a second try\. The next/); assert.match(explain(SLOW, 'Jan 5'), /up, but took too long with every one of your accounts on Jan 5\./)
})
test('the bank connection is hidden, and helpers can’t see accounts', async () => {
  const { db, as, h } = await setup()
  await db.exec(`insert into private.bank_access (household_id, url) values ('${h}', 'https://x'); insert into public.bank_links (id, household_id, starts_on) values ('${h}', '${h}', '2027-01-01');
    insert into public.bank_accounts (household_id, remote_key, name) values ('${h}', 'k', 'Visa')`)
  await as(A, `insert into public.members (household_id, user_id, display_name) values ('${h}','${HELPER}','Helper')`)
  for (const t of ['bank_links', 'bank_accounts']) {
    assert.equal((await as(A, `select * from public.${t}`)).rows.length, 1)
    for (const u of [HELPER, STRANGER]) assert.equal((await as(u, `select * from public.${t}`)).rows.length, 0)
    await assert.rejects(as('', `select * from public.${t}`, 'anon'), /permission denied/); await assert.rejects(as(A, `delete from public.${t}`), /permission denied/)
  }
  for (const t of ['bank_access', 'bank_seen']) await assert.rejects(as(A, `select * from private.${t}`), /permission denied/)
  assert.equal((await as(A, 'update public.bank_accounts set active = true returning id')).rows.length, 1)
  assert.equal((await as(HELPER, 'update public.bank_accounts set active = false returning id')).rows.length, 0)
  await assert.rejects(as(A, `update public.bank_accounts set balance = 1`), /permission denied/); await assert.rejects(as(A, `update public.bank_links set problem = 'x'`), /permission denied/)
})
test('a store is remembered only when it nearly always goes to one category', () => {
  const t = (merchant, item_id, amount = -100, date = '2027-01-02') => ({ id: merchant + item_id + amount, merchant, item_id, amount, date, transfer: false })
  const rows = { budget_items: [{ id: 'food', hidden: false }, { id: 'fun', hidden: false }, { id: 'old', hidden: true }], transactions: [
    t('Corner Market #12', 'food', -1), t('CORNER MARKET 44 SOMEWHERE', 'food', -2), t('Target', 'food', -1), t('Target', 'fun', -2), t('Target', 'fun', -3), t('Gym', 'old'), t('Work', 'food', 500)] }
  const say = usual(rows)
  assert.deepEqual([say(t('Corner Market 9', null)), say(t('TARGET', null)), say(t('Gym', null)), say(t('New Place', null)), say(t('Work', null, -5))], ['food', null, null, null, null])
  assert.equal(storeKey('AMZN Mktp US*2A3B'), storeKey('Amazon.com')); assert.equal(storeKey('7-11'), '7-11')
})
test('the sorter can only suggest categories that exist', () => {
  const ok = new Set(['food'])
  assert.deepEqual(suggestions([{ id: A, category: 'food', amount: 5 }, { id: A, category: null }], ok), [{ id: A, category: 'food' }])
  for (const bad of ['x', [{ id: '1', category: 'food' }], [{ id: A, category: 'nope' }], [null], Array(201).fill({ id: A })]) assert.ok('error' in suggestions(bad, ok))
})

test('one slow bank doesn’t hold up the others, and nothing private is logged', async () => {
  const U = 'https://user:hush@beta-bridge.simplefin.org/simplefin', T = { all: 40, each: 40, info: 40, again: 1 }, log = [], old = console.error; console.error = (...x) => log.push(x.join(' '))
  const hang = (o) => new Promise((_, no) => { const t = setTimeout(() => {}, 5000); o.signal.addEventListener('abort', () => { clearTimeout(t); no(o.signal.reason) }) }), ok = (body, status = 200) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })
  const calls = [], run = (f, ids = ['a', 'b']) => { calls.length = 0; return ask(U, { pending: '1' }, ids, async (url, o) => { const u = new URL(url); calls.push(u); assert.equal(u.username + u.password, ''); return f(u.pathname.endsWith('/info') ? 'info' : u.searchParams.get('account'), o) }, T) }
  const one = (id) => ok({ errlist: [], accounts: [{ id, conn_id: 'c' }], connections: [{ conn_id: 'c', org_name: 'Bank' }] })
  try {
    assert.equal((await run(() => ok({ accounts: [] }))).accounts.length, 0); assert.equal(calls.length, 1) // a normal check asks once
    const some = await run((id, o) => id === 'a' ? one(id) : id === 'info' ? ok('{}') : hang(o))
    assert.deepEqual([some.accounts.map((x) => x.id), some.connections.length, some.late], [['a'], 1, ['b']]); assert.ok(calls.filter((u) => u.searchParams.get('account')).every((u) => u.searchParams.get('pending') === '1'))
    assert.deepEqual((await run((id, o) => id && id !== 'info' ? one(id) : id ? ok('{}') : hang(o))).late, [])
    assert.equal((await run((id, o) => id === 'info' ? ok('{}') : hang(o))).status, SLOW); assert.equal((await run((_, o) => hang(o))).status, UNREACHED)
    assert.equal((await run((id, o) => id === 'a' ? ok({ errlist: [] }, 402) : hang(o))).status, 402); assert.equal((await run(() => ok('<html>', 503))).status, 503); assert.equal(calls.length, 1)
    let n = 0; assert.ok((await run(() => { if (!n++) throw new TypeError('user:hush'); return ok({ accounts: [] }) })).accounts); assert.equal((await run(() => { throw new TypeError('user:hush') })).status, 0)
    assert.equal((await ask('https://evil.test/', {}, [], () => assert.fail(), T)).status, 403)
  } finally { console.error = old }
  assert.ok(log.length && !log.some((l) => /hush|user/.test(l)))
  assert.equal(lateText([]), null); assert.match(lateText(['Bank Card']), /^SimpleFIN took too long with Bank Card\./)
})
