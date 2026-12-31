import { useEffect, useMemo, useState } from 'react'
import { set as change } from '../lib/changes.ts'
import { addDays, eventsOn, fmt, weekStart } from '../lib/dates.ts'
import { moveCard, nextOn, readHome, START, writeHome, type Card, type Look } from '../lib/home.ts'
import { holidaysOn } from '../lib/holidays.ts'
import { byPlace, COLORS, eventColor, peopleColor, tint, useApp } from '../ui/app.ts'
import { Chip, EventRow, Holiday, TaskRow, Top } from '../ui/bits.tsx'
import { catScene, startCats } from '../ui/cats.ts'
import { allowed, shown, SIMPLE, type Section } from '../ui/homeCards.tsx'
import { Icon } from '../ui/Icon.tsx'

type Edit = { cards: Card[]; look: Look; save: (cards: Card[], look?: Look) => void }

/** One card while Home is being changed. */
function EditCard({ card, first, last, cards, save }: Edit & { card: Card; first: boolean; last: boolean }) {
  const a = useApp(), name = shown(a, card.key)?.name ?? 'No longer here', swap = (x: Partial<Card>) => save(cards.map((c) => c.key === card.key ? { ...c, ...x } : c))
  return <><b className="sm">{name}</b><div className="row wrap" style={{ gap: 2 }}>
    <button className="ib" aria-label={`Move ${name} earlier`} disabled={first} onClick={() => save(moveCard(cards, card.key, -1))}><Icon name="left" /></button>
    <button className="ib" aria-label={`Move ${name} later`} disabled={last} onClick={() => save(moveCard(cards, card.key, 1))}><Icon name="right" /></button>
    <button className="ib" aria-label={`Remove ${name}`} onClick={() => save(cards.filter((c) => c.key !== card.key))}><Icon name="x" /></button></div>
    <button className="btn sm" aria-label={`Make ${name} ${card.size === 1 ? 'wider' : 'smaller'}`} onClick={() => swap({ size: card.size === 1 ? 2 : 1 })}>{card.size === 1 ? 'Wider' : 'Smaller'}</button>
    <select aria-label={`Color for ${name}`} value={card.color ?? ''} onChange={(e) => swap({ color: e.target.value || null })}><option value="">Automatic</option><option value="none">Plain</option>{Object.entries(COLORS).map(([k, [n]]) => <option key={k} value={k}>{n}</option>)}</select></>
}

/** A menu whose choice becomes a card. */
function Pick({ label, first, children, pick }: { label: string; first: string; children: React.ReactNode; pick: (id: string) => void }) {
  return <label>{label}<select value="" onChange={(e) => e.target.value && pick(e.target.value)}><option value="">{first}</option>{children}</select></label>
}

function Choices({ cards, look, save }: Edit) {
  const a = useApp(), { rows } = a, owner = a.me.role === 'owner', has = (key: string) => cards.some((c) => c.key === key)
  const add = (key: string, size: 1 | 2 = 1) => { if (!has(key)) { save([...cards, { key, size, color: null }]); a.say(`${shown(a, key)?.name ?? 'Card'} added to Home`) } }
  const page = (x: Partial<Look>) => save(cards, { ...look, ...x }), check = (k: 'scene' | 'strip' | 'filters' | 'late' | 'daysFirst', text: string) => <label className="cb"><input type="checkbox" checked={look[k]} onChange={(e) => page({ [k]: e.target.checked })} />{text}</label>
  const simple = (s: Section) => { const left = SIMPLE.filter(([key, , , of]) => of === s && allowed(a, key) && !has(key)); return left.length > 0 && <div className="adds">{left.map(([key, name, about]) => <button key={key} onClick={() => add(key, key === 'agenda' || key === 'todo' ? 2 : 1)}><Icon name="plus" /><span><b>{name}</b><span className="soft sm">{about}</span></span></button>)}</div> }
  const dated = useMemo(() => rows.events.flatMap((e) => { const d = nextOn(e, a.today); return d ? [{ e, d }] : [] }).sort((x, y) => x.d.localeCompare(y.d)), [rows.events, a.today]), coming = dated.filter(({ e }) => !has('count:' + e.id)).slice(0, 200)
  return <>
    <div className="card pick"><h2>Add cards</h2><p className="soft">Only you see these choices. Everyone sets up their own Home.</p>
      {owner && rows.budget_groups.length > 0 && <section><h3>Budget</h3>
        <div className="two"><Pick label="A category" first="Choose, like fun money" pick={(id) => add('cat:' + id)}>{byPlace(rows.budget_groups).map((g) => { const items = byPlace(rows.budget_items.filter((i) => i.group_id === g.id && !i.hidden && !has('cat:' + i.id))); return items.length > 0 && <optgroup key={g.id} label={g.name}>{items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</optgroup> })}</Pick>
          <Pick label="A whole group" first="Choose a group" pick={(id) => add('group:' + id)}>{byPlace(rows.budget_groups).filter((g) => !g.income && !has('group:' + g.id) && rows.budget_items.some((i) => i.group_id === g.id && !i.hidden)).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</Pick></div>
        {simple('Budget')}</section>}
      <section><h3>Calendar</h3>
        <div className="two"><Pick label="Someone’s day" first="Choose a person" pick={(id) => add('person:' + id)}>{a.people.filter((p) => !has('person:' + p.id)).map((p) => <option key={p.id} value={p.id}>{p.display_name}</option>)}</Pick>
          <Pick label="Count down to" first="Choose an event" pick={(id) => add('count:' + id)}>{coming.map(({ e, d }) => <option key={e.id} value={e.id}>{e.title}, {fmt(d, { month: 'short', day: 'numeric' })}</option>)}</Pick></div>
        {simple('Calendar')}</section>
      <section><h3>Tasks</h3>
        <Pick label="A task list" first="Choose a list" pick={(id) => add('list:' + id, 2)}>{byPlace(rows.task_lists).filter((l) => !has('list:' + l.id)).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Pick>
        {simple('Tasks')}</section>
      {simple('Shortcuts') && <section><h3>Shortcuts</h3>{simple('Shortcuts')}</section>}
    </div>
    <div className="card pick"><h2>The rest of the page</h2>
      <label>Days to show<select value={look.days} onChange={(e) => page({ days: +e.target.value as Look['days'] })}><option value={7}>The whole week</option><option value={3}>Three days</option><option value={1}>Just today</option><option value={0}>None, only cards</option></select></label>
      <div>{look.days > 0 && <>{check('daysFirst', 'Put the days above the cards')}{look.days === 7 && check('strip', 'Row of dates')}{check('filters', 'Buttons to filter by person or type')}{check('late', 'Overdue tasks')}</>}{check('scene', 'Picture at the top')}</div>
      <button className="btn" style={{ justifySelf: 'start' }} onClick={() => { const s = readHome(START); save(s.cards, s.look) }}>Start over</button>
    </div></>
}

export function Home() {
  const a = useApp(), { rows, today } = a
  const prefs = rows.member_prefs.find((p) => p.id === a.me.id), { cards, look } = readHome(prefs?.widgets), n = look.days
  const base = n === 7 ? weekStart(today) : today, [week, setWeek] = useState<string | null>(null), first = week ?? base, [whoPick, setWho] = useState('all'), [showPick, setShow] = useState('all'), who = look.filters ? whoPick : 'all', show = look.filters ? showPick : 'all', [edit, setEdit] = useState(false)
  useEffect(startCats, [])
  const [scene] = useState(() => ({ __html: catScene() }))
  const days = Array.from({ length: n }, (_, i) => addDays(first, i)), isType = rows.event_types.some((t) => t.id === show)
  const mine = (ids: string[]) => who === 'all' || ids.includes(who)
  const evs = (d: string) => show === 'tasks' ? [] : eventsOn(rows.events, d).filter((o) => mine(o.event.member_ids) && (!isType || o.event.type_id === show))
  const tks = (d: string) => show === 'events' || isType ? [] : rows.tasks.filter((t) => t.due === d && mine(t.member_ids) && (d >= today || t.done_at))
  const late = !look.late || show === 'events' || isType ? [] : rows.tasks.filter((t) => !t.done_at && t.due && t.due < today && mine(t.member_ids)).sort((x, y) => x.due!.localeCompare(y.due!))
  const save = (c: Card[], l: Look = look) => { if (l.days !== look.days) setWeek(null); if (prefs) a.run([change('member_prefs', prefs.id, { widgets: writeHome(c, l) })]) }
  const seen = cards.map((card) => ({ card, it: shown(a, card.key) })).filter((x) => edit || x.it)
  const step = (by: number) => setWeek(addDays(first, by * n)), part = (d: string) => fmt(d, { month: 'short', day: 'numeric' })
  return <>
    <div className={'hero' + (look.scene ? '' : ' bare')}>
      <Top title={'Hi, ' + a.me.display_name} />
      <div className="in row sp" style={{ marginTop: -6 }}><span>{fmt(today, { weekday: 'long', month: 'long', day: 'numeric' })}</span><button className="btn" style={{ background: 'var(--card)', fontSize: 15, padding: '0 15px' }} onClick={() => setEdit(!edit)}>{edit ? 'Done' : 'Customize'}</button></div>
      {look.scene && <svg className="land" viewBox="0 0 800 118" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
        <circle cx="395" cy="46" r="19" fill="#f7e6c9" /><path d="M0 70Q150 20 330 62T800 40V118H0z" fill="#c6d4bd" /><path d="M0 92Q200 50 430 84T800 66V118H0z" fill="#a9bea0" />
        <g transform="translate(-6 4)"><path d="M505 88v-36l22-17 22 17v36z" fill="#fffaf1" /><path d="M499 54l28-23 28 23-4 4-24-19-24 19z" fill="#b9756c" /><path d="M522 88V64h10v24z" fill="#80642a" /><path d="M536 58h7v7h-7zM511 58h7v7h-7z" fill="#f5cf86" /><path d="M570 80l12-34 12 34zM474 86l9-27 9 27z" fill="#6f8a67" /></g>
        <g dangerouslySetInnerHTML={scene} />
      </svg>}
    </div>
    <div className={'home' + (look.daysFirst && !edit ? ' flip' : '')}>
    {(edit || seen.length > 0) && <div className={'wg' + (edit ? ' editing' : '')}>{seen.map(({ card, it }, i) => {
      const color = card.color && COLORS[card.color] ? card.color : null
      return <div key={card.key} className={'card w' + (card.size === 1 ? ' half' : '') + (i === 0 && !card.color ? ' wb' : '') + (color ? ' tinted' : '')} style={color ? tint(color) : undefined}>
        {edit ? <EditCard card={card} first={!i} last={i === seen.length - 1} cards={cards} look={look} save={save} />
          : <><button className="wh" onClick={it!.go}><span>{it!.name}</span><Icon name="right" /></button>{it!.body(card.size)}</>}
      </div> })}{edit && !seen.length && <p className="card soft" style={{ gridColumn: '1/-1' }}>No cards yet. Add some below.</p>}</div>}
    {edit ? <Choices cards={cards} look={look} save={save} /> : n > 0 && <div className="agenda">
    <div className="row sp" style={{ marginTop: look.daysFirst || !seen.length ? 0 : 14 }}>
      <button className="ib" aria-label={n === 7 ? 'Previous week' : 'Earlier'} onClick={() => step(-1)}><Icon name="left" /></button>
      <div style={{ textAlign: 'center' }}><h2>{n === 1 ? fmt(first, { weekday: 'long', month: 'short', day: 'numeric' }) : `${part(days[0])} to ${part(days[n - 1])}`}</h2>{first === base ? <span className="sm soft">{n === 7 ? 'This week' : n === 1 ? 'Today' : 'Next three days'}</span> : <button className="sm" style={{ textDecoration: 'underline', minHeight: 44 }} onClick={() => setWeek(null)}>{n === 7 ? 'Back to this week' : 'Back to today'}</button>}</div>
      <button className="ib" aria-label={n === 7 ? 'Next week' : 'Later'} onClick={() => step(1)}><Icon name="right" /></button></div>
    {n === 7 && look.strip && <div className="strip">{days.map((d) => <button key={d} className={d === today ? 'now' : ''} aria-label={fmt(d, { weekday: 'long', month: 'long', day: 'numeric' })} onClick={() => document.getElementById('d' + d)?.scrollIntoView({ block: 'start' })}>
      {fmt(d, { weekday: 'short' })}<b>{+d.slice(8)}</b><span className="dots">{[...evs(d).map((o) => eventColor(a, o.event)), ...tks(d).map((t) => peopleColor(a, t.member_ids))].slice(0, 4).map((c, i) => <i key={i} style={tint(c)} />)}</span></button>)}</div>}
    {look.filters && <div className="row"><div className="chips grow"><Chip on={who === 'all'} pick={() => setWho('all')}>All</Chip>{a.people.map((p) => <Chip key={p.id} on={who === p.id} pick={() => setWho(p.id)}>{p.display_name}</Chip>)}</div>
      <select aria-label="Show" style={{ width: 126, flex: 'none' }} value={show} onChange={(e) => setShow(e.target.value)}><option value="all">Everything</option><option value="events">Events only</option><option value="tasks">Tasks only</option>{byPlace(rows.event_types).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>}
    {late.length > 0 && <div className="late"><h3 style={{ marginBottom: 8 }}>Overdue</h3><div className="items">{late.map((t) => <TaskRow key={t.id} t={t} showDue />)}</div></div>}
    <div className="days">{days.map((d) => { const e = evs(d), t = tks(d), h = show === 'tasks' || isType ? [] : holidaysOn(d, a.home.holidays); return (
      <section key={d} id={'d' + d} className={'day' + (d === today ? ' today' : '')}><div className="dh"><b>{+d.slice(8)}</b>{fmt(d, { weekday: 'short' })}</div>
        <div className="items">{h.map((n) => <Holiday key={n} name={n} />)}{e.map((o) => <EventRow key={o.event.id} o={o} day={d} />)}{t.map((t) => <TaskRow key={t.id} t={t} />)}{!e.length && !t.length && !h.length && <p className="soft sm none" style={{ paddingTop: 8 }}>Nothing planned</p>}</div></section>) })}</div>
    </div>}
    </div>
  </>
}
