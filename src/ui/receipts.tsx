import { useEffect, useMemo, useRef, useState } from 'react'
import { money, monthOf, usual } from '../lib/budget.ts'
import { del, idFrom, newId, set as change } from '../lib/changes.ts'
import { shortDate } from '../lib/dates.ts'
import { openReceipt } from '../lib/readReceipt.ts'
import { byCategory, matchFor, nearby, refundFor, sortReceipt, waiting, withMemory } from '../lib/sorting.ts'
import type { Receipt, ReceiptLine, Rows, Tx } from '../lib/types.ts'
import { useApp } from './app.ts'
import { Dialog } from './bits.tsx'
import { ItemOptions, TxRow } from './budget.tsx'
import { Icon } from './Icon.tsx'

/** Money still needing a home, whatever month it's in. */
const unsorted = (rows: Rows) => rows.transactions.filter((t) => !t.item_id && !t.transfer).sort((a, b) => b.date.localeCompare(a.date))
export const toSortCount = (rows: Rows) => waiting(rows).length + unsorted(rows).length

function status(rows: Rows, r: Receipt): [string, boolean] {
  if (r.total === null) return [r.question || 'Waiting for Claude to read it', false]
  const left = withMemory(rows, r).filter((l) => !l.item_id).length
  return left ? [`${left} of ${r.lines.length} items need a category`, false] : ['Ready to check', true]
}

export function ToSort() {
  const a = useApp(), pick = useRef<HTMLInputElement>(null), [busy, setBusy] = useState(false), [problems, setProblems] = useState<string[]>([])
  const receipts = waiting(a.rows), loose = unsorted(a.rows)
  const past = useMemo(() => usual(a.rows), [a.rows]), open = new Map(a.rows.budget_items.filter((i) => !i.hidden).map((i) => [i.id, i]))
  /** A return first, then habit, then Claude. */
  const ideas = loose.map((t) => {
    const back = refundFor(a.rows, t), mine = past(t)
    const [id, why] = back ? [back.line.item_id, `Looks like the refund for ${back.line.name}.`] : mine ? [mine, 'You usually file it here.'] : [t.suggested_id, 'Claude suggests this.']
    const item = open.get(id ?? '')
    return { t, item, why }
  })
  const ready = ideas.filter((x) => x.item)
  async function add(files: File[]) {
    setBusy(true); setProblems([])
    const bad: string[] = [], seen = new Set(a.rows.receipts.map((r) => r.id))
    let added = 0
    for (const f of files) {
      try {
        const got = await openReceipt(f), base = { household_id: a.home.id, added_at: new Date().toISOString(), sorted_at: null, question: '' }
        const r: Receipt = 'raw' in got ? { ...base, id: idFrom([a.home.id, got.raw.store, got.raw.ref].join('|')), store: got.raw.store, ref: got.raw.ref, bought_on: got.raw.bought_on, total: got.raw.total, lines: got.lines }
          : { ...base, id: newId(), store: got.store, ref: '', bought_on: null, total: null, lines: [] }
        if (seen.has(r.id)) { bad.push(`${f.name} was already added.`); continue }
        if (await a.addMany([['receipts', [r]], ['receipt_files', 'pages' in got ? [{ id: r.id, household_id: a.home.id, pages: got.pages }] : []]])) { seen.add(r.id); added++ } else bad.push(`${f.name} couldn’t be saved. Check your connection and try again.`)
      } catch { bad.push(`${f.name} couldn’t be opened.`) }
    }
    setBusy(false); setProblems(bad)
    if (added) a.say(added === 1 ? 'Receipt added' : `${added} receipts added`)
  }
  return <div className="tl">
    <div className="card" style={{ display: 'grid', gap: 10 }}><p>Add a receipt when a purchase belongs in more than one category.</p>
      <input ref={pick} type="file" hidden multiple accept="application/pdf,image/jpeg,image/png" aria-label="Receipt files" onChange={(e) => { const f = [...e.target.files ?? []]; e.target.value = ''; if (f.length) void add(f) }} />
      <button className="btn p" disabled={busy} onClick={() => pick.current!.click()}><Icon name="plus" /> {busy ? 'Adding…' : 'Add receipts'}</button>
      <p className="soft sm">Pictures are kept only until the purchase is sorted.</p>
      {problems.map((p) => <p key={p} role="alert" className="error">{p}</p>)}</div>
    {receipts.length > 0 && <section className="sec"><h2>Receipts</h2><div className="card">{receipts.map((r) => { const [text, ready] = status(a.rows, r); return <button className="li" key={r.id} onClick={() => a.open({ kind: 'receipt', id: r.id })}>
      <span className="grow"><b>{r.store}{r.bought_on && `, ${shortDate(r.bought_on, a.today)}`}</b><br /><span className="sm" style={{ color: ready ? 'var(--sage)' : 'var(--soft)', fontWeight: ready ? 600 : 400 }}>{text}</span></span>{r.total !== null && <b className="num">{money(r.total)}</b>}<Icon name="right" /></button> })}</div></section>}
    {loose.length > 0 && <section className="sec"><h2>Needs a category</h2>
      {ready.length > 1 && <button className="btn" style={{ marginBottom: 10 }} onClick={() => a.run(ready.map(({ t, item }) => change('transactions', t.id, { item_id: item!.id })), `${ready.length} filed as suggested`)}>File all {ready.length} suggestions</button>}
      <div className="card">{ideas.map(({ t, item, why }) => <div key={t.id} className="idea"><TxRow t={t} />
        {item && <div className="row wrap" style={{ paddingBottom: 12 }}><button className="btn" onClick={() => a.run([change('transactions', t.id, { item_id: item.id })], `Filed under ${item.name}`)}>File under {item.name}</button><span className="soft sm">{why}</span></div>}</div>)}</div></section>}
    {!receipts.length && !loose.length && <p className="empty">Everything is sorted.</p>}
  </div>
}

export function ReceiptSheet({ id }: { id: string }) {
  const a = useApp(), r = a.rows.receipts.find((x) => x.id === id)
  if (!r) return <Dialog title="Receipt removed"><p>This receipt was removed.</p></Dialog>
  // Starts over when Claude's suggestions arrive while the sheet is open.
  return r.total === null ? <Unread r={r} /> : <Sorter key={JSON.stringify(r.lines)} r={r} />
}

const Remove = ({ r }: { r: Receipt }) => { const a = useApp(); return <button className="btn d" onClick={() => { a.run([del('receipts', r.id)]); a.say('Receipt removed'); a.close() }}>Remove receipt</button> }

function Unread({ r }: { r: Receipt }) {
  const a = useApp(), [pages, setPages] = useState<string[] | null>(null)
  useEffect(() => { let on = true; void a.pages(r.id).then((p) => { if (on) setPages(p ?? []) }); return () => { on = false } }, [r.id]) // eslint-disable-line
  return <Dialog title="New receipt"><p>{r.question || 'Claude will read this the next time it checks for receipts.'}</p>
    {pages === null ? <p className="soft">Opening the picture…</p> : pages.length ? pages.map((p, i) => <img key={i} src={p} alt={`Receipt, part ${i + 1}`} style={{ width: '100%', borderRadius: 12 }} />) : <p className="soft">The picture isn’t available. Remove this receipt and add it again.</p>}
    <Remove r={r} /></Dialog>
}

function Sorter({ r }: { r: Receipt }) {
  const a = useApp(), [lines, setLines] = useState<ReceiptLine[]>(() => withMemory(a.rows, r)), near = nearby(a.rows, r)
  const [picked, setPicked] = useState<string[]>(() => matchFor(a.rows, r)?.map((t) => t.id) ?? []), [error, setError] = useState('')
  const charges = near.filter((t) => picked.includes(t.id)), found = -charges.reduce((s, t) => s + t.amount, 0), fits = !charges.length || found === r.total
  const edit = (i: number, item_id: string | null) => setLines(lines.map((l, j) => j === i ? { ...l, item_id } : l)), left = lines.filter((l) => !l.item_id).length
  const name = (item: string) => a.rows.budget_items.find((i) => i.id === item)?.name ?? ''
  const describe = (t: Tx) => `${shortDate(t.date, a.today)}, ${t.item_id ? name(t.item_id) : 'no category'}`
  const save = () => {
    if (left) return setError(`${left} ${left === 1 ? 'item needs' : 'items need'} a category.`)
    if (!fits) return setError(`The charges you chose come to ${money(found)}, not ${money(r.total!)}.`)
    a.run(sortReceipt(r, lines, charges), 'Purchase sorted'); a.close()
  }
  return <Dialog title={`${r.store}, ${money(r.total!)}`}>
    <p className="soft">{shortDate(r.bought_on!, a.today)}{r.ref && `, number ${r.ref}`}</p>
    {r.question && <p className="late" style={{ margin: 0 }}>{r.question}</p>}
    <div>{lines.map((l, i) => <div key={i} style={{ padding: '12px 0', borderTop: '1px solid var(--line)' }}>
      <div className="row sp" style={{ alignItems: 'start' }}><b style={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{l.name}</b><b className="num" style={{ flex: 'none' }}>{money(l.amount)}</b></div>
      {l.returned && <p className="sm soft">{l.returned === 'started' ? `Return started. Expect up to ${money(l.full ?? l.amount)} back.` : 'Returned.'}</p>}
      <select aria-label={`Category for ${l.name}`} style={{ marginTop: 8, ...(!l.item_id && { borderColor: 'var(--blush)' }) }} value={l.item_id ?? ''} onChange={(e) => { setError(''); edit(i, e.target.value || null) }}><option value="">Choose a category</option><ItemOptions income={false} keep={l.item_id} /></select></div>)}</div>
    <p className="soft sm">Prices include each item’s share of tax, fees, discounts and gift cards.</p>
    {!left && <dl className="sums num">{[...byCategory(lines)].map(([item, n]) => <div key={item} style={{ display: 'contents' }}><dt>{name(item)}</dt><dd>{money(n)}</dd></div>)}</dl>}
    {r.total! > 0 && (near.length ? <fieldset style={{ display: 'grid', gap: 0 }}><legend>{charges.length ? 'Paid by' : 'Which purchase is this?'}</legend>{near.map((t) => <label className="cb" key={t.id}><input type="checkbox" checked={picked.includes(t.id)} onChange={(e) => { setError(''); setPicked(e.target.checked ? [...picked, t.id] : picked.filter((x) => x !== t.id)) }} /><span className="grow">{describe(t)}</span><span className="num">{money(-t.amount)}</span></label>)}
      <p className="soft sm">{charges.length ? 'Saving replaces how these are sorted now.' : `If none of these match, saving adds a new ${money(r.total!)} purchase.`}</p></fieldset> : <p className="soft">Saving adds this as a new purchase in {new Date(monthOf(r.bought_on!) + 'T12:00').toLocaleString('en-US', { month: 'long' })}.</p>)}
    {error && <p role="alert" className="error">{error}</p>}
    <button className="btn p" onClick={save}>{r.total === 0 ? 'Done' : charges.length ? 'Save split' : 'Add purchase'}</button>
    <Remove r={r} />
  </Dialog>
}
