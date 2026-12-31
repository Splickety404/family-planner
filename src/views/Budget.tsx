import { Fragment, useLayoutEffect, useState, type ReactNode, type RefObject } from 'react'
import { addMonths, copyPlan, money, monthOf, monthView, placeItem } from '../lib/budget.ts'
import { idFrom, put, del, set as change } from '../lib/changes.ts'
import { byPlace, useApp } from '../ui/app.ts'
import { leftText, monthName, TxRow } from '../ui/budget.tsx'
import { useDrag } from '../ui/drag.ts'
import { ToSort, toSortCount } from '../ui/receipts.tsx'
import { Top } from '../ui/bits.tsx'
import { Icon } from '../ui/Icon.tsx'

const Bar = ({ part, of, over }: { part: number; of: number; over?: boolean }) => <div className={'bar' + (over ? ' over' : '')} style={{ margin: '6px 0' }}><i style={{ width: `${over ? 100 : of > 0 ? Math.max(0, Math.min(100, part / of * 100)) : 0}%` }} /></div>

/** On wide screens each group slides up under the one above it. Reading order stays the same. */
function Columns({ box, children }: { box: RefObject<HTMLDivElement | null>; children: ReactNode }) {
  useLayoutEffect(() => {
    const cards = [...box.current!.children] as HTMLElement[], fit = (c: HTMLElement) => c.style.setProperty('--rows', String(Math.ceil(c.offsetHeight) + 14))
    cards.forEach(fit)
    const watch = new ResizeObserver((list) => list.forEach((x) => fit(x.target as HTMLElement)))
    cards.forEach((c) => watch.observe(c))
    return () => watch.disconnect()
  })
  return <div className="bgrid" ref={box} style={{ marginTop: 12 }}>{children}</div>
}

export function Budget({ month, setMonth }: { month: string; setMonth: (m: string) => void }) {
  const a = useApp(), { rows, home, today } = a, [show, setShow] = useState<'plan' | 'activity' | 'sort'>('plan'), [find, setFind] = useState('')
  const v = monthView(rows, home.budget_start, month, today), start = home.budget_start, next = addMonths(monthOf(today), 1)
  const last = addMonths(month, -1), before = start && last >= start && last < monthOf(today) ? monthView(rows, start, last, today) : null
  const copy = v.set || v.history ? [] : copyPlan(rows, month), firstPlan = !rows.budget_plans.some((p) => p.month === month)
  const seen = (hidden: boolean, ...n: number[]) => (!hidden && !v.history) || n.some(Boolean)
  const txs = rows.transactions.filter((t) => t.month === month && (!find || [t.merchant, t.note, t.account, rows.budget_items.find((i) => i.id === t.item_id)?.name ?? ''].some((x) => x.toLowerCase().includes(find.toLowerCase())))).sort((x, y) => y.date.localeCompare(x.date) || x.merchant.localeCompare(y.merchant))
  const kind = (g: string | undefined) => rows.budget_groups.find((x) => x.id === g)?.income, item = (id: string) => rows.budget_items.find((i) => i.id === id)
  // Income and spending are counted differently, so categories stay on their own side.
  const { box, spot, pick } = useDrag((id, g) => kind(item(id)?.group_id) === kind(g), (s) => {
    const it = item(s.id), group = rows.budget_groups.find((g) => g.id === s.group)
    if (!it || !group) return
    if (it.group_id !== group.id && rows.budget_items.some((i) => i.group_id === group.id && i.name.toLowerCase() === it.name.toLowerCase())) return a.say(`${group.name} already has a category called ${it.name}`)
    const ops = placeItem(rows, s.id, s.group, s.before)
    if (ops.length) a.run(ops, it.group_id === group.id ? `${it.name} moved` : `${it.name} moved to ${group.name}`)
  })
  const gap = (g: string, before: string | null) => spot?.group === g && spot.before === before && <div className="gap" aria-hidden="true" />
  const lifted = (id: string) => 'cat' + (spot?.id === id ? ' lifted' : '')
  const waiting = txs.filter((t) => !t.item_id && !t.transfer)
  return <>
    <Top title="Budget"><div className="row" style={{ gap: 0 }}><button className="ib" aria-label="Previous month" onClick={() => setMonth(last)}><Icon name="left" /></button><b style={{ minWidth: 118, textAlign: 'center' }}>{monthName(month, true)}</b><button className="ib" aria-label="Next month" onClick={() => setMonth(addMonths(month, 1))}><Icon name="right" /></button></div></Top>
    {rows.bank_links[0]?.problem && <button className="late row sp" style={{ width: '100%' }} onClick={() => a.open({ kind: 'bank' })}><b>{rows.bank_links[0].problem}</b><Icon name="right" /></button>}
    {!start && <div className="card tl" style={{ marginBottom: 14, display: 'grid', gap: 12 }}><h2>Choose your first month</h2><p className="soft">Months before it are kept as history. You can bring in EveryDollar’s records before or after choosing.</p>
      <div className="row wrap">{[next, monthOf(today)].map((m, i) => <button key={m} className={'btn' + (i ? '' : ' p')} onClick={() => { a.run([change('households', home.id, { budget_start: m })], `The budget starts in ${monthName(m, true)}`); setMonth(m) }}>Start in {monthName(m)}</button>)}</div></div>}
    <div className="seg" style={{ maxWidth: 420, marginBottom: 14 }}>{([['plan', 'Month'], ['activity', 'Activity'], ['sort', `To sort${toSortCount(rows) ? ` (${toSortCount(rows)})` : ''}`]] as const).map(([k, n]) => <button key={k} aria-pressed={show === k} onClick={() => setShow(k)}>{n}</button>)}</div>
    {show === 'sort' ? <ToSort /> : show === 'activity' ? <div className="tl">
      <input type="search" aria-label="Search this month" placeholder="Search this month" value={find} onChange={(e) => setFind(e.target.value)} />
      {waiting.length > 0 && <div className="late"><h3>Needs a category</h3>{waiting.map((t) => <TxRow key={t.id} t={t} />)}</div>}
      <div className="card" style={{ marginTop: 12 }}>{txs.filter((t) => !waiting.includes(t)).map((t) => <TxRow key={t.id} t={t} />)}{!txs.length && <p className="empty">{find ? 'Nothing matches.' : 'Nothing recorded this month.'}</p>}</div>
    </div> : <>
      <div className={'zero' + (v.overflow < 0 ? ' off' : '')}><div className="row sp wrap"><div><p>{v.history ? 'Income minus spending' : v.overflow < 0 ? 'Short by' : 'Overflow'}</p><p className="num amount">{money(v.history ? v.overflow : Math.abs(v.overflow))}</p></div>
        <dl className="sums num sm"><dt>Income</dt><dd>{money(v.expected)}</dd>{!v.history && <><dt>Planned</dt><dd>{money(v.planned)}</dd></>}<dt>Spent</dt><dd>{money(v.spent)}</dd></dl></div>
        {!v.history && <>{v.expected !== v.received && <p className="sm">Uses your monthly income. {money(v.received)} {v.over ? 'arrived' : 'has arrived so far'}.</p>}
          {v.payGap !== 0 && <p className="sm">Over finished months, paychecks are {money(Math.abs(v.payGap))} {v.payGap > 0 ? 'more' : 'less'} than your monthly income.</p>}
          {v.overspent > 0 && <p className="sm">Overspending has taken {money(v.overspent)}.</p>}
          {v.owed > 0 && <p className="sm">Carry-over categories are {money(v.owed)} over. That isn’t taken out of this amount until you cover it.</p>}
          <button className="btn" style={{ marginTop: 12, background: 'var(--card)' }} onClick={() => a.open({ kind: 'overflow', month })}>Use Overflow</button></>}</div>
      {before && before.overflow !== 0 && <button className="late row sp" style={{ width: '100%' }} onClick={() => setMonth(last)}><b>{monthName(last)} {before.overflow > 0 ? `has ${money(before.overflow)} of Overflow to use` : `ended ${money(-before.overflow)} short`}</b><Icon name="right" /></button>}
      {v.unsorted.length > 0 && <button className="late row sp" style={{ width: '100%' }} onClick={() => setShow('sort')}><b>{v.unsorted.length} {v.unsorted.length === 1 ? 'transaction needs' : 'transactions need'} a category</b><Icon name="right" /></button>}
      {!v.history && !v.set && rows.budget_items.length > 0 && <div className="card" style={{ margin: '12px 0' }}><p>{firstPlan ? `Plan ${monthName(month)} by tapping each category.` : `You’re still planning ${monthName(month)}.`} Once the plan is set, amounts stay put and Overflow covers the surprises.</p>
        <div className="row wrap" style={{ marginTop: 10 }}>{copy.length > 0 && <button className="btn" onClick={() => a.run(copy, `Copied ${copy.length} amounts from ${monthName(last)}`)}>Copy {monthName(last)}’s plan</button>}
          {!firstPlan && <button className="btn p" onClick={() => a.run([put('budget_months', { id: idFrom(home.id + month), household_id: home.id, month })], `${monthName(month)}’s plan is set`)}>Set {monthName(month)}’s plan</button>}</div></div>}
      <Columns box={box}>{byPlace(rows.budget_groups).map((g) => {
        const inc = byItem(v.income.filter((l) => l.item.group_id === g.id && seen(l.item.hidden, l.planned, l.received))), lines = byItem(v.lines.filter((l) => l.item.group_id === g.id && seen(l.item.hidden, l.planned, l.spent, l.moved, l.left)))
        // A group whose categories are all hidden goes away too. A brand new, empty group stays.
        if (!inc.length && !lines.length && (v.history || rows.budget_items.some((i) => i.group_id === g.id))) return null
        return <section className={'card' + (spot && kind(item(spot.id)?.group_id) !== g.income ? ' closed' : '')} key={g.id} data-group={g.id}><div className="row sp"><button className="gname" onClick={() => a.open({ kind: 'budgetGroup', id: g.id })}><h3>{g.name}</h3></button><button className="ib" title="Edit or delete group" aria-label={`Edit or delete ${g.name}`} onClick={() => a.open({ kind: 'budgetGroup', id: g.id })}><Icon name="edit" /></button><button className="ib" title="Add a category" aria-label={`Add a category to ${g.name}`} onClick={() => a.open({ kind: 'budgetItem', id: null, group: g.id })}><Icon name="plus" /></button></div>
          {inc.map((l) => <Fragment key={l.item.id}>{gap(g.id, l.item.id)}<button className={lifted(l.item.id)} data-item={l.item.id} onPointerDown={pick(l.item.id)} onClick={() => a.open({ kind: 'budget', id: l.item.id, month })}><span className="row sp"><span>{l.item.name}</span><b className="num">{v.history ? money(l.received) : `${money(l.received)} of ${money(l.planned)}`}</b></span>{!v.history && <Bar part={l.received} of={l.planned} />}</button></Fragment>)}
          {lines.map((l) => { const has = l.carried + l.planned + l.moved; return <Fragment key={l.item.id}>{gap(g.id, l.item.id)}<button className={lifted(l.item.id)} data-item={l.item.id} onPointerDown={pick(l.item.id)} onClick={() => a.open({ kind: 'budget', id: l.item.id, month })}>
            <span className="row sp"><span>{l.item.name}</span><b className={'num' + (!v.history && l.left < 0 ? ' red' : '')}>{v.history ? money(l.spent) : leftText(l)}</b></span>
            {!v.history && <><Bar part={l.spent} of={has} over={l.left < 0} /><span className="soft sm num">{money(l.spent)} spent of {money(has)}{l.item.carries && ', carries over'}</span></>}</button></Fragment> })}
          {gap(g.id, null)}
          {!inc.length && !lines.length && spot?.group !== g.id && <p className="soft sm">No categories yet.</p>}</section>
      })}</Columns>
      {!rows.budget_groups.length && <div className="card empty"><p>Bring in your EveryDollar records, or add your first group.</p></div>}
      <div className="row wrap" style={{ marginTop: 16 }}><button className="btn" onClick={() => a.open({ kind: 'budgetGroup', id: null })}><Icon name="plus" /> New group</button>{rows.budget_groups.length > 0 && <button className="btn" onClick={() => a.open({ kind: 'budgetItem', id: null })}><Icon name="plus" /> New category</button>}<button className="btn" onClick={() => a.open({ kind: 'import', month })}>Import files</button>
        {v.set && <button className="btn" onClick={() => a.run(rows.budget_months.filter((m) => m.month === month).map((m) => del('budget_months', m.id)), `You can change ${monthName(month)}’s plan again`)}>Change the plan</button>}</div>
    </>}
  </>
}
const byItem = <T extends { item: { position: number; id: string } }>(list: T[]) => [...list].sort((x, y) => x.item.position - y.item.position || x.item.id.localeCompare(y.item.id))
