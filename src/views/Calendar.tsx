import { Fragment, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { addDays, addMonths, daysBetween, eventsOn, fmt, fmtTime, shortDate, weekStart, type Occurrence } from '../lib/dates.ts'
import { holidaysOn } from '../lib/holidays.ts'
import { changeEvent, dragged } from '../lib/changes.ts'
import { beat } from '../lib/arrivals.ts'
import { cut, weekBars, type Bar } from '../lib/month.ts'
import { byTime, eventColor, peopleColor, tint, useApp } from '../ui/app.ts'
import type { Show } from '../ui/arrivals.tsx'
import { carries, useCarry } from '../ui/carry.ts'
import { EventRow, Holiday, TaskRow, Top } from '../ui/bits.tsx'
import { Icon } from '../ui/Icon.tsx'

export type CalView = 'month' | 'week' | 'day' | 'agenda'

function DayList({ d }: { d: string }) {
  const a = useApp(), h = holidaysOn(d, a.home.holidays), e = eventsOn(a.rows.events, d), t = a.rows.tasks.filter((t) => t.due === d).sort(byTime)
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
        {wk && <><div />{days.map((d) => <button key={d} data-day={d} onClick={() => pick(d)} style={{ textAlign: 'center', padding: '8px 0', minHeight: 44, ...(d === a.today && { color: 'var(--sage)', fontWeight: 700 }) }}>{fmt(d, { weekday: 'short' })} {+d.slice(8)}</button>)}</>}
        <div className="sm soft" style={{ padding: '8px 4px' }}>All day</div>
        {days.map((d, i) => <div className="ad" key={d} data-day={d}>{holidaysOn(d, a.home.holidays).map((n) => <span key={n} className="hol" style={{ minHeight: 24, fontSize: 13 }}>{n}</span>)}
          {all[i].filter((o) => !timed(o)).map((o) => <button key={o.event.id} className="k" {...carries(o.event, o.date)} style={tint(eventColor(a, o.event))} onClick={() => a.open({ kind: 'event', id: o.event.id, date: o.date })}>{o.event.title}</button>)}
          {a.rows.tasks.filter((t) => t.due === d).sort(byTime).map((t) => <button key={t.id} className="task" style={tint(peopleColor(a, t.member_ids))} onClick={() => a.open({ kind: 'task', id: t.id })}>{t.done_at ? 'Done: ' : t.due_time ? fmtTime(t.due_time) + ': ' : 'To do: '}{t.title}</button>)}</div>)}
      </div>
      <div className={'grid' + (wk ? ' wk' : '')} style={cols}>
        <div className="hrs">{Array.from({ length: to - from - 1 }, (_, i) => <span key={i} style={{ top: (i + 1) * HOUR }}>{fmtTime(String(from + i + 1).padStart(2, '0') + ':00')}</span>)}</div>
        {days.map((d, i) => {
          const list = all[i].filter(timed), lanes: number[] = [], lane = new Map<Occurrence, number>()
          // Events that overlap, directly or through each other, share the width.
          const groups: Occurrence[][] = []; let until = -1
          for (const o of list) { const s = num(o.event.start_time!); if (s >= until) { groups.push([]); lanes.length = 0 } groups.at(-1)!.push(o); let l = lanes.findIndex((x) => x <= s); if (l < 0) l = lanes.length; lanes[l] = end(o); lane.set(o, l); until = Math.max(until, end(o)) }
          return <div className="col" key={d} data-day={d} data-from={from} style={{ height: (to - from) * HOUR }}>{groups.flatMap((g) => { const n = Math.max(...g.map((o) => lane.get(o)! + 1)); return g.map((o) => {
            const top = (num(o.event.start_time!) - from) * HOUR
            return <button key={o.event.id} className="ev k" {...carries(o.event, o.date)} onClick={() => a.open({ kind: 'event', id: o.event.id, date: o.date })} style={{ ...tint(eventColor(a, o.event)), top, height: (end(o) - from) * HOUR - top, left: `${lane.get(o)! / n * 100}%`, width: `${100 / n}%` }}><b>{o.event.title}</b><span>{fmtTime(o.event.start_time!)}</span></button>
          }) })}</div>
        })}
      </div>
    </div>
  )
}

/** Rows of events each week shows before "+2". */
const LANES = 4
const pen = document.createElement('canvas').getContext('2d')!
function Month({ first, start, weeks, day, setDay, show }: { show?: Show; first: string; start: string; weeks: number; day: string; setDay: (d: string) => void }) {
  const a = useApp(), box = useRef<HTMLDivElement>(null), [look, setLook] = useState({ cell: 0, font: '' })
  // Measured, so each name shows as many letters as the screen has room for.
  useLayoutEffect(() => {
    const measure = () => { const el = box.current; if (el) setLook({ cell: el.clientWidth / 7, font: `500 ${getComputedStyle(el).getPropertyValue('--name')} ${getComputedStyle(el).fontFamily}` }) }
    const watch = new ResizeObserver(measure)
    measure(); watch.observe(box.current!); void document.fonts.ready.then(measure)
    return () => watch.disconnect()
  }, [])
  const width = (s: string) => { pen.font = look.font; return pen.measureText(s).width }
  const fresh = show && new Set(show.list.map((l) => l.event.id))
  return <div className={'month' + (show ? ' show' : '')} ref={box}>{'SMTWTFS'.split('').map((x, i) => <div key={i} className="wd">{x}</div>)}{Array.from({ length: weeks }, (_, w) => {
    const sunday = addDays(start, w * 7), days = Array.from({ length: 7 }, (_, i) => addDays(sunday, i))
    const lay = (top?: Set<string>) => weekBars(a.rows.events, sunday, days.flatMap((d) => holidaysOn(d, a.home.holidays).map((n) => ({ day: d, id: n, text: n }))),
      a.rows.tasks.filter((t) => t.due && !t.done_at && t.due >= sunday && t.due <= days[6]).sort(byTime).map((t) => ({ day: t.due!, id: t.id, text: t.title })), top)
    let bars = lay()
    // One that would be tucked behind "+2" gets a top row while it's being shown.
    if (fresh && bars.some((b) => b.lane >= LANES && b.event && fresh.has(b.event.id))) bars = lay(fresh)
    const landing = (b: Bar) => {
      const i = show && b.event ? show.list.findIndex((l) => l.event.id === b.event!.id) : -1
      if (i < 0) return null
      const l = show!.list[i], n = l.dates.indexOf(b.date!)
      return i >= show!.landed ? { name: ' wait' } : n < 0 ? null : { name: ' slam', style: { animationDelay: `${n * beat(l) + (b.before ? 110 : 0)}ms`, '--big': b.days > 1 ? 1.9 : 3.4 } as CSSProperties }
    }
    const on = (i: number) => bars.filter((b) => b.from <= i && i < b.from + b.days)
    return <div className="week" key={sunday}>
      {days.map((d, i) => { const n = on(i).length, more = on(i).filter((b) => b.lane >= LANES).length
        return <Fragment key={d}><button className={(d.slice(0, 7) !== first.slice(0, 7) ? 'out ' : '') + (d === a.today ? 'now ' : '') + (d === day ? 'sel' : '')} style={{ gridColumn: i + 1 }} data-day={d} aria-label={`${fmt(d, { month: 'long', day: 'numeric' })}, ${n} ${n === 1 ? 'item' : 'items'}`} onClick={() => setDay(d)}><em>{+d.slice(8)}</em></button>
          {more > 0 && <span className="more" aria-hidden="true" style={{ gridColumn: i + 1, gridRow: LANES + 2 }}>+{more}</span>}</Fragment> })}
      {bars.filter((b) => b.lane < LANES).map((b) => { const drop = landing(b); return <span key={b.key} data-bar={b.key} aria-hidden="true" {...(b.event && carries(b.event, b.date!))} title={b.text} className={'p' + (b.task ? ' task' : '') + (b.before ? ' before' : '') + (b.after ? ' after' : '') + (drop?.name ?? '')}
        style={{ ...tint(b.event ? eventColor(a, b.event) : b.task ? peopleColor(a, a.rows.tasks.find((t) => t.id === b.task)!.member_ids) : 'stone'), gridColumn: `${b.from + 1} / span ${b.days}`, gridRow: b.lane + 2, ...drop?.style }}
        onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setDay(days[b.from + Math.min(b.days - 1, Math.max(0, Math.floor((e.clientX - r.left) / r.width * b.days)))]) }}>{look.cell ? cut(b.text, look.cell * b.days - 9, width) : ''}</span> })}
    </div>
  })}</div>
}

export function Calendar({ view, setView, day, setDay, show }: { /** New events landing one by one. */ show?: Show; view: CalView; setView: (v: CalView) => void; day: string; setDay: (d: string) => void }) {
  const a = useApp(), first = day.slice(0, 8) + '01', start = weekStart(first), weeks = Math.ceil(daysBetween(start, addMonths(first, 1)) / 7), ws = weekStart(day)
  const title = view === 'month' ? fmt(day, { month: 'long', year: 'numeric' }) : view === 'week' ? `${fmt(ws, { month: 'short', day: 'numeric' })} to ${fmt(addDays(ws, 6), { month: 'short', day: 'numeric' })}` : view === 'day' ? fmt(day, { weekday: 'long', month: 'short', day: 'numeric' }) : 'From ' + fmt(day, { month: 'short', day: 'numeric' })
  const move = (n: number) => setDay(view === 'month' ? addMonths(day, n) : addDays(day, view === 'day' ? n : 7 * n))
  const busy = (d: string) => holidaysOn(d, a.home.holidays).length + eventsOn(a.rows.events, d).length + a.rows.tasks.filter((t) => t.due === d).length > 0
  const agenda = view === 'agenda' ? Array.from({ length: 30 }, (_, i) => addDays(day, i)).filter(busy) : []
  const { box, onPointerDown } = useCarry(HOUR, (id, date, shift, time) => {
    const e = a.rows.events.find((x) => x.id === id)
    if (!e) return
    const { edited, justOne } = dragged(e, date, shift, time), to = `${fmt(edited.starts_on, { weekday: 'long', month: 'long', day: 'numeric' })}${edited.start_time ? ` at ${fmtTime(edited.start_time)}` : ''}`
    if (!e.repeat_unit) a.run(changeEvent(a.rows, e, date, edited, 'all'), `Moved to ${to}`)
    else if (justOne) a.run(changeEvent(a.rows, e, date, edited, 'one'), `Moved only this one to ${to}`)
    else a.open({ kind: 'scope', event: e, date, edited })
  })
  return <>
    <Top title="Calendar" />
    <div className="seg" style={{ maxWidth: 460 }}>{(['month', 'week', 'day', 'agenda'] as const).map((v) => <button key={v} aria-pressed={v === view} onClick={() => setView(v)}>{v[0].toUpperCase() + v.slice(1)}</button>)}</div>
    <div className="row sp" style={{ margin: '10px 0' }}><button className="ib" aria-label="Previous" onClick={() => move(-1)}><Icon name="left" /></button><div className="row"><h2>{title}</h2>{day !== a.today && <button className="btn" onClick={() => setDay(a.today)}>Today</button>}</div><button className="ib" aria-label="Next" onClick={() => move(1)}><Icon name="right" /></button></div>
    <div ref={box} onPointerDown={onPointerDown}>
    {view === 'month' && <div className="calm"><Month first={first} start={start} weeks={weeks} day={day} setDay={setDay} show={show} />
      <div className="sec"><h2>{fmt(day, { weekday: 'long', month: 'long', day: 'numeric' })}</h2><div className="items" data-day={day}><DayList d={day} /></div></div></div>}
    {view === 'week' && <TimeGrid days={Array.from({ length: 7 }, (_, i) => addDays(ws, i))} pick={(d) => { setDay(d); setView('day') }} />}
    {view === 'day' && <TimeGrid days={[day]} pick={() => {}} />}
    {view === 'agenda' && (agenda.length ? agenda.map((d) => <div key={d} data-day={d} style={{ padding: '12px 0' }}><h3 style={{ marginBottom: 8 }}>{shortDate(d, a.today)}</h3><div className="items tl"><DayList d={d} /></div></div>) : <div className="card empty">Nothing planned in the next 30 days.</div>)}
    </div>
    <div className="row wrap sm soft" style={{ marginTop: 14, gap: '6px 16px' }}>{[...a.people.map((p) => [p.display_name, p.color]), ...(a.people.length > 1 ? [['More than one', a.home.both_color]] : [])].map(([n, c]) => <span key={n} className="row" style={{ gap: 6 }}><span className="ava k" style={{ ...tint(c), width: 16, height: 16 }} />{n}</span>)}<span>Outlined items are tasks</span></div>
    <button className="btn" style={{ marginTop: 12 }} onClick={() => a.open({ kind: 'look' })}><Icon name="palette" /> Colors and symbols</button>
  </>
}
