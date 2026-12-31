import { useRef, useState, type FormEvent, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { addMonths, cents, merchantKey, money, monthOf, monthView, heirs, planOp, removeGroup, removeItem, suggest, isSum, typedPlan, typical } from '../lib/budget.ts'
import { importRows, planRows, readFile, type FileResult } from '../lib/budgetImport.ts'
import { del, newId, put, set as change } from '../lib/changes.ts'
import { fmt, shortDate } from '../lib/dates.ts'
import type { Group, Item, Move, Op, Tx } from '../lib/types.ts'
import { byPlace, useApp, type AppState } from './app.ts'
import { Dialog } from './bits.tsx'
import { Icon } from './Icon.tsx'

export const monthName = (m: string, year = false) => fmt(m, year ? { month: 'long', year: 'numeric' } : { month: 'long' })
const plain = (c: number) => (c / 100).toFixed(2)
const Money = ({ label, value, set, focus }: { label: string; value: string; set: (v: string) => void; focus?: boolean }) =>
  <label>{label}<input inputMode="decimal" autoComplete="off" placeholder="0.00" value={value} autoFocus={focus} onChange={(e) => set(e.target.value)} /></label>

/** What a sum comes to, and the signs a phone's number keypad doesn't have. */
export function SumHelp({ box, text, set, planned }: { box: RefObject<HTMLInputElement | null>; text: string; set: (v: string) => void; planned: number }) {
  const to = isSum(text) ? typedPlan(text, planned) : null
  function add(sign: string) {
    const el = box.current!, from = el.selectionStart ?? text.length, end = el.selectionEnd ?? from
    flushSync(() => set(text.slice(0, from) + sign + text.slice(end)))
    el.focus(); el.setSelectionRange(from + 1, from + 1)
  }
  return <span className="sumhelp num"><span className="signs">{([['+', 'Plus'], ['-', 'Minus'], ['×', 'Times'], ['÷', 'Divided by']] as const).map(([s, name]) => <button key={s} type="button" tabIndex={-1} aria-label={name} onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()} onClick={(e) => { e.stopPropagation(); add(s) }}>{s === '-' ? '−' : s}</button>)}</span>
    <span className="is" role="status">{to !== null && `= ${money(to)}`}</span></span>
}

export function ItemOptions({ income, keep }: { income?: boolean; keep?: string | null }) {
  const { rows } = useApp()
  return byPlace(rows.budget_groups).filter((g) => income === undefined || g.income === income).map((g) => {
    const items = byPlace(rows.budget_items.filter((i) => i.group_id === g.id && (!i.hidden || i.id === keep)))
    return items.length > 0 && <optgroup key={g.id} label={g.name}>{items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</optgroup>
  })
}

export const moveOp = (a: AppState, item_id: string, month: string, amount: number): Op =>
  put('budget_moves', { id: newId(), household_id: a.home.id, item_id, month, amount, made_at: new Date().toISOString() } satisfies Move)

export const TxRow = ({ t }: { t: Tx }) => {
  const a = useApp(), item = a.rows.budget_items.find((i) => i.id === t.item_id)
  return <button className="li" onClick={() => a.open({ kind: 'tx', tx: t, month: t.month })}><span className="grow"><b style={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{t.merchant}</b><br />
    <span className={'sm ' + (item || t.transfer ? 'soft' : 'red')}>{shortDate(t.date, a.today)}, {t.transfer ? 'Transfer' : item?.name ?? 'Needs a category'}{t.split_id && ', split'}{t.pending && ', pending'}</span></span>
    <b className="num" style={t.amount > 0 && !t.transfer ? { color: 'var(--sage)' } : undefined}>{t.amount > 0 && !t.transfer ? '+' : ''}{money(t.transfer ? Math.abs(t.amount) : t.amount > 0 ? t.amount : -t.amount)}</b></button>
}

/** One category for one month. Its planned amount can change at any time. */
export function ItemSheet({ id, month }: { id: string; month: string }) {
  const a = useApp(), item = a.rows.budget_items.find((i) => i.id === id), v = monthView(a.rows, a.home.budget_start, month, a.today)
  const [text, setText] = useState(''), [move, setMove] = useState(''), [error, setError] = useState(''), box = useRef<HTMLInputElement>(null)
  if (!item) return <Dialog title="Category removed"><p>This category was deleted.</p></Dialog>
  const line = v.lines.find((l) => l.item.id === id), inc = v.income.find((l) => l.item.id === id), planned = (line ?? inc)!.planned
  const txs = a.rows.transactions.filter((t) => t.item_id === id && t.month === month).sort((x, y) => y.date.localeCompare(x.date)), usual = typical(a.rows, id, month, a.today)
  const amount = (typed: string) => { const c = cents(typed); if (c === null || c < 0) { setError('Enter an amount, like 25 or 25.50.'); return null } setError(''); return c }
  const save = (to: number) => {
    if (to < 0) return setError(`That’s more than the ${money(planned)} planned.`)
    a.run([planOp(a.rows, item, month, to)], `${item.name} is now ${money(to)}`); setText('')
  }
  const work = () => { const to = typedPlan(text, planned); if (to === null) return setError('That doesn’t work out to an amount. Try something like +2.50 or 100/2.'); setError(''); save(to) }
  const give = (n: number) => {
    if (!n) return setError('Enter an amount above zero.')
    a.run([moveOp(a, id, month, n)], n > 0 ? `${money(n)} moved to ${item.name}` : `${money(-n)} moved back to Overflow`); setMove('')
  }
  const act = (f: (c: number) => void, typed = text) => () => { const c = amount(typed); if (c !== null) f(c) }
  return (
    <Dialog title={item.name}>
      <dl className="sums num">
        {line && item.carries && !v.history && <><dt>From earlier months</dt><dd>{money(line.carried)}</dd></>}
        {!v.history && <><dt>{inc ? 'Monthly amount' : 'Planned'}</dt><dd>{money(planned)}</dd></>}
        {line && line.moved !== 0 && <><dt>{line.moved > 0 ? 'From Overflow' : 'Given to Overflow'}</dt><dd>{money(line.moved)}</dd></>}
        <dt>{inc ? 'Received' : 'Spent'}</dt><dd>{money(inc ? inc.received : line!.spent)}</dd>
        {line && !v.history && <><dt><b>{line.left < 0 ? 'Over by' : 'Left'}</b></dt><dd className={line.left < 0 ? 'red' : ''}><b>{money(Math.abs(line.left))}</b></dd></>}
      </dl>
      {inc && !v.history && <p className="soft sm">{planned ? 'The budget counts this monthly amount, whatever the paychecks come to.' : 'With no monthly amount, the budget counts what arrives.'}</p>}
      {!v.history && <>
        <div><label>{planned ? 'Change the planned amount' : 'Planned amount'}<input ref={box} inputMode="decimal" autoComplete="off" placeholder="0.00" value={text} onChange={(e) => { setText(e.target.value); setError('') }} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); work() } }} /></label><SumHelp box={box} text={text} set={setText} planned={planned} /></div>
        <div className="row wrap">{planned > 0 && !isSum(text) && <><button className="btn" onClick={act((c) => save(planned + c))}>Add</button><button className="btn" onClick={act((c) => save(planned - c))}>Subtract</button></>}
          <button className="btn p" onClick={work}>{planned && !isSum(text) ? 'Set to this' : 'Save'}</button></div>
        {usual !== null && usual > 0 && <button className="chip" style={{ justifySelf: 'start' }} onClick={() => save(usual)}>Use recent average, {money(usual)}</button>}
        {line && <>
        {line.left < 0 && <button className="btn p" onClick={() => give(-line.left)}>Cover {money(-line.left)} from Overflow</button>}
        {line.left < 0 && <p className="soft sm">{item.carries ? 'If it isn’t covered, it comes out of this fund next month.' : 'This has already come out of Overflow. Covering it here only records where the money came from.'}</p>}
        <details><summary>Move money to or from Overflow</summary><div style={{ display: 'grid', gap: 10, marginTop: 10 }}><Money label={`Amount. Overflow has ${money(v.overflow)}`} value={move} set={setMove} />
          <div className="row wrap"><button className="btn" onClick={act((c) => give(c), move)}>Add from Overflow</button><button className="btn" onClick={act((c) => c > Math.max(0, line.left) ? setError(`Only ${money(Math.max(0, line.left))} is left here.`) : give(-c), move)}>Give to Overflow</button></div></div></details></>}
      </>}
      {error && <p role="alert" className="error">{error}</p>}
      <div className="row sp"><h3>{monthName(month)}</h3><button className="btn" onClick={() => a.open({ kind: 'tx', tx: null, month, item: id })}><Icon name="plus" /> Add</button></div>
      <div>{txs.map((t) => <TxRow key={t.id} t={t} />)}{!txs.length && <p className="soft">Nothing recorded yet.</p>}</div>
      <button className="btn" onClick={() => a.open({ kind: 'budgetItem', id })}>Edit or delete category</button>
    </Dialog>
  )
}

/** Swaps a row with its neighbour, giving the whole list fresh places. */
function shift<T extends { id: string; position: number }>(table: 'budget_items' | 'budget_groups', list: T[], id: string, by: number): Op[] {
  const order = byPlace(list), at = order.findIndex((x) => x.id === id), to = at + by
  if (to < 0 || to >= order.length) return []
  order.splice(to, 0, order.splice(at, 1)[0])
  return order.flatMap((x, position) => x.position === position ? [] : [change(table, x.id, { position })])
}
const Order = ({ go }: { go: (by: number) => void }) => <div className="row"><button type="button" className="btn" onClick={() => go(-1)}>Move up</button><button type="button" className="btn" onClick={() => go(1)}>Move down</button></div>

export function BudgetItemForm({ id, group }: { id: string | null; group?: string }) {
  const a = useApp(), old = a.rows.budget_items.find((i) => i.id === id), start = a.home.budget_start
  const [name, setName] = useState(old?.name ?? ''), [groupId, setGroup] = useState(old?.group_id ?? group ?? byPlace(a.rows.budget_groups).find((g) => !g.income)?.id ?? ''), [carries, setCarries] = useState(old?.carries ?? false)
  const [opening, setOpening] = useState(old?.opening ? plain(old.opening) : ''), [error, setError] = useState('')
  const income = a.rows.budget_groups.find((g) => g.id === groupId)?.income ?? false, count = a.rows.transactions.filter((t) => t.item_id === id).length
  function save(e: FormEvent) {
    e.preventDefault()
    const balance = opening.trim() ? cents(opening) : 0, n = name.trim()
    if (!n) return setError('Give the category a name.')
    if (balance === null) return setError('Enter the balance as an amount, like 250 or -20.')
    if (a.rows.budget_items.some((i) => i.id !== id && i.group_id === groupId && i.name.toLowerCase() === n.toLowerCase())) return setError('This group already has a category with that name.')
    const keep = !income && carries, row = { name: n, group_id: groupId, carries: keep, opening: keep ? balance : 0 }
    const position = Math.max(-1, ...a.rows.budget_items.filter((i) => i.group_id === groupId && i.id !== id).map((i) => i.position)) + 1
    a.run([old ? change('budget_items', old.id, { ...row, ...(old.group_id !== groupId && { position }) }) : put('budget_items', { ...row, id: newId(), household_id: a.home.id, hidden: false, position } satisfies Item)], 'Category saved')
    a.close()
  }
  return (
    <Dialog title={old ? 'Edit category' : 'New category'}><form className="sh" style={{ padding: 0 }} onSubmit={save} noValidate>
      <label>Name<input value={name} maxLength={80} autoFocus={!old} onChange={(e) => setName(e.target.value)} /></label>
      <label>Group<select value={groupId} onChange={(e) => setGroup(e.target.value)}>{byPlace(a.rows.budget_groups).filter((g) => !old || g.income === income).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>
      {!income && <label className="cb"><input type="checkbox" checked={carries} onChange={(e) => setCarries(e.target.checked)} />This is a fund. What’s left carries over to next month</label>}
      {!income && carries && <Money label={start ? `Balance when ${monthName(start, true)} began` : 'Starting balance'} value={opening} set={setOpening} />}
      {error && <p role="alert" className="error">{error}</p>}
      <button className="btn p">Save category</button>
      {old && <><Order go={(by) => a.run(shift('budget_items', a.rows.budget_items.filter((i) => i.group_id === old.group_id && !i.hidden), old.id, by))} />
        <button type="button" className="btn" onClick={() => { a.run([change('budget_items', old.id, { hidden: !old.hidden })], old.hidden ? `${old.name} is back` : `${old.name} hidden. Its history is kept.`); a.close() }}>{old.hidden ? 'Show category again' : 'Hide category'}</button>
        <DeleteItem item={old} count={count} /></>}
    </form></Dialog>
  )
}

/** Deleting a category with history asks where that history should go, so no money goes missing. */
function DeleteItem({ item, count }: { item: Item; count: number }) {
  const a = useApp(), [open, setOpen] = useState(false), [to, setTo] = useState(''), [error, setError] = useState('')
  const choices = heirs(a.rows, item), moved = a.rows.budget_moves.some((m) => m.item_id === item.id), loses = (item.carries && item.opening !== 0) || moved
  function go() {
    const heir = choices.find((i) => i.id === to)
    if (count && !heir) return setError('Choose a category for its transactions.')
    a.run(removeItem(a.rows, item, heir), heir ? `${item.name} deleted. Its history is in ${heir.name}.` : `${item.name} deleted`); a.close()
  }
  if (!open) return <button type="button" className="btn d" onClick={() => setOpen(true)}>Delete category</button>
  return <div className="late" style={{ margin: 0, display: 'grid', gap: 12 }}>
    <h3>Delete {item.name}?</h3>
    {count || loses ? <>
      <p>{count ? `It has ${count.toLocaleString()} ${count === 1 ? 'transaction' : 'transactions'}. Choose a category to take ${count === 1 ? 'it' : 'them'}, along with any planned amounts and balance.` : 'It has money in it. Choose a category to take that, or it will be removed too.'} To keep its history separate, hide it instead.</p>
      <label>Move its history to<select value={to} onChange={(e) => { setTo(e.target.value); setError('') }}><option value="">{count ? 'Choose…' : 'Nowhere, remove it'}</option>
        {byPlace(a.rows.budget_groups).map((g) => { const list = byPlace(choices.filter((i) => i.group_id === g.id)); return list.length > 0 && <optgroup key={g.id} label={g.name}>{list.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</optgroup> })}</select></label>
      <p className="sm">{item.carries ? 'Only funds are listed.' : 'Funds aren’t listed.'}</p></> : <p>It has no transactions. Any amounts planned for it are removed.</p>}
    {error && <p role="alert" className="error">{error}</p>}
    <div className="row wrap"><button type="button" className="btn d" onClick={go}>Yes, delete it</button><button type="button" className="btn" onClick={() => setOpen(false)}>Keep it</button></div></div>
}

export function GroupForm({ id }: { id: string | null }) {
  const a = useApp(), old = a.rows.budget_groups.find((g) => g.id === id), [name, setName] = useState(old?.name ?? ''), [income, setIncome] = useState(!a.rows.budget_groups.some((g) => g.income))
  const items = a.rows.budget_items.filter((i) => i.group_id === id), hidden = items.filter((i) => i.hidden)
  const [sure, setSure] = useState(false), [to, setTo] = useState(''), [error, setError] = useState(''), others = byPlace(a.rows.budget_groups.filter((g) => g.id !== id && g.income === old?.income))
  function remove() {
    const target = others.find((g) => g.id === to)
    if (items.length && !target) return setError('Choose a group for its categories.')
    const names = new Set(a.rows.budget_items.filter((i) => i.group_id === to).map((i) => i.name.toLowerCase())), twice = items.find((i) => names.has(i.name.toLowerCase()))
    if (twice) return setError(`${target!.name} already has a category called ${twice.name}. Rename one first.`)
    a.run(removeGroup(a.rows, old!.id, target?.id), target ? `${old!.name} deleted. Its categories are in ${target.name}.` : `${old!.name} deleted`); a.close()
  }
  return (
    <Dialog title={old ? 'Edit group' : 'New group'}><form className="sh" style={{ padding: 0 }} onSubmit={(e) => {
      e.preventDefault(); const n = name.trim(); if (!n) return
      a.run([old ? change('budget_groups', old.id, { name: n }) : put('budget_groups', { id: newId(), household_id: a.home.id, name: n, income, position: Math.max(-1, ...a.rows.budget_groups.map((g) => g.position)) + 1 } satisfies Group)], 'Group saved'); a.close()
    }}>
      <label>Name<input value={name} maxLength={60} required autoFocus={!old} onChange={(e) => setName(e.target.value)} /></label>
      {!old && <label>Holds<select value={income ? 'in' : 'out'} onChange={(e) => setIncome(e.target.value === 'in')}><option value="out">Spending and savings</option><option value="in">Income</option></select></label>}
      <button className="btn p">Save group</button>
      {old && <Order go={(by) => a.run(shift('budget_groups', a.rows.budget_groups, old.id, by))} />}
      {hidden.length > 0 && <div><h3>Hidden categories</h3>{byPlace(hidden).map((i) => <button type="button" className="li" key={i.id} onClick={() => a.run([change('budget_items', i.id, { hidden: false })], `${i.name} is back`)}><span className="grow">{i.name}</span><span className="soft sm">Show again</span></button>)}</div>}
      {old && (!sure ? <button type="button" className="btn d" onClick={() => setSure(true)}>Delete group</button> : <div className="late" style={{ margin: 0, display: 'grid', gap: 12 }}>
        <h3>Delete {old.name}?</h3>
        {!items.length ? <p>It has no categories.</p> : !others.length ? <p>There’s no other group to take its categories. Add one first.</p> : <><p>Its {items.length === 1 ? 'category moves' : `${items.length} categories${hidden.length ? `, ${hidden.length} of them hidden,` : ''} move`} to another group and {items.length === 1 ? 'keeps its' : 'keep their'} history.</p>
          <label>Move {items.length === 1 ? 'it' : 'them'} to<select value={to} onChange={(e) => { setTo(e.target.value); setError('') }}><option value="">Choose…</option>{others.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label></>}
        {error && <p role="alert" className="error">{error}</p>}
        <div className="row wrap">{(!items.length || others.length > 0) && <button type="button" className="btn d" onClick={remove}>Yes, delete it</button>}<button type="button" className="btn" onClick={() => setSure(false)}>Keep it</button></div></div>)}
    </form></Dialog>
  )
}

/** Sends Overflow to one or more categories. */
export function OverflowSheet({ month }: { month: string }) {
  const a = useApp(), v = monthView(a.rows, a.home.budget_start, month, a.today)
  // Suggest the savings category used last, not one that was only being covered.
  const open = new Set(a.rows.budget_items.filter((i) => i.carries && !i.hidden).map((i) => i.id)), last = a.rows.budget_moves.filter((m) => m.amount > 0 && open.has(m.item_id)).sort((x, y) => y.made_at.localeCompare(x.made_at))[0]?.item_id ?? ''
  const [parts, setParts] = useState([{ item: last, text: v.overflow > 0 ? plain(v.overflow) : '' }]), [error, setError] = useState('')
  const used = parts.reduce((s, p) => s + (cents(p.text) ?? 0), 0), left = v.overflow - used, edit = (i: number, x: object) => setParts(parts.map((p, j) => j === i ? { ...p, ...x } : p))
  const history = a.rows.budget_moves.filter((m) => m.month === month).sort((x, y) => y.made_at.localeCompare(x.made_at))
  function save(e: FormEvent) {
    e.preventDefault()
    const full = parts.filter((p) => p.item || p.text.trim())
    if (!full.length || full.some((p) => !p.item || !((cents(p.text) ?? 0) > 0))) return setError('Choose a category and an amount above zero for each line.')
    if (left < 0) return setError(`That’s ${money(-left)} more than Overflow has.`)
    a.run(full.map((p) => moveOp(a, p.item, month, cents(p.text)!)), `${money(used)} moved from Overflow`); a.close()
  }
  return (
    <Dialog title="Use Overflow">
      <p>{monthName(month)} has <b className="num">{money(v.overflow)}</b> of Overflow.{v.expected !== v.received && <span className="soft"> It’s based on your monthly income, not the {money(v.received)} that {v.over ? 'arrived' : 'has arrived so far'}.</span>}</p>
      <form className="sh" style={{ padding: 0 }} onSubmit={save} noValidate>
        {parts.map((p, i) => <div className="two" key={i}><label>Category<select value={p.item} onChange={(e) => edit(i, { item: e.target.value })}><option value="">Choose…</option><ItemOptions income={false} /></select></label><Money label="Amount" value={p.text} set={(text) => edit(i, { text })} /></div>)}
        <div className="row sp wrap"><button type="button" className="btn" onClick={() => setParts([...parts, { item: '', text: left > 0 ? plain(left) : '' }])}><Icon name="plus" /> Another category</button><span className={'num ' + (left < 0 ? 'red' : 'soft')}>{money(Math.abs(left))} {left < 0 ? 'too much' : 'stays in Overflow'}</span></div>
        {error && <p role="alert" className="error">{error}</p>}
        <button className="btn p">Move money</button>
      </form>
      {history.length > 0 && <div><h3>Moved so far</h3>{history.map((m) => <div className="li" key={m.id}><span className="grow">{a.rows.budget_items.find((i) => i.id === m.item_id)?.name}</span><b className="num">{money(m.amount)}</b><button className="ib" aria-label="Remove this move" onClick={() => a.run([del('budget_moves', m.id)], 'Moved back')}><Icon name="x" /></button></div>)}</div>}
    </Dialog>
  )
}

type Kind = 'out' | 'in' | 'transfer'
export function TxForm({ tx, month, item }: { tx: Tx | null; month: string; item?: string }) {
  const a = useApp(), family = tx ? tx.split_id ? a.rows.transactions.filter((t) => t.split_id === tx.split_id) : [a.rows.transactions.find((t) => t.id === tx.id) ?? tx] : []
  const whole = family.reduce((s, t) => s + t.amount, 0), firstDay = monthOf(a.today) === month ? a.today : month
  const income = a.rows.budget_groups.filter((g) => g.income).map((g) => g.id), start = a.rows.budget_items.find((i) => i.id === item)
  const [kind, setKind] = useState<Kind>(tx ? tx.transfer ? 'transfer' : whole > 0 ? 'in' : 'out' : start && income.includes(start.group_id) ? 'in' : 'out')
  const [v, setV] = useState({ date: tx?.date ?? firstDay, month: tx?.month ?? month, merchant: tx?.merchant ?? '', account: tx?.account ?? '', note: tx?.note ?? '', total: tx ? plain(Math.abs(whole)) : '' })
  const [parts, setParts] = useState(family.length ? family.map((t) => ({ id: t.id, item: t.item_id ?? '', text: plain(Math.abs(t.amount)) })) : [{ id: newId(), item: item ?? '', text: '' }])
  const [chosen, setChosen] = useState(!!tx?.item_id || !!item), [guess, setGuess] = useState(false), [error, setError] = useState('')
  const set = (x: Partial<typeof v>) => setV({ ...v, ...x }), split = parts.length > 1, total = cents(v.total) ?? 0, left = total - parts.reduce((s, p) => s + (cents(p.text) ?? 0), 0)
  const accounts = [...new Set(a.rows.transactions.map((t) => t.account).filter(Boolean))].sort(), edit = (i: number, x: object) => setParts(parts.map((p, j) => j === i ? { ...p, ...x } : p))
  // Purchases outside the budget month happen at month ends, so offer the months on either side.
  const months = [...new Set([addMonths(monthOf(v.date || firstDay), -1), monthOf(v.date || firstDay), addMonths(monthOf(v.date || firstDay), 1), v.month])].sort()
  const recall = () => { if (chosen || split) return; const s = suggest(a.rows, v.merchant); setGuess(!!s); if (s) edit(0, { item: s }) }
  function save(e: FormEvent) {
    e.preventDefault()
    if (!v.merchant.trim()) return setError(kind === 'in' ? 'Say where the money came from.' : 'Say where it was spent.')
    if (!v.date) return setError('Choose a date.')
    if (total <= 0) return setError('Enter an amount above zero.')
    const many = split && kind !== 'transfer', sign = kind === 'in' || (kind === 'transfer' && whole > 0) ? 1 : -1
    if (many && parts.some((p) => !((cents(p.text) ?? 0) > 0))) return setError('Give each part an amount above zero.')
    if (many && left) return setError(left > 0 ? `${money(left)} isn’t in a part yet.` : `The parts are ${money(-left)} more than the total.`)
    const split_id = many ? family[0]?.split_id ?? newId() : null
    const base = { household_id: a.home.id, month: v.month, date: v.date, merchant: v.merchant.trim(), account: v.account.trim(), note: v.note.trim(), transfer: kind === 'transfer', split_id, source: tx?.source ?? 'app' }
    const rows: Tx[] = (many ? parts : parts.slice(0, 1)).map((p) => ({ ...base, id: p.id, item_id: kind === 'transfer' ? null : p.item || null, amount: sign * (many ? cents(p.text)! : total) }))
    a.run([...rows.map((r) => { const { id, ...x } = r; return family.some((t) => t.id === id) ? change('transactions', id, x) : put('transactions', tx ? { ...r, pending: family[0]?.pending ?? false, bank_text: family[0]?.bank_text ?? '' } : r) }), ...family.filter((t) => !rows.some((r) => r.id === t.id)).map((t) => del('transactions', t.id))], 'Transaction saved')
    a.close()
  }
  return (
    <Dialog title={tx ? 'Edit transaction' : 'New transaction'}><form className="sh" style={{ padding: 0 }} onSubmit={save} noValidate>
      <div className="seg">{([['out', 'Money out'], ['in', 'Money in'], ['transfer', 'Transfer']] as const).map(([k, n]) => <button type="button" key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>{n}</button>)}</div>
      {kind === 'transfer' && <p className="soft sm">For money moved between your own accounts, including card payments. It isn’t counted as income or spending.</p>}
      <div className="two"><Money label="Amount" value={v.total} set={(t) => set({ total: t })} focus={!tx} /><label>Date<input type="date" value={v.date} onChange={(e) => set({ date: e.target.value, ...(e.target.value && { month: monthOf(e.target.value) }) })} /></label></div>
      <label>{kind === 'in' ? 'From' : kind === 'transfer' ? 'Description' : 'Where'}<input value={v.merchant} maxLength={200} list="merchants" autoComplete="off" onChange={(e) => set({ merchant: e.target.value })} onBlur={recall} /></label>
      <datalist id="merchants">{[...new Map(a.rows.transactions.map((t) => [merchantKey(t.merchant), t.merchant])).values()].sort().map((m) => <option key={m} value={m} />)}</datalist>
      {kind !== 'transfer' && <>
        {parts.map((p, i) => <div key={p.id} className={split ? 'two' : ''}><label>Category<select value={p.item} onChange={(e) => { setChosen(true); setGuess(false); edit(i, { item: e.target.value }) }}><option value="">Choose later</option><ItemOptions keep={p.item} /></select></label>
          {split && <div className="row" style={{ alignItems: 'end', gap: 2 }}><div className="grow"><Money label="Amount" value={p.text} set={(text) => edit(i, { text })} /></div><button type="button" className="ib" aria-label="Remove this part" onClick={() => setParts(parts.filter((_, j) => j !== i))}><Icon name="x" /></button></div>}</div>)}
        {guess && <p className="soft sm" role="status">Suggested from past purchases here. Change it if it’s different this time.</p>}
        <div className="row sp wrap"><button type="button" className="btn" onClick={() => setParts([...(split ? parts : [{ ...parts[0], text: '' }]), { id: newId(), item: '', text: '' }])}>{split ? 'Add a part' : 'Split between categories'}</button>
          {split && left !== 0 && <span className={'num ' + (left < 0 ? 'red' : 'soft')}>{money(Math.abs(left))} {left < 0 ? 'too much' : 'left to split'}</span>}</div>
      </>}
      <div className="two"><label>Account (optional)<input value={v.account} maxLength={100} list="accounts" autoComplete="off" onChange={(e) => set({ account: e.target.value })} /></label>
        <label>Counts toward<select value={v.month} onChange={(e) => set({ month: e.target.value })}>{months.map((m) => <option key={m} value={m}>{monthName(m, true)}</option>)}</select></label></div>
      <datalist id="accounts">{accounts.map((x) => <option key={x} value={x} />)}</datalist>
      <label>Notes<textarea rows={2} value={v.note} onChange={(e) => set({ note: e.target.value })} /></label>
      {tx?.bank_text && <p className="soft sm" style={{ overflowWrap: 'anywhere' }}>The bank calls it “{tx.bank_text}”.{tx.pending && ' It’s still pending, so the amount can change.'}</p>}
      {error && <p role="alert" className="error">{error}</p>}
      <button className="btn p">Save transaction</button>
      {tx && <button type="button" className="btn d" onClick={() => { a.run(family.map((t) => del('transactions', t.id)), 'Transaction deleted'); a.close() }}>{family.length > 1 ? 'Delete all parts' : 'Delete transaction'}</button>}
    </form></Dialog>
  )
}

/** Brings in EveryDollar's transaction files, or a plan file for one month. */
export function ImportSheet({ month }: { month: string }) {
  const a = useApp(), [files, setFiles] = useState<FileResult[]>([]), [skip, setSkip] = useState<Set<string>>(new Set()), [hide, setHide] = useState(true), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const h = a.home.id, plan = files.flatMap((f) => f.plan), all = files.flatMap((f) => f.entries), bad = files.filter((f) => f.problem)
  const flip = (...keys: string[]) => { const s = new Set(skip), on = keys.every((k) => s.has(k)); keys.forEach((k) => on ? s.delete(k) : s.add(k)); setSkip(s) }
  const groups = [...new Set(all.map((e) => e.group))].map((g) => ({ g, items: [...new Set(all.filter((e) => e.group === g).map((e) => e.item))].sort() }))
  const k = (g: string, i: string) => g + '|' + i, entries = all.filter((e) => !skip.has(k(e.group, e.item)) && !skip.has(e.id)), made = importRows(a.rows, h, entries), repeats = all.filter((e) => e.repeat && !skip.has(k(e.group, e.item)))
  const p = planRows(a.rows, h, month, month === a.home.budget_start, plan)
  async function go() {
    setBusy(true); setError('')
    const ok = await a.addMany(plan.length ? [['budget_groups', p.groups], ['budget_items', p.items], ['budget_plans', p.plans]] : [['budget_groups', made.groups], ['budget_items', made.items], ['transactions', made.transactions]])
    setBusy(false)
    if (!ok) return setError('The import stopped before it finished. Check your connection and try again. Nothing will be added twice.')
    if (plan.length) a.run([...p.changes.map((c) => change('budget_items', c.id, c.row)), ...p.planned.map((x) => planOp(a.rows, x.item, month, x.amount)), ...(hide ? p.extra.map((i) => change('budget_items', i.id, { hidden: true })) : [])])
    a.say(plan.length ? `${monthName(month)}’s plan is in` : `${made.transactions.length.toLocaleString()} transactions added`); a.close()
  }
  return (
    <Dialog title="Import">
      <p className="soft">Choose the transaction files you saved from EveryDollar. You can pick several at once.</p>
      <label>Files<input type="file" accept=".csv,text/csv" multiple disabled={busy} onChange={async (e) => { const list = [...e.target.files ?? []]; setSkip(new Set()); setFiles(await Promise.all(list.map(async (f) => readFile(f.name, await f.text(), h)))) }} /></label>
      {bad.map((f) => <p key={f.name} role="alert" className="error">{f.name}: {f.problem}</p>)}
      {plan.length > 0 && all.length > 0 && <p role="alert" className="error">Import the plan file and the transaction files separately.</p>}
      {plan.length > 0 && !all.length && <>
        <p>This sets the plan for <b>{monthName(month, true)}</b>: {plan.length} categories, {money(plan.filter((x) => x.group.toLowerCase() !== 'income').reduce((s, x) => s + x.planned, 0))} planned.</p>
        {p.extra.length > 0 && <label className="cb"><input type="checkbox" checked={hide} onChange={(e) => setHide(e.target.checked)} />Hide the {p.extra.length} categories this file leaves out</label>}</>}
      {all.length > 0 && !plan.length && <>
        <p><b>{made.transactions.length.toLocaleString()}</b> new transactions{entries.length > made.transactions.length && <>, and {(entries.length - made.transactions.length).toLocaleString()} already here</>}.</p>
        <details><summary>Leave out groups or categories</summary>{groups.map(({ g, items }) => <div key={g} style={{ marginTop: 8 }}>
          <label className="cb"><input type="checkbox" checked={items.some((i) => !skip.has(k(g, i)))} onChange={() => { const s = new Set(skip), off = items.every((i) => s.has(k(g, i))); items.forEach((i) => off ? s.delete(k(g, i)) : s.add(k(g, i))); setSkip(s) }} /><b>{g}</b></label>
          <div style={{ paddingLeft: 24 }}>{items.map((i) => <label className="cb" key={i}><input type="checkbox" checked={!skip.has(k(g, i))} onChange={() => flip(k(g, i))} />{i}</label>)}</div></div>)}</details>
        {repeats.length > 0 && <div className="late" style={{ margin: 0 }}><h3>Possible duplicates</h3><p className="sm">Each of these matches another transaction exactly. Untick any that shouldn’t be counted twice.</p>
          {repeats.map((e) => <label className="cb" key={e.id}><input type="checkbox" checked={!skip.has(e.id)} onChange={() => flip(e.id)} /><span>{e.merchant}, {money(e.amount)}<br /><span className="soft sm">{fmt(e.date, { month: 'short', day: 'numeric', year: 'numeric' })}, {e.item}</span></span></label>)}</div>}</>}
      {error && <p role="alert" className="error">{error}</p>}
      {(plan.length > 0) !== (all.length > 0) && !bad.length && <button className="btn p" disabled={busy || (!plan.length && !made.transactions.length)} onClick={() => void go()}>{busy ? 'Adding…' : plan.length ? 'Use this plan' : 'Add transactions'}</button>}
    </Dialog>
  )
}

