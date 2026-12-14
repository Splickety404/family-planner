import { addDays, addMonths, daysBetween, eventsOn, fmt, fmtTime, shortDate, weekStart, type Occurrence } from '../lib/dates.ts'
import { holidaysOn } from '../lib/holidays.ts'
import { eventColor, peopleColor, tint, useApp } from '../ui/app.ts'
import { EventRow, Holiday, TaskRow, Top } from '../ui/bits.tsx'
import { Icon } from '../ui/Icon.tsx'

export type CalView = 'month' | 'week' | 'day' | 'agenda'

function DayList({ d }: { d: string }) {
  const a = useApp(), h = holidaysOn(d, a.home.holidays), e = eventsOn(a.rows.events, d), t = a.rows.tasks.filter((t) => t.due === d)
  return <>{h.map((n) => <Holiday key={n} name={n} />)}{e.map((o) => <EventRow key={o.event.id} o={o} day={d} />)}{t.map((t) => <TaskRow key={t.id} t={t} />)}{!h.length && !e.length && !t.length && <p className="soft">Nothing planned.</p>}</>
}

const HOUR = 60
function TimeGrid({ days, pick }: { days: string[]; pick: (d: string) => void }) {
  const a = useApp(), timed = (o: Occurrence) => !!o.event.start_time && o.event.starts_on === o.event.ends_on
  const all = days.map((d) => eventsOn(a.rows.events, d)), num = (t: string) => +t.slice(0, 2) + +t.slice(3, 5) / 60
  const end = (o: Occurrence) => Math.max(num(o.event.start_time!) + 0.75, o.event.end_time ? num(o.event.end_time) : 0)
  // Opens at 7 am to 9 pm, and stretches when something is earlier or later.
  const spans = all.flat().filter(timed), from = Math.floor(Math.min(7, ...spans.map((o) => num(o.event.start_time!)))), to = Math.ceil(Math.max(21, ...spans.map(end)))
  const cols = { gridTemplateColumns: `52px repeat(${days.length},minmax(0,1fr))` }, wk = days.length > 1
  return (
    <div className="card scroll" style={{ padding: 0 }}>
      <div className={'grid' + (wk ? ' wk' : '')} style={{ ...cols, border: 0 }}>
        {wk && <><div />{days.map((d) => <button key={d} onClick={() => pick(d)} style={{ textAlign: 'center', padding: '8px 0', minHeight: 44, ...(d === a.today && { color: 'var(--sage)', fontWeight: 700 }) }}>{fmt(d, { weekday: 'short' })} {+d.slice(8)}</button>)}</>}
        <div className="sm soft" style={{ padding: '8px 4px' }}>All day</div>
        {days.map((d, i) => <div className="ad" key={d}>{holidaysOn(d, a.home.holidays).map((n) => <span key={n} className="hol" style={{ minHeight: 24, fontSize: 13 }}>{n}</span>)}
          {all[i].filter((o) => !timed(o)).map((o) => <button key={o.event.id} className="k" style={tint(eventColor(a, o.event))} onClick={() => a.open({ kind: 'event', id: o.event.id, date: o.date })}>{o.event.title}</button>)}
          {a.rows.tasks.filter((t) => t.due === d).map((t) => <button key={t.id} className="task" style={tint(peopleColor(a, t.member_ids))} onClick={() => a.open({ kind: 'task', id: t.id })}>{t.done_at ? 'Done: ' : 'To do: '}{t.title}</button>)}</div>)}
      </div>
      <div className={'grid' + (wk ? ' wk' : '')} style={cols}>
        <div className="hrs">{Array.from({ length: to - from - 1 }, (_, i) => <span key={i} style={{ top: (i + 1) * HOUR }}>{fmtTime(String(from + i + 1).padStart(2, '0') + ':00')}</span>)}</div>
        {days.map((d, i) => {
          const list = all[i].filter(timed), lanes: number[] = [], lane = new Map<Occurrence, number>()
          // Events that overlap, directly or through each other, share the width.
          const groups: Occurrence[][] = []; let until = -1
          for (const o of list) { const s = num(o.event.start_time!); if (s >= until) { groups.push([]); lanes.length = 0 } groups.at(-1)!.push(o); let l = lanes.findIndex((x) => x <= s); if (l < 0) l = lanes.length; lanes[l] = end(o); lane.set(o, l); until = Math.max(until, end(o)) }
          return <div className="col" key={d} style={{ height: (to - from) * HOUR }}>{groups.flatMap((g) => { const n = Math.max(...g.map((o) => lane.get(o)! + 1)); return g.map((o) => {
            const top = (num(o.event.start_time!) - from) * HOUR
            return <button key={o.event.id} className="ev k" onClick={() => a.open({ kind: 'event', id: o.event.id, date: o.date })} style={{ ...tint(eventColor(a, o.event)), top, height: (end(o) - from) * HOUR - top, left: `${lane.get(o)! / n * 100}%`, width: `${100 / n}%` }}><b>{o.event.title}</b><span>{fmtTime(o.event.start_time!)}</span></button>
          }) })}</div>
        })}
      </div>
    </div>
  )
}

export function Calendar({ view, setView, day, setDay }: { view: CalView; setView: (v: CalView) => void; day: string; setDay: (d: string) => void }) {
  const a = useApp(), first = day.slice(0, 8) + '01', start = weekStart(first), weeks = Math.ceil(daysBetween(start, addMonths(first, 1)) / 7), ws = weekStart(day)
  const title = view === 'month' ? fmt(day, { month: 'long', year: 'numeric' }) : view === 'week' ? `${fmt(ws, { month: 'short', day: 'numeric' })} to ${fmt(addDays(ws, 6), { month: 'short', day: 'numeric' })}` : view === 'day' ? fmt(day, { weekday: 'long', month: 'short', day: 'numeric' }) : 'From ' + fmt(day, { month: 'short', day: 'numeric' })
  const move = (n: number) => setDay(view === 'month' ? addMonths(day, n) : addDays(day, view === 'day' ? n : 7 * n))
  const busy = (d: string) => holidaysOn(d, a.home.holidays).length + eventsOn(a.rows.events, d).length + a.rows.tasks.filter((t) => t.due === d).length > 0
  const agenda = view === 'agenda' ? Array.from({ length: 30 }, (_, i) => addDays(day, i)).filter(busy) : []
  return <>
    <Top title="Calendar" />
    <div className="seg" style={{ maxWidth: 460 }}>{(['month', 'week', 'day', 'agenda'] as const).map((v) => <button key={v} aria-pressed={v === view} onClick={() => setView(v)}>{v[0].toUpperCase() + v.slice(1)}</button>)}</div>
    <div className="row sp" style={{ margin: '10px 0' }}><button className="ib" aria-label="Previous" onClick={() => move(-1)}><Icon name="left" /></button><div className="row"><h2>{title}</h2>{day !== a.today && <button className="btn" onClick={() => setDay(a.today)}>Today</button>}</div><button className="ib" aria-label="Next" onClick={() => move(1)}><Icon name="right" /></button></div>
    {view === 'month' && <div className="calm"><div className="month">{'SMTWTFS'.split('').map((x, i) => <div key={i}>{x}</div>)}{Array.from({ length: weeks * 7 }, (_, i) => {
      const d = addDays(start, i), h = holidaysOn(d, a.home.holidays), e = eventsOn(a.rows.events, d), t = a.rows.tasks.filter((t) => t.due === d && !t.done_at)
      const bits = [...h.map((n) => ({ id: n, text: n, c: 'stone', task: false })), ...e.map((o) => ({ id: o.event.id, text: o.event.title, c: eventColor(a, o.event), task: false })), ...t.map((t) => ({ id: t.id, text: t.title, c: peopleColor(a, t.member_ids), task: true }))]
      return <button key={d} className={(d.slice(0, 7) !== day.slice(0, 7) ? 'out ' : '') + (d === a.today ? 'now ' : '') + (d === day ? 'sel' : '')} aria-label={`${fmt(d, { month: 'long', day: 'numeric' })}, ${bits.length} ${bits.length === 1 ? 'item' : 'items'}`} onClick={() => setDay(d)}><em>{+d.slice(8)}</em>{bits.slice(0, 3).map((b) => <span key={b.id} className={'p' + (b.task ? ' task' : '')} style={tint(b.c)}>{b.text}</span>)}{bits.length > 3 && <span className="soft" style={{ fontSize: 13, lineHeight: 1, textAlign: 'center' }}>+{bits.length - 3}</span>}</button>
    })}</div><div className="sec"><h2>{fmt(day, { weekday: 'long', month: 'long', day: 'numeric' })}</h2><div className="items"><DayList d={day} /></div></div></div>}
    {view === 'week' && <TimeGrid days={Array.from({ length: 7 }, (_, i) => addDays(ws, i))} pick={(d) => { setDay(d); setView('day') }} />}
    {view === 'day' && <TimeGrid days={[day]} pick={() => {}} />}
    {view === 'agenda' && (agenda.length ? agenda.map((d) => <div key={d} style={{ padding: '12px 0' }}><h3 style={{ marginBottom: 8 }}>{shortDate(d, a.today)}</h3><div className="items tl"><DayList d={d} /></div></div>) : <div className="card empty">Nothing planned in the next 30 days.</div>)}
    <div className="row wrap sm soft" style={{ marginTop: 14, gap: '6px 16px' }}>{[...a.people.map((p) => [p.display_name, p.color]), ...(a.people.length > 1 ? [['More than one', a.home.both_color]] : [])].map(([n, c]) => <span key={n} className="row" style={{ gap: 6 }}><span className="ava k" style={{ ...tint(c), width: 16, height: 16 }} />{n}</span>)}<span>Outlined items are tasks</span></div>
    <button className="btn" style={{ marginTop: 12 }} onClick={() => a.open({ kind: 'look' })}><Icon name="palette" /> Colors and symbols</button>
  </>
}
