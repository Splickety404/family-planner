import type { ReactNode } from 'react'
import { money, monthOf, monthView, type MonthView } from '../lib/budget.ts'
import { addDays, daysBetween, eventsOn, fmt, fmtTime, shortDate, weekStart } from '../lib/dates.ts'
import { nextOn, parts } from '../lib/home.ts'
import { holidaysOn } from '../lib/holidays.ts'
import type { Rows, Task } from '../lib/types.ts'
import { byPlace, byTime, dueText, type AppState } from './app.ts'
import { EventRow, TaskRow, timeText } from './bits.tsx'
import { TxRow } from './budget.tsx'
import { Icon } from './Icon.tsx'
import { toSortCount } from './receipts.tsx'

/** `body` is null when what the card was about is gone. */
export type Shown = { name: string; go: () => void; body: (size: 1 | 2) => ReactNode }
export type Section = 'Calendar' | 'Tasks' | 'Budget' | 'Shortcuts'

/** Cards that need no choice. */
export const SIMPLE: [key: string, name: string, about: string, section: Section][] = [
  ['next', 'Next up', 'Your next event', 'Calendar'],
  ['today', 'Today', 'How many events and tasks are left', 'Calendar'],
  ['agenda', 'Today’s list', 'Every event and task today', 'Calendar'],
  ['tomorrow', 'Tomorrow', 'What’s on tomorrow', 'Calendar'],
  ['week', 'Rest of the week', 'Events and tasks through Saturday', 'Calendar'],
  ['holiday', 'Next holiday', 'Counts down to it', 'Calendar'],
  ['soon', 'Tasks coming up', 'The next few with a date', 'Tasks'],
  ['mine', 'My tasks', 'How many are yours', 'Tasks'],
  ['todo', 'My to-do list', 'Your tasks, ready to check off', 'Tasks'],
  ['late', 'Overdue', 'Tasks past their date', 'Tasks'],
  ['done', 'Done this week', 'Tasks finished since Sunday', 'Tasks'],
  ['overflow', 'Overflow', 'What’s left to use this month', 'Budget'],
  ['spent', 'Spent this month', 'Compared with the plan', 'Budget'],
  ['income', 'Income', 'What has arrived this month', 'Budget'],
  ['over', 'Over plan', 'Categories that went over', 'Budget'],
  ['low', 'Running low', 'Categories with the least left', 'Budget'],
  ['funds', 'Funds', 'What each fund holds', 'Budget'],
  ['recent', 'Recent purchases', 'The last few', 'Budget'],
  ['sort', 'To sort', 'What needs a category', 'Budget'],
  ['addEvent', 'Add an event', 'One tap to a new event', 'Shortcuts'],
  ['addTask', 'Add a task', 'One tap to a new task', 'Shortcuts'],
  ['addTx', 'Add a purchase', 'One tap to a new purchase', 'Shortcuts'],
  ['letters', 'Love letters', 'Write one, or read them again', 'Shortcuts'],
  ['requests', 'App requests', 'Ask Claude to change the planner', 'Shortcuts'],
]
const MONEY = new Set([...SIMPLE.filter((s) => s[3] === 'Budget').map((s) => s[0]), 'addTx', 'requests', 'letters', 'cat', 'group'])
/** Only the household's owners see money. */
export const allowed = (a: AppState, key: string) => a.me.role === 'owner' || !MONEY.has(parts(key)[0])

const views = new WeakMap<Rows, Map<string, MonthView>>()
/** This month's budget, worked out once however many cards use it. */
function budget(a: AppState): MonthView | null {
  if (!a.home.budget_start) return null
  const month = [monthOf(a.today), a.home.budget_start].sort()[1], key = month + a.today + a.home.budget_start
  let m = views.get(a.rows)
  if (!m) views.set(a.rows, m = new Map())
  let v = m.get(key)
  if (!v) m.set(key, v = monthView(a.rows, a.home.budget_start, month, a.today))
  return v
}

const Meter = ({ part, of, over }: { part: number; of: number; over: boolean }) => <div className={'bar' + (over ? ' over' : '')}><i style={{ width: `${over ? 100 : of > 0 ? Math.max(0, Math.min(100, part / of * 100)) : 0}%` }} /></div>
const Big = ({ children, red }: { children: ReactNode; red?: boolean }) => <p className={'big num' + (red ? ' red' : '')}>{children}</p>
const Soft = ({ children }: { children: ReactNode }) => <p className="soft">{children}</p>
const Pair = ({ name, amount, red }: { name: string; amount: string; red?: boolean }) => <p className="pair"><span>{name}</span><b className={'num' + (red ? ' red' : '')}>{amount}</b></p>
const Rowish = ({ title, when }: { title: string; when: string }) => <p style={{ fontSize: 15, lineHeight: 1.25 }}>{title} <span className="soft">{when}</span></p>
const count = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`
const more = (n: number, shown: number) => n > shown && <Soft>and {n - shown} more</Soft>
const byDue = (x: Task, y: Task) => (x.due ?? '9').localeCompare(y.due ?? '9') || byTime(x, y) || x.title.localeCompare(y.title)

function dayList(a: AppState, day: string, who?: string) {
  const mine = (ids: string[]) => !who || ids.includes(who)
  return { events: eventsOn(a.rows.events, day).filter((o) => mine(o.event.member_ids)), tasks: a.rows.tasks.filter((t) => t.due === day && !t.done_at && mine(t.member_ids)).sort(byTime) }
}
function Day({ a, day, who, size, none }: { a: AppState; day: string; who?: string; size: 1 | 2; none: string }) {
  const { events, tasks } = dayList(a, day, who), all = [...events.map((o) => [o.event.title, timeText(o, day).split(' to ')[0]]), ...tasks.map((t) => [t.title, t.due_time ? fmtTime(t.due_time) : 'Task'])], most = size === 1 ? 2 : 4
  return all.length ? <>{all.slice(0, most).map(([title, when], i) => <Rowish key={i} title={title} when={when} />)}{more(all.length, most)}</> : <Soft>{none}</Soft>
}

/** What a card shows, or null when what it was about has been removed. */
export function shown(a: AppState, key: string): Shown | null {
  const [kind, id] = parts(key), { rows, today } = a, tab = (t: string) => () => { location.hash = t }, open = rows.tasks.filter((t) => !t.done_at)
  if (!allowed(a, key)) return null
  const name = SIMPLE.find((s) => s[0] === key)?.[1] ?? ''
  if (MONEY.has(kind) && kind !== 'addTx' && kind !== 'requests' && kind !== 'letters' && !budget(a)) return { name: name || 'Budget', go: tab('budget'), body: () => <Soft>Set up the budget first.</Soft> }
  const v = MONEY.has(kind) ? budget(a) : null
  switch (kind) {
    case 'next': return { name, go: tab('calendar'), body: () => {
      const now = new Date().toTimeString().slice(0, 5)
      for (let i = 0; i < 60; i++) {
        const day = addDays(today, i), o = eventsOn(rows.events, day).find((o) => i > 0 ? o.date === day : !!o.event.start_time && o.date === day && o.event.start_time >= now)
        if (o) return <><p className="big" style={{ fontSize: 19, lineHeight: 1.15 }}>{o.event.title}</p><Soft>{shortDate(day, today)}, {timeText(o, day).split(' to ')[0]}</Soft></>
      }
      return <Soft>Nothing coming up.</Soft>
    } }
    case 'today': return { name, go: tab('calendar'), body: () => { const d = dayList(a, today); return <><Big>{d.events.length + d.tasks.length}</Big><Soft>{count(d.events.length, 'event')}, {count(d.tasks.length, 'task')} left</Soft></> } }
    case 'agenda': return { name, go: tab('calendar'), body: () => { const d = dayList(a, today); return d.events.length + d.tasks.length ? <div className="items">{d.events.map((o) => <EventRow key={o.event.id} o={o} day={today} />)}{d.tasks.map((t) => <TaskRow key={t.id} t={t} />)}</div> : <Soft>Nothing left today.</Soft> } }
    case 'tomorrow': return { name, go: tab('calendar'), body: (size) => <Day a={a} day={addDays(today, 1)} size={size} none="Nothing planned." /> }
    case 'week': return { name, go: tab('calendar'), body: () => {
      const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart(today), i)).filter((d) => d >= today).map((d) => dayList(a, d)), sum = (f: (d: ReturnType<typeof dayList>) => number) => days.reduce((s, d) => s + f(d), 0)
      return <><Big>{sum((d) => d.events.length + d.tasks.length)}</Big><Soft>{count(sum((d) => d.events.length), 'event')}, {count(sum((d) => d.tasks.length), 'task')}</Soft></>
    } }
    case 'holiday': return { name, go: tab('calendar'), body: () => {
      for (let i = 0; i < 367; i++) { const d = addDays(today, i), [h] = holidaysOn(d, a.home.holidays); if (h) return <><Big>{i ? count(i, 'day') : 'Today'}</Big><Soft>{h}, {fmt(d, { month: 'short', day: 'numeric' })}</Soft></> }
      return <Soft>No holidays are chosen.</Soft>
    } }
    case 'person': { const p = a.people.find((x) => x.id === id); return p ? { name: `${p.display_name} today`, go: tab('calendar'), body: (size) => <Day a={a} day={today} who={id} size={size} none="Nothing today." /> } : null }
    case 'count': {
      const e = rows.events.find((x) => x.id === id)
      if (!e) return null
      const d = nextOn(e, today)
      return { name: 'Countdown', go: () => a.open({ kind: 'event', id, date: d ?? e.starts_on }), body: () => <><Big>{!d ? 'Passed' : d === today ? 'Today' : count(daysBetween(today, d), 'day')}</Big><Soft>{e.title}{d && `, ${fmt(d, { month: 'short', day: 'numeric' })}`}</Soft></> }
    }
    case 'soon': return { name, go: tab('tasks'), body: (size) => { const t = open.filter((t) => t.due && t.due > today).sort(byDue).slice(0, size === 1 ? 2 : 3); return t.length ? t.map((t) => <Rowish key={t.id} title={t.title} when={dueText(t, today)} />) : <Soft>Nothing due soon.</Soft> } }
    case 'mine': return { name, go: tab('tasks'), body: () => { const t = open.filter((t) => t.member_ids.includes(a.me.id)), late = t.filter((t) => t.due && t.due < today).length; return <><Big>{t.length}</Big><Soft>{late ? `${late} overdue` : 'None overdue'}</Soft></> } }
    case 'todo': case 'list': {
      const list = rows.task_lists.find((l) => l.id === id)
      if (kind === 'list' && !list) return null
      const t = open.filter((t) => list ? t.list_id === id : t.member_ids.includes(a.me.id)).sort(byDue)
      return { name: list?.name ?? name, go: tab('tasks'), body: (size) => t.length ? size === 1 ? <>{t.slice(0, 3).map((t) => <Rowish key={t.id} title={t.title} when="" />)}{more(t.length, 3)}</> : <><div className="items">{t.slice(0, 5).map((t) => <TaskRow key={t.id} t={t} showDue />)}</div>{more(t.length, 5)}</> : <Soft>All done.</Soft> }
    }
    case 'late': return { name, go: tab('tasks'), body: () => { const t = open.filter((t) => t.due && t.due < today).sort(byDue); return <><Big red={t.length > 0}>{t.length}</Big><Soft>{t[0]?.title ?? 'Nothing overdue'}</Soft></> } }
    case 'done': return { name, go: tab('tasks'), body: () => { const from = weekStart(today), t = rows.tasks.filter((t) => t.done_at && new Date(t.done_at).toLocaleDateString('en-CA') >= from); return <><Big>{t.length}</Big><Soft>{count(t.filter((t) => t.done_by === a.me.id).length, 'task')} by you</Soft></> } }
    case 'overflow': return { name, go: tab('budget'), body: () => { const n = v!.lines.filter((l) => l.left < 0).length; return <><Big red={v!.overflow < 0}>{money(v!.overflow)}</Big><Soft>{n ? `${count(n, 'category', 'categories')} over` : 'Nothing over plan'}</Soft></> } }
    case 'spent': return { name, go: tab('budget'), body: () => <><Big>{money(v!.spent)}</Big><Meter part={v!.spent} of={v!.planned} over={v!.spent > v!.planned} /><Soft>{money(v!.planned)} planned</Soft></> }
    case 'income': return { name, go: tab('budget'), body: () => <><Big>{money(v!.received)}</Big><Meter part={v!.received} of={v!.expected} over={false} /><Soft>{money(v!.expected)} expected</Soft></> }
    case 'over': return { name, go: tab('budget'), body: (size) => { const l = v!.lines.filter((l) => l.left < 0).sort((x, y) => x.left - y.left), most = size === 1 ? 2 : 4; return l.length ? <>{l.slice(0, most).map((l) => <Pair key={l.item.id} name={l.item.name} amount={money(l.left)} red />)}{more(l.length, most)}</> : <Soft>Nothing is over.</Soft> } }
    case 'low': return { name, go: tab('budget'), body: (size) => { const l = v!.lines.filter((l) => !l.item.hidden && l.planned > 0 && l.spent > 0 && l.left > 0).sort((x, y) => x.left / (x.left + x.spent) - y.left / (y.left + y.spent)).slice(0, size === 1 ? 2 : 4); return l.length ? l.map((l) => <Pair key={l.item.id} name={l.item.name} amount={money(l.left)} />) : <Soft>Nothing is running low.</Soft> } }
    case 'funds': return { name, go: tab('budget'), body: (size) => { const l = v!.lines.filter((l) => l.item.carries && !l.item.hidden && l.left !== 0).sort((x, y) => y.left - x.left), most = size === 1 ? 2 : 5; return l.length ? <>{l.slice(0, most).map((l) => <Pair key={l.item.id} name={l.item.name} amount={money(l.left)} red={l.left < 0} />)}{more(l.length, most)}</> : <Soft>No fund holds money.</Soft> } }
    case 'recent': return { name, go: tab('budget'), body: (size) => {
      const t = rows.transactions.filter((t) => !t.transfer && t.amount < 0).sort((x, y) => y.date.localeCompare(x.date) || x.id.localeCompare(y.id)).slice(0, 3)
      return t.length ? size === 1 ? t.map((t) => <Pair key={t.id} name={t.merchant} amount={money(-t.amount)} />) : <div>{t.map((t) => <TxRow key={t.id} t={t} />)}</div> : <Soft>Nothing recorded yet.</Soft>
    } }
    case 'sort': { const n = toSortCount(rows); return { name, go: tab('budget'), body: () => <><Big>{n}</Big><Soft>{n ? 'waiting in To sort' : 'All sorted'}</Soft></> } }
    case 'cat': {
      const line = v!.lines.find((l) => l.item.id === id), inc = v!.income.find((l) => l.item.id === id)
      if (!line && !inc) return null
      const item = (line ?? inc)!.item, go = () => a.open({ kind: 'budget', id, month: v!.month })
      if (inc) return { name: item.name, go, body: () => <><Big>{money(inc.received)}</Big><Meter part={inc.received} of={inc.planned} over={false} /><Soft>{money(inc.planned)} expected</Soft></> }
      const has = line!.carried + line!.planned + line!.moved
      return { name: item.name, go, body: (size) => <><Big red={line!.left < 0}>{money(line!.left)}</Big><Meter part={line!.spent} of={has} over={line!.left < 0} /><Soft>{money(line!.spent)} spent of {money(has)}</Soft>
        {size === 2 && <button className="chip" style={{ alignSelf: 'start' }} onClick={() => a.open({ kind: 'tx', tx: null, month: v!.month, item: id })}><Icon name="plus" /> Add a purchase</button>}</> }
    }
    case 'group': {
      const g = rows.budget_groups.find((x) => x.id === id), l = v!.lines.filter((l) => l.item.group_id === id)
      if (!g) return null
      const left = l.reduce((s, x) => s + x.left, 0), spent = l.reduce((s, x) => s + x.spent, 0)
      return { name: g.name, go: tab('budget'), body: (size) => <><Big red={left < 0}>{money(left)}</Big><Meter part={spent} of={left + spent} over={left < 0} /><Soft>{money(spent)} spent of {money(left + spent)}</Soft>
        {size === 2 && byPlace(l.map((x) => ({ ...x, id: x.item.id, position: x.item.position }))).filter((x) => !x.item.hidden).slice(0, 6).map((x) => <Pair key={x.id} name={x.item.name} amount={money(x.left)} red={x.left < 0} />)}</> }
    }
    case 'letters': { const n = rows.love_letters.filter((l) => l.to_id === a.me.id && !l.opened_at).length, go = () => a.open({ kind: 'letters' }); return { name, go, body: () => <><Soft>{n ? `${count(n, 'sealed letter')} for you` : 'No new letters'}</Soft><button className="btn" onClick={go}><Icon name="heart" /> Write</button></> } }
    case 'requests': { const open = rows.app_requests.filter((r) => r.status !== 'live' && r.status !== 'declined'), ask = open.filter((r) => r.status === 'question').length, go = () => a.open({ kind: 'requests' }); return { name, go, body: () => <><Soft>{ask ? `${count(ask, 'question')} for you` : open.length ? `${open.length} in progress` : 'None waiting'}</Soft><button className="btn" onClick={go}><Icon name="plus" /> Ask</button></> } }
    case 'addEvent': return shortcut(name, 'calendar', () => a.open({ kind: 'eventForm', event: null, date: today }))
    case 'addTask': return shortcut(name, 'tasks', () => a.open({ kind: 'taskForm', task: null, start: { due: today } }))
    case 'addTx': return shortcut(name, 'budget', () => a.open({ kind: 'tx', tx: null, month: monthOf(today) }))
  }
  return null
}
const shortcut = (name: string, icon: string, go: () => void): Shown => ({ name, go, body: () => <button className="btn" onClick={go}><Icon name={icon} /> Add</button> })
