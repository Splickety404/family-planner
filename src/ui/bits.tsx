import { useEffect, useRef, type ReactNode } from 'react'
import { completeTask, reopenTask } from '../lib/changes.ts'
import { describeRepeat, fmtTime, nthOf, nthText, shortDate, weekday, type Occurrence } from '../lib/dates.ts'
import type { Repeat, Task, Unit } from '../lib/types.ts'
import { COLORS, eventColor, eventIcon, dueText, peopleColor, tint, useApp, type AppState } from './app.ts'
import { carries } from './carry.ts'
import { Icon, SYMBOLS } from './Icon.tsx'
import { workoutLine } from './workout.tsx'

export function Avatars({ ids }: { ids: string[] }) {
  const { people } = useApp(), who = people.filter((p) => ids.includes(p.id))
  return <span className="duo" aria-hidden="true">{who.length ? who.map((p) => <span key={p.id} className="ava s k" style={tint(p.color)}>{p.display_name[0]}</span>) : <span className="ava s">?</span>}</span>
}

export const timeText = (o: Occurrence, day: string) => {
  const e = o.event, long = e.ends_on > e.starts_on
  if (!e.start_time || (long && o.date !== day)) return 'All day'
  return fmtTime(e.start_time) + (e.end_time && !long ? ' to ' + fmtTime(e.end_time) : '')
}

export function EventRow({ o, day }: { o: Occurrence; day: string }) {
  const a = useApp(), e = o.event
  return (
    <button className="ev k" {...carries(e, o.date)} style={tint(eventColor(a, e))} onClick={() => a.open({ kind: 'event', id: e.id, date: o.date })}>
      <Icon name={eventIcon(a, e)} />
      <div className="grow"><b>{e.title}</b><span>{timeText(o, day)}{e.location && `, ${e.location}`}</span></div>
      {a.people.some((p) => e.member_ids.includes(p.id)) && <Avatars ids={e.member_ids} />}
    </button>
  )
}

export function tick(a: AppState, t: Task) {
  if (t.done_at) return a.run(reopenTask(a.rows, t), 'Marked not done')
  const left = a.rows.task_steps.filter((s) => s.task_id === t.id && !s.done).length
  if (left) return a.open({ kind: 'task', id: t.id, message: `Finish the last ${left > 1 ? left + ' steps' : 'step'} first.` })
  const { ops, next } = completeTask(a.rows, t, a.me.id, a.today)
  a.run(ops, `Done: ${t.title}${next ? `. Next: ${shortDate(next, a.today)}` : ''}`)
}

export function TaskRow({ t, showDue }: { t: Task; showDue?: boolean }) {
  const a = useApp(), steps = a.rows.task_steps.filter((s) => s.task_id === t.id), late = !t.done_at && !!t.due && t.due < a.today
  return (
    <div className={'tk' + (t.done_at ? ' done' : '')}>
      <button className="ck" style={tint(peopleColor(a, t.member_ids))} aria-label={`${t.done_at ? 'Mark not done' : 'Mark done'}: ${t.title}`} onClick={() => tick(a, t)}><i><Icon name="check" /></i></button>
      <button className="t" onClick={() => a.open({ kind: 'task', id: t.id })}>
        <b>{t.title}</b>
        <span className="m">
          {showDue && t.due && <span className={late ? 'red' : ''}>{late && 'Was due '}{dueText(t, a.today)}</span>}
          {!showDue && t.due && t.due_time && <span>{fmtTime(t.due_time)}</span>}
          {t.workout && <span>{workoutLine(t.workout)}</span>}
          {steps.length > 0 && <span>{steps.filter((s) => s.done).length} of {steps.length} steps</span>}
          {t.repeat_unit && <span>{describeRepeat(t, t.repeat_anchor ?? t.due ?? undefined)}</span>}
          {t.personal && <span>Private</span>}
          {t.priority === 'high' && !t.done_at && <span className="red">High priority</span>}
        </span>
      </button>
      <Avatars ids={t.member_ids} />
    </div>
  )
}

export const Holiday = ({ name }: { name: string }) => <p className="hol"><Icon name="star" />{name}</p>

export function Top({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="top"><h1>{title}</h1>{children}</div>
}

export const Chip = ({ on, pick, children }: { on: boolean; pick: () => void; children: ReactNode }) => <button className="chip" aria-pressed={on} onClick={pick}>{children}</button>

export function Dialog({ title, children }: { title: string; children: ReactNode }) {
  const { close } = useApp(), ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close() }, [])
  return (
    <dialog ref={ref} aria-label={title} onCancel={(e) => { if (e.target === ref.current) { e.preventDefault(); close() } }} onPointerDown={(e) => { if (e.target === ref.current) close() }}>
      <div className="sh"><div className="row sp"><h2>{title}</h2><button className="ib" aria-label="Close" onClick={close}><Icon name="x" /></button></div>{children}</div>
    </dialog>
  )
}

export function WhoField({ value, set }: { value: string[]; set: (v: string[]) => void }) {
  const { people } = useApp()
  return <fieldset><legend>Who</legend>{people.map((p) => <label className="cb" key={p.id}><input type="checkbox" checked={value.includes(p.id)} onChange={(e) => set(e.target.checked ? [...value, p.id] : value.filter((x) => x !== p.id))} />{p.display_name}</label>)}</fieldset>
}

export function ColorField({ label, value, set, auto }: { label: string; value: string | null; set: (v: string | null) => void; auto?: string }) {
  return (
    <fieldset className="sw"><legend>{label}</legend>
      {auto && <label className="auto"><input type="radio" name={label} checked={!value} onChange={() => set(null)} /><span>{auto}</span></label>}
      {Object.entries(COLORS).map(([k, [name]]) => <label key={k} title={name}><input type="radio" name={label} aria-label={name} checked={value === k} onChange={() => set(k)} /><span style={tint(k)}><b /></span></label>)}
    </fieldset>
  )
}

export function SymbolField({ value, set, auto }: { value: string | null; set: (v: string | null) => void; auto?: string }) {
  return (
    <fieldset className="sw"><legend>Symbol</legend>
      {auto && <label className="auto"><input type="radio" name="symbol" checked={!value} onChange={() => set(null)} /><span>{auto}</span></label>}
      {SYMBOLS.map(([k, name]) => <label key={k} title={name}><input type="radio" name="symbol" aria-label={name} checked={value === k} onChange={() => set(k)} /><span><Icon name={k} /></span></label>)}
    </fieldset>
  )
}

/** Times in 15-minute steps. A time saved some other way still shows as it is. */
const TIMES = Array.from({ length: 96 }, (_, i) => `${String(Math.floor(i / 4)).padStart(2, '0')}:${String((i % 4) * 15).padStart(2, '0')}`)
export function TimeField({ label, value, set, none }: { label: string; value: string | null; set: (v: string | null) => void; none?: string }) {
  const list = value && !TIMES.includes(value) ? [...TIMES, value].sort() : TIMES
  return <label>{label}<select value={value ?? ''} onChange={(e) => set(e.target.value || null)}>{none && <option value="">{none}</option>}{list.map((t) => <option key={t} value={t}>{fmtTime(t)}</option>)}</select></label>
}

type Preset = { key: string; name: string; unit: Unit | null; every: number; nth?: number; day?: number }
const PRESETS: Preset[] = ([['none', 'Does not repeat', null, 1], ['day', 'Every day', 'day', 1], ['week', 'Every week', 'week', 1], ['week2', 'Every other week', 'week', 2], ['month', 'Every month', 'month', 1], ['month3', 'Every 3 months', 'month', 3], ['year', 'Every year', 'year', 1]] as const).map(([key, name, unit, every]) => ({ key, name, unit, every }))
const onDay = (nth: number, day: number): Preset => ({ key: `month:${nth}:${day}`, name: `Every month on the ${nthText(nth, day)}`, unit: 'month', every: 1, nth, day })
const isPreset = (r: Repeat) => r.repeat_nth ? r.repeat_unit === 'month' && r.repeat_every === 1 ? onDay(r.repeat_nth, r.repeat_days[0]) : undefined
  : r.repeat_days.length ? undefined : PRESETS.find((p) => p.unit === r.repeat_unit && (!p.unit || p.every === r.repeat_every))
/** With `start`, it also offers patterns such as "the 2nd Sunday". */
export function RepeatField({ value: r, set, custom, setCustom, start }: { value: Repeat; set: (r: Repeat) => void; custom: boolean; setCustom: (c: boolean) => void; start?: string }) {
  const preset = custom ? undefined : isPreset(r), list = [...PRESETS], none = start ? { repeat_nth: null } : {}
  if (start) {
    const { nth, last } = nthOf(start), day = weekday(start), more = [...(nth < 5 ? [onDay(nth, day)] : []), ...(last ? [onDay(-1, day)] : [])]
    if (preset?.nth && !more.some((p) => p.key === preset.key)) more.push(preset)
    list.splice(5, 0, ...more)
  }
  const dated = start && (r.repeat_unit === 'month' || r.repeat_unit === 'year')
  return <>
    <label>Repeats<select value={preset?.key ?? 'custom'} onChange={(e) => {
      const p = list.find((x) => x.key === e.target.value)
      setCustom(!p)
      set(p ? { repeat_unit: p.unit, repeat_every: p.every, repeat_days: p.nth ? [p.day!] : [], repeat_until: p.unit ? r.repeat_until : null, ...none, ...(p.nth && { repeat_nth: p.nth }) } : { ...r, repeat_unit: r.repeat_unit ?? 'week' })
    }}>{list.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}<option value="custom">Custom…</option></select></label>
    {!preset && <>
      <div className="two">
        <label>Every<input type="number" inputMode="numeric" min={1} max={99} required value={r.repeat_every || ''} onChange={(e) => set({ ...r, repeat_every: Math.min(99, Math.max(0, Math.floor(+e.target.value))) })} /></label>
        <label>Unit<select value={r.repeat_unit ?? 'week'} onChange={(e) => set({ ...r, repeat_unit: e.target.value as Unit, repeat_days: [], ...none })}><option value="day">days</option><option value="week">weeks</option><option value="month">months</option><option value="year">years</option></select></label>
      </div>
      {dated && <div className="two">
        <label>On the<select value={r.repeat_nth ?? ''} onChange={(e) => set({ ...r, repeat_nth: +e.target.value || null, repeat_days: +e.target.value ? [r.repeat_days[0] ?? weekday(start)] : [] })}><option value="">Same date</option>{[1, 2, 3, 4, -1].map((n) => <option key={n} value={n}>{n < 0 ? 'Last' : ['1st', '2nd', '3rd', '4th'][n - 1]}</option>)}</select></label>
        {r.repeat_nth && <label>Weekday<select value={r.repeat_days[0]} onChange={(e) => set({ ...r, repeat_days: [+e.target.value] })}>{WEEK.map((d, i) => <option key={d} value={i}>{d}</option>)}</select></label>}
      </div>}
      {r.repeat_unit === 'week' && <fieldset><legend style={{ marginBottom: 6 }}>On</legend><div className="wdays">{WEEK.map((d, i) => <label key={d}><input type="checkbox" aria-label={d} checked={r.repeat_days.includes(i)} onChange={(e) => set({ ...r, repeat_days: e.target.checked ? [...r.repeat_days, i].sort() : r.repeat_days.filter((x) => x !== i) })} /><span>{d.slice(0, 2)}</span></label>)}</div></fieldset>}
    </>}
    {r.repeat_unit && <label>Stop repeating after (optional)<input type="date" value={r.repeat_until ?? ''} onChange={(e) => set({ ...r, repeat_until: e.target.value || null })} /></label>}
  </>
}
const WEEK = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export const startsCustom = (r: Repeat) => !isPreset(r)
