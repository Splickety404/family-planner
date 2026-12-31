// Lets Claude read and update the budget from this folder. The key stays in private/budget.key and is never printed.
//   node tools/budget.mjs read FILE.json               saves the whole budget in FILE.json
//   node tools/budget.mjs close FILE.csv [--save]      EveryDollar's month-end summary: that month's plan, and opening balances
//   node tools/budget.mjs transactions FILE.csv [--save]  EveryDollar's transactions for one month
//   node tools/budget.mjs change FILE.json [--save]    a list of { table, kind: insert or update, id, row }
// Without --save it only says what would change. Before saving, a copy of the budget goes in private/backups.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { money, monthView } from '../src/lib/budget.ts'
import { closeOps, readClose, readFile as readCsv, refreshOps } from '../src/lib/budgetImport.ts'
import { apply } from '../src/lib/changes.ts'

const at = (p) => new URL('../' + p, import.meta.url), [, , action, path, flag] = process.argv
const stop = (why) => { console.error(why); process.exit(1) }
if (!['read', 'close', 'transactions', 'change'].includes(action) || !path || (flag && flag !== '--save')) stop('Use: read FILE.json, or close FILE.csv, transactions FILE.csv or change FILE.json, each with --save to save')
const env = await readFile(at('.env.local'), 'utf8'), setting = (n) => new RegExp(`^${n}=["']?([^"'\\s]+)`, 'm').exec(env)?.[1]
const key = (await readFile(at('private/budget.key'), 'utf8').catch(() => stop('private/budget.key is missing. Run supabase/migrations/0010_budget_door.sql first and save the key it shows.'))).replace(/[^0-9a-f]/gi, '')
async function call(name, body) {
  const r = await fetch(`${setting('VITE_SUPABASE_URL')}/rest/v1/rpc/${name}`, { method: 'POST', headers: { apikey: setting('VITE_SUPABASE_PUBLISHABLE_KEY'), 'content-type': 'application/json' }, body: JSON.stringify({ k: key, ...body }) })
  const out = await r.json().catch(() => null)
  return r.ok ? out : stop(`Couldn't ${name === 'budget_read' ? 'read' : 'save'} the budget: ${out?.message ?? r.status}`)
}

const { household: home, ...rows } = await call('budget_read'), stamp = new Date().toISOString().replace(/[:.]/g, '-')
if (action === 'read') { await writeFile(path, JSON.stringify({ household: home, ...rows }, null, 1)); console.log(`Saved in ${path}. First month: ${home.budget_start ?? 'not chosen'}. ${rows.budget_items.length} categories, ${rows.transactions.length} transactions.`); process.exit() }
const text = await readFile(path, 'utf8'), say = (title, list, f) => { if (list.length) console.log(`\n${title} (${list.length})\n` + list.map((x) => '  ' + f(x)).join('\n')) }
let ops
if (action === 'close') {
  const file = readClose(basename(path), text); if (file.problem) stop(file.problem)
  const c = closeOps(rows, home.id, home.budget_start, file.month, file.lines); ops = c.ops
  console.log(`${file.month.slice(0, 7)}: ${ops.filter((o) => o.table === 'budget_plans').length} planned amounts to record.`)
  console.log(c.opens ? 'It closes the month before the budget starts, so its balances become the opening balances.' : `Balances are left alone: the budget starts ${home.budget_start ?? 'in a month not chosen yet'}.`)
  say('New categories', c.items, (i) => `${i.name}${i.carries ? `, carries over ${money(i.opening)}` : ''}`)
  say('Opening balances', c.balances, (b) => `${b.item.name}: ${money(b.from)} -> ${money(b.to)}`)
  say('Left over, but the category doesn’t carry over', c.dropped, (d) => `${d.item.name}: ${money(d.left)}`)
  say('Has an opening balance here but isn’t in the file', c.missing, (i) => `${i.name}: ${money(i.opening)}`)
} else if (action === 'transactions') {
  const file = readCsv(basename(path), text, home.id); if (file.problem || !file.entries.length) stop(file.problem ?? 'There are no transactions in this file.')
  const r = refreshOps(rows, home.id, file.entries); ops = r.ops
  const tx = (t) => `${t.date} ${t.merchant} ${money(t.amount)}`, name = (id) => rows.budget_items.find((i) => i.id === id)?.name ?? 'no category'
  console.log(`${file.entries.length} in the file, ${r.transactions.length} new, ${file.entries.length - r.transactions.length} already here.`)
  say('New categories', r.items, (i) => i.name)
  say('Moved to another category', r.moved, (m) => `${tx(m.t)}: ${name(m.t.item_id)} -> ${m.to.name}`)
  say('Here but no longer in the file. Remove these in the app if they’re wrong', r.gone, tx)
  say('Exact repeats, worth a look', file.entries.filter((e) => e.repeat), tx)
  const v = monthView(apply(rows, ops), home.budget_start, file.entries[0].month, new Date().toLocaleDateString('en-CA')), sum = (l, f) => l.reduce((s, x) => s + f(x), 0)
  console.log(`\nAfterwards: income ${money(sum(v.income, (l) => l.received))}, spent ${money(sum(v.lines, (l) => l.spent))}.`)
} else {
  ops = JSON.parse(text); if (!Array.isArray(ops)) stop('The file should hold a list of changes.')
  const name = (o) => { const r = { ...rows[o.table]?.find((x) => x.id === o.id), ...o.row }; return r.name ?? r.merchant ?? rows.budget_items.find((i) => i.id === r.item_id)?.name ?? o.id }
  say('Changes', ops, (o) => `${o.kind} ${o.table} ${name(o)}: ${JSON.stringify(o.row)}`)
}
if (!ops.length) console.log('\nNothing to change.')
else if (!flag) console.log(`\n${ops.length} changes. Nothing is saved yet. Add --save to save.`)
else {
  await mkdir(at('private/backups'), { recursive: true })
  await writeFile(at(`private/backups/${stamp}.json`), JSON.stringify({ household: home, ...rows }), { mode: 0o600 })
  const done = await call('budget_save', { changes: ops })
  console.log(`\nSaved: ${done.added} added, ${done.changed} changed. The copy from before is private/backups/${stamp}.json`)
}
