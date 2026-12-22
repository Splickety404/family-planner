import { useEffect, useState } from 'react'
import { money, monthOf, monthView } from '../lib/budget.ts'
import { set as change } from '../lib/changes.ts'
import { addDays, eventsOn, fmt, shortDate, weekStart } from '../lib/dates.ts'
import { holidaysOn } from '../lib/holidays.ts'
import type { Widget } from '../lib/types.ts'
import { byPlace, eventColor, peopleColor, tint, useApp, type AppState } from '../ui/app.ts'
import { Chip, EventRow, Holiday, TaskRow, timeText, Top } from '../ui/bits.tsx'
import { catScene, startCats } from '../ui/cats.ts'
import { Icon } from '../ui/Icon.tsx'

const WIDGETS: Record<string, { name: string; to: string; body: (a: AppState, size: number) => React.ReactNode }> = {
  next: { name: 'Next up', to: 'calendar', body: (a) => {
    const now = new Date().toTimeString().slice(0, 5)
    for (let i = 0; i < 60; i++) {
      const day = addDays(a.today, i), o = eventsOn(a.rows.events, day).find((o) => i > 0 ? o.date === day : !!o.event.start_time && o.date === day && o.event.start_time >= now)
      if (o) return <><p className="big" style={{ fontSize: 19, lineHeight: 1.15 }}>{o.event.title}</p><p className="soft">{shortDate(day, a.today)}, {timeText(o, day).split(' to ')[0]}</p></>
    }
    return <p className="soft">Nothing coming up.</p>
  } },
  today: { name: 'Today', to: 'calendar', body: (a) => {
    const e = eventsOn(a.rows.events, a.today).length, t = a.rows.tasks.filter((t) => t.due === a.today && !t.done_at).length
    return <><p className="big">{e + t}</p><p className="soft">{e} {e === 1 ? 'event' : 'events'}, {t} {t === 1 ? 'task' : 'tasks'} left</p></>
  } },
  soon: { name: 'Tasks coming up', to: 'tasks', body: (a, size) => {
    const t = a.rows.tasks.filter((t) => !t.done_at && t.due && t.due > a.today).sort((x, y) => x.due!.localeCompare(y.due!)).slice(0, size === 1 ? 2 : 3)
    return t.length ? t.map((t) => <p key={t.id} style={{ fontSize: 15, lineHeight: 1.25 }}>{t.title} <span className="soft">{shortDate(t.due!, a.today)}</span></p>) : <p className="soft">Nothing due soon.</p>
  } },
  overflow: { name: 'Overflow', to: 'budget', body: (a) => {
    if (a.me.role !== 'owner' || !a.home.budget_start) return <p className="soft">Set up the budget first.</p>
    const month = [monthOf(a.today), a.home.budget_start].sort()[1], v = monthView(a.rows, a.home.budget_start, month, a.today), n = v.lines.filter((l) => l.left < 0).length
    return <><p className={'big num' + (v.overflow < 0 ? ' red' : '')}>{money(v.overflow)}</p><p className="soft">{n ? `${n} ${n === 1 ? 'category' : 'categories'} over` : 'Nothing over plan'}</p></>
  } },
  mine: { name: 'My tasks', to: 'tasks', body: (a) => {
    const t = a.rows.tasks.filter((t) => !t.done_at && t.member_ids.includes(a.me.id)), late = t.filter((t) => t.due && t.due < a.today).length
    return <><p className="big">{t.length}</p><p className="soft">{late ? `${late} overdue` : 'None overdue'}</p></>
  } },
}

export function Home() {
  const a = useApp(), { rows, today } = a
  const [week, setWeek] = useState(() => weekStart(today)), [who, setWho] = useState('all'), [show, setShow] = useState('all'), [edit, setEdit] = useState(false)
  useEffect(startCats, [])
  const [scene] = useState(() => ({ __html: catScene() }))
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i)), isType = rows.event_types.some((t) => t.id === show)
  const mine = (ids: string[]) => who === 'all' || ids.includes(who)
  const evs = (d: string) => show === 'tasks' ? [] : eventsOn(rows.events, d).filter((o) => mine(o.event.member_ids) && (!isType || o.event.type_id === show))
  const tks = (d: string) => show === 'events' || isType ? [] : rows.tasks.filter((t) => t.due === d && mine(t.member_ids) && (d >= today || t.done_at))
  const late = show === 'events' || isType ? [] : rows.tasks.filter((t) => !t.done_at && t.due && t.due < today && mine(t.member_ids)).sort((x, y) => x.due!.localeCompare(y.due!))
  const prefs = rows.member_prefs.find((p) => p.id === a.me.id), widgets = (prefs?.widgets ?? []).filter(([n]) => WIDGETS[n])
  const save = (w: Widget[]) => prefs && a.run([change('member_prefs', prefs.id, { widgets: w })])
  return <>
    <div className="hero">
      <Top title={'Hi, ' + a.me.display_name} />
      <div className="in row sp" style={{ marginTop: -6 }}><span>{fmt(today, { weekday: 'long', month: 'long', day: 'numeric' })}</span><button className="btn" style={{ background: 'var(--card)', fontSize: 15, padding: '0 15px' }} onClick={() => setEdit(!edit)}>{edit ? 'Done' : 'Customize'}</button></div>
      <svg className="land" viewBox="0 0 800 118" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
        <circle cx="395" cy="46" r="19" fill="#f7e6c9" /><path d="M0 70Q150 20 330 62T800 40V118H0z" fill="#c6d4bd" /><path d="M0 92Q200 50 430 84T800 66V118H0z" fill="#a9bea0" />
        <g transform="translate(-6 4)"><path d="M505 88v-36l22-17 22 17v36z" fill="#fffaf1" /><path d="M499 54l28-23 28 23-4 4-24-19-24 19z" fill="#b9756c" /><path d="M522 88V64h10v24z" fill="#80642a" /><path d="M536 58h7v7h-7zM511 58h7v7h-7z" fill="#f5cf86" /><path d="M570 80l12-34 12 34zM474 86l9-27 9 27z" fill="#6f8a67" /></g>
        <g dangerouslySetInnerHTML={scene} />
      </svg>
    </div>
    <div className="wg">{widgets.map(([n, size], i) => (
      <div key={n} className={'card w' + (size === 1 ? ' half' : '') + (i === 0 ? ' wb' : '')}>
        {edit ? <><b className="sm">{WIDGETS[n].name}</b><div className="row wrap" style={{ gap: 2 }}>
          <button className="ib" aria-label={`Move ${WIDGETS[n].name} earlier`} disabled={!i} onClick={() => { const w = [...widgets]; w.splice(i - 1, 0, w.splice(i, 1)[0]); save(w) }}><Icon name="up" /></button>
          <button className="ib" aria-label={`Remove ${WIDGETS[n].name}`} onClick={() => save(widgets.filter((_, j) => j !== i))}><Icon name="x" /></button>
          <button className="btn sm" style={{ padding: '0 12px' }} onClick={() => save(widgets.map((w, j) => j === i ? [w[0], size === 1 ? 2 : 1] : w))}>{size === 1 ? 'Wider' : 'Smaller'}</button></div></>
          : <><button className="wh" onClick={() => { location.hash = WIDGETS[n].to }}>{WIDGETS[n].name}<Icon name="right" /></button>{WIDGETS[n].body(a, size)}</>}
      </div>))}</div>
    {edit && <div className="row wrap" style={{ marginTop: 12 }}>{Object.keys(WIDGETS).filter((n) => (n !== 'overflow' || a.me.role === 'owner') && !widgets.some((w) => w[0] === n)).map((n) => <button className="chip" key={n} onClick={() => save([...widgets, [n, 1]])}><Icon name="plus" /> {WIDGETS[n].name}</button>)}</div>}
    <div className="row sp" style={{ marginTop: widgets.length ? 14 : 30 }}>
      <button className="ib" aria-label="Previous week" onClick={() => setWeek(addDays(week, -7))}><Icon name="left" /></button>
      <div style={{ textAlign: 'center' }}><h2>{fmt(days[0], { month: 'short', day: 'numeric' })} to {fmt(days[6], { month: 'short', day: 'numeric' })}</h2>{week === weekStart(today) ? <span className="sm soft">This week</span> : <button className="sm" style={{ textDecoration: 'underline', minHeight: 44 }} onClick={() => setWeek(weekStart(today))}>Back to this week</button>}</div>
      <button className="ib" aria-label="Next week" onClick={() => setWeek(addDays(week, 7))}><Icon name="right" /></button></div>
    <div className="strip">{days.map((d) => <button key={d} className={d === today ? 'now' : ''} aria-label={fmt(d, { weekday: 'long', month: 'long', day: 'numeric' })} onClick={() => document.getElementById('d' + d)?.scrollIntoView({ block: 'start' })}>
      {fmt(d, { weekday: 'short' })}<b>{+d.slice(8)}</b><span className="dots">{[...evs(d).map((o) => eventColor(a, o.event)), ...tks(d).map((t) => peopleColor(a, t.member_ids))].slice(0, 4).map((c, i) => <i key={i} style={tint(c)} />)}</span></button>)}</div>
    <div className="row"><div className="chips grow"><Chip on={who === 'all'} pick={() => setWho('all')}>All</Chip>{a.people.map((p) => <Chip key={p.id} on={who === p.id} pick={() => setWho(p.id)}>{p.display_name}</Chip>)}</div>
      <select aria-label="Show" style={{ width: 126, flex: 'none' }} value={show} onChange={(e) => setShow(e.target.value)}><option value="all">Everything</option><option value="events">Events only</option><option value="tasks">Tasks only</option>{byPlace(rows.event_types).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
    {late.length > 0 && <div className="late"><h3 style={{ marginBottom: 8 }}>Overdue</h3><div className="items">{late.map((t) => <TaskRow key={t.id} t={t} showDue />)}</div></div>}
    <div className="days">{days.map((d) => { const e = evs(d), t = tks(d), h = show === 'tasks' || isType ? [] : holidaysOn(d, a.home.holidays); return (
      <section key={d} id={'d' + d} className={'day' + (d === today ? ' today' : '')}><div className="dh"><b>{+d.slice(8)}</b>{fmt(d, { weekday: 'short' })}</div>
        <div className="items">{h.map((n) => <Holiday key={n} name={n} />)}{e.map((o) => <EventRow key={o.event.id} o={o} day={d} />)}{t.map((t) => <TaskRow key={t.id} t={t} />)}{!e.length && !t.length && !h.length && <p className="soft sm none" style={{ paddingTop: 8 }}>Nothing planned</p>}</div></section>) })}</div>
  </>
}
