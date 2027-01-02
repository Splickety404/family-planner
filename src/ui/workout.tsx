// Workouts: what's in one, logging sets with a rest timer, following timed commands, and the editor in the task form.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { completeTask, newId, set as change } from '../lib/changes.ts'
import { shortDate } from '../lib/dates.ts'
import { exercise, EXERCISES } from '../lib/exercises.ts'
import type { Rows, Task } from '../lib/types.ts'
import { addWeek, calm, clock, firstReps, lastTime, length, logged, logId, logSet, minutes, newMove, nextMonday, partAt, readParts, setText, total, WEEK_PLAN, writeParts, type Done, type Move, type Part, type Workout } from '../lib/workouts.ts'
import { useApp, type AppState } from './app.ts'
import { Dialog } from './bits.tsx'
import { Figure } from './Figure.tsx'
import { Icon } from './Icon.tsx'
import { beep, hush, speak, useAwake, wake } from './sound.ts'

const prefsOf = (a: { rows: Rows; me: { id: string } }) => a.rows.member_prefs.find((p) => p.id === a.me.id)
/** False until the database step for workouts has been run. */
/** The database step for private tasks has been run. */
export const canHide = (a: { rows: Rows }) => a.rows.tasks.some((t) => t.personal !== undefined)
export const workoutsReady = (a: { rows: Rows; me: { id: string } }) => prefsOf(a)?.workout_sound !== undefined
const target = (m: Move) => `${m.sets} ${m.sets === 1 ? 'set' : 'sets'}, ${m.reps.toLowerCase()}${/^[\d\s-]+$/.test(m.reps) ? ' reps' : ''}`

export const workoutLine = (w: Workout) => w.kind === 'strength' ? `${w.moves.length} ${w.moves.length === 1 ? 'exercise' : 'exercises'}` : `${minutes(w)} min, timed`

/** The list shown on the task. */
export function WorkoutList({ t }: { t: Task }) {
  const a = useApp(), w = t.workout!, log = a.rows.workout_logs.find((l) => l.id === logId(t.id, a.me.id)), begun = w.kind === 'strength' ? !!log : clocks.has(t.id)
  return <>
    {!t.done_at && <button className="btn p" onClick={() => { wake(); a.open({ kind: 'workout', id: t.id }) }}><Icon name="play" />{begun ? 'Continue workout' : 'Start workout'}</button>}
    <div className="moves">{w.kind === 'strength' ? w.moves.map((m) => {
      const sets = logged(log, m.id), last = sets.length ? null : lastTime(a.rows.workout_logs, w.plan, m, logId(t.id, a.me.id))
      return <Line key={m.id} name={m.name} sub={`${target(m)}, rest ${length(m.rest)}`} more={sets.length ? `Done: ${sets.map(setText).join(', ')}` : last ? `Last time: ${last.sets.map(setText).join(', ')}` : ''} />
    }) : w.parts.map((p, i) => <Line key={i} name={p.say} sub={length(p.seconds)} small />)}</div></>
}
function Line({ name, sub, more, small }: { name: string; sub: string; more?: string; small?: boolean }) {
  const e = exercise(name), [open, setOpen] = useState(false)
  return <div className={small ? 'mv small' : 'mv'}>
    <button className="row" aria-expanded={e && open} disabled={!e} onClick={() => setOpen(!open)}>{e ? <Figure of={e} still /> : <span className="fig none" />}<span className="grow"><b>{name}</b><span className="soft sm">{sub}</span>{more && <span className="sm last">{more}</span>}</span></button>
    {open && e && <div className="how"><Figure of={e} label /><p>{e.tip}</p></div>}</div>
}

/* ---- full screen ---- */
function Gym({ title, tone, children }: { title: string; tone?: string; children: ReactNode }) {
  const a = useApp(), ref = useRef<HTMLDialogElement>(null), prefs = prefsOf(a), on = prefs?.workout_sound !== false
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => { hush(); d.close() } }, [])
  return <dialog ref={ref} className={'gym ' + (tone ?? '')} aria-label={title} onCancel={(e) => { e.preventDefault(); a.close() }}>
    <header className="row"><button className="ib" aria-label="Close. Your progress is kept." onClick={a.close}><Icon name="x" /></button><b className="grow">{title}</b>
      <button className="ib" aria-label="Sound" aria-pressed={on} onClick={() => { wake(); hush(); if (prefs) a.run([change('member_prefs', prefs.id, { workout_sound: !on })]) }}><Icon name={on ? 'sound' : 'mute'} /></button></header>{children}</dialog>
}
export function WorkoutSheet({ id }: { id: string }) {
  const a = useApp(), t = a.rows.tasks.find((x) => x.id === id)
  if (!t?.workout) return <Dialog title="Workout removed"><p>This workout was deleted.</p></Dialog>
  return t.workout.kind === 'strength' ? <Strength t={t} w={t.workout} /> : <Timed t={t} parts={t.workout.parts} />
}
function finish(a: AppState, t: Task) {
  a.close(); clocks.delete(t.id); rests.delete(t.id)
  if (t.done_at) return
  const { ops, next } = completeTask(a.rows, t, a.me.id, a.today)
  a.run(ops, `Nice work! ${next ? `Next: ${shortDate(next, a.today)}` : 'Workout done.'}`)
}
/** Redraws a few times a second while `on`. */
function useTicks(on: boolean) { const [, tick] = useState(0); useEffect(() => { if (!on) return; const i = setInterval(() => tick((n) => n + 1), 200); return () => clearInterval(i) }, [on]) }

// Kept outside the screens, so closing a workout and coming back doesn't lose the timer.
type Rest = { ends: number; total: number }
const rests = new Map<string, Rest>(), places = new Map<string, number>()

type Row = { w: string; r: string }
function Strength({ t, w }: { t: Task; w: Workout & { kind: 'strength' } }) {
  const a = useApp(), now = logId(t.id, a.me.id), log = a.rows.workout_logs.find((l) => l.id === now), sound = prefsOf(a)?.workout_sound !== false
  const [at, setAt] = useState(() => Math.min(places.get(t.id) ?? 0, w.moves.length - 1)), [rest, setRest] = useState<Rest | null>(() => rests.get(t.id) ?? null)
  const [typed, setTyped] = useState<Record<string, Partial<Row>>>({}), [extra, setExtra] = useState<Record<string, number>>({}), [error, setError] = useState('')
  const m = w.moves[at], e = exercise(m.name), done = log?.sets[m.id]?.s ?? [], last = lastTime(a.rows.workout_logs, w.plan, m, now), count = Math.max(m.sets + (extra[m.id] ?? 0), done.length)
  const left = rest ? Math.ceil((rest.ends - Date.now()) / 1000) : 0, heard = useRef(0), top = useRef<HTMLDivElement>(null)
  useAwake(true); useTicks(!!rest && left > -4)
  useEffect(() => { if (rest) rests.set(t.id, rest); else rests.delete(t.id) }, [rest, t.id])
  useEffect(() => { places.set(t.id, at); top.current?.scrollTo({ top: 0 }) }, [at, t.id])
  // Three short beeps, then a long one. Nothing if the phone was asleep well past the end.
  useEffect(() => {
    if (!rest) return
    if (sound && left !== heard.current && left <= 3 && left >= 0) beep(left === 0)
    heard.current = left
    if (left <= -4) setRest(null)
  }, [left, rest, sound])
  // Each row starts from what was typed, then the set before it today, then last time.
  const row = (i: number): Row => {
    const d = done[i], was = last?.sets[i] ?? last?.sets.at(-1), typedHere = typed[m.id + i], earlier = done.slice(0, i).filter((x): x is Done => !!x).at(-1)
    if (d) return { w: d[0]?.toString() ?? '', r: d[1].toString() }
    return { w: typedHere?.w ?? (earlier ?? was)?.[0]?.toString() ?? '', r: typedHere?.r ?? (was?.[1] ?? earlier?.[1] ?? firstReps(m.reps))?.toString() ?? '' }
  }
  const type = (i: number, x: Partial<Row>) => setTyped((o) => ({ ...o, [m.id + i]: { ...o[m.id + i], ...x } }))
  function check(i: number) {
    wake(); setError('')
    if (done[i]) { setTyped((o) => ({ ...o, [m.id + i]: row(i) })); return a.run(logSet(a.rows, t, a.me.id, a.today, m, i, null)) }
    const r = row(i), weight = r.w.trim() === '' ? null : +r.w.replace(',', '.'), reps = +r.r
    if (!Number.isInteger(reps) || reps < 1 || reps > 999) return setError('Type how many reps you did.')
    if (weight !== null && !(weight >= 0 && weight <= 2000)) return setError('Type the weight as a number.')
    a.run(logSet(a.rows, t, a.me.id, a.today, m, i, [weight, reps]))
    const all = [...Array(count).keys()].every((n) => n === i || done[n]), end = all && at === w.moves.length - 1
    if (m.rest && !end) setRest({ ends: Date.now() + m.rest * 1000, total: m.rest })
  }
  const go = (n: number) => { setError(''); setAt(n) }, full = (x: Move) => logged(log, x.id).length >= x.sets
  return <Gym title={t.title}>
    <div className="bars" aria-label={`Exercise ${at + 1} of ${w.moves.length}`}>{w.moves.map((x, i) => <button key={x.id} aria-label={`${x.name}${full(x) ? ', done' : ''}`} aria-current={i === at} className={full(x) ? 'full' : ''} onClick={() => go(i)} />)}</div>
    <div className="body" ref={top}>
      {e && <Figure of={e} label key={e.name} />}
      <h2>{m.name}</h2><p className="goal">{target(m)}</p>
      {e && <p className="soft">{e.tip}</p>}
      <p className="was">{last ? <><b>Last time</b>, {shortDate(last.day, a.today).replace(/^(To|Yester)day/, (x) => x.toLowerCase())}: {last.sets.map(setText).join(', ')}</> : 'First time logging this one. Start lighter than you think.'}</p>
      <div className="sets"><span /><span>{e && !e.load ? 'Added weight' : `Weight${e?.load ? ` (${e.load})` : ' (lb)'}`}</span><span>Reps</span><span />
        {Array.from({ length: count }, (_, i) => { const r = row(i), ok = !!done[i]; return <div key={m.id + i} className={ok ? 'set ok' : 'set'}>
          <b>{i + 1}</b><input inputMode="decimal" aria-label={`Set ${i + 1} weight`} placeholder={e && !e.load ? 'none' : ''} value={r.w} readOnly={ok} onFocus={(x) => x.target.select()} onChange={(x) => type(i, { w: x.target.value })} />
          <input inputMode="numeric" aria-label={`Set ${i + 1} reps`} value={r.r} readOnly={ok} onFocus={(x) => x.target.select()} onChange={(x) => type(i, { r: x.target.value })} />
          <button aria-pressed={ok} aria-label={ok ? `Set ${i + 1} logged. Tap to change it.` : `Log set ${i + 1}`} onClick={() => check(i)}><Icon name="check" /></button></div> })}</div>
      {error && <p role="alert" className="error">{error}</p>}
      <button className="btn" onClick={() => setExtra((o) => ({ ...o, [m.id]: count + 1 - m.sets }))}><Icon name="plus" />Add a set</button>
    </div>
    <footer>{rest ? <div className={left > 0 ? 'rest' : 'rest up'} style={{ '--go': Math.max(0, Math.min(1, left / rest.total)) } as CSSProperties}>
      <div className="grow"><small>{left > 0 ? 'Rest' : 'Rest over'}</small><b role="timer">{left > 0 ? clock(left) : 'Go!'}</b></div>
      {left > 0 && <><button className="btn" aria-label="15 seconds less" onClick={() => setRest({ ...rest, ends: rest.ends - 15000 })}>−15</button><button className="btn" aria-label="15 seconds more" onClick={() => setRest({ ends: rest.ends + 15000, total: Math.max(rest.total, left + 15) })}>+15</button></>}<button className="btn" onClick={() => setRest(null)}>{left > 0 ? 'Skip' : 'OK'}</button></div>
      : m.rest > 0 && <button className="btn" onClick={() => { wake(); setRest({ ends: Date.now() + m.rest * 1000, total: m.rest }) }}><Icon name="clock" />Rest {clock(m.rest)}</button>}
      <div className="two"><button className="btn" disabled={!at} onClick={() => go(at - 1)}>Back</button>{at < w.moves.length - 1 ? <button className="btn p" onClick={() => go(at + 1)}>Next exercise</button> : <button className="btn p" onClick={() => finish(a, t)}>Finish workout</button>}</div></footer>
  </Gym>
}

/** `from` is when it was last started; `before` is the seconds already run by then. */
type Clock = { from: number | null; before: number }
const clocks = new Map<string, Clock>()
function Timed({ t, parts }: { t: Task; parts: Part[] }) {
  const a = useApp(), sound = prefsOf(a)?.workout_sound !== false, [c, setC] = useState<Clock>(() => clocks.get(t.id) ?? { from: null, before: 0 }), all = total(parts)
  const ran = Math.min(all, c.before + (c.from ? (Date.now() - c.from) / 1000 : 0)), { at, left, begins } = partAt(parts, ran), over = at >= parts.length, p = parts[at], next = parts[at + 1], e = p && exercise(p.say), heard = useRef('')
  useTicks(!!c.from && !over); useAwake(!!c.from && !over)
  const save = (x: Clock) => { clocks.set(t.id, x); setC(x) }
  useEffect(() => {
    const key = `${at}:${left}`
    if (!c.from || !sound || heard.current === key) return
    const turned = heard.current.split(':')[0] !== String(at); heard.current = key
    if (over) { beep(true); speak('Done. Nice work!') }
    else if (turned) { beep(true); speak(`${p.say}, ${length(p.seconds).replace('min', p.seconds >= 120 ? 'minutes' : 'minute').replace('sec', 'seconds')}`) }
    else if (left <= 3) beep()
  }, [at, left, c.from, sound, over, p])
  const jump = (to: number) => { wake(); heard.current = ''; save({ from: c.from && Date.now(), before: total(parts.slice(0, Math.max(0, to))) }) }
  if (over) return <Gym title={t.title}><div className="body end"><h2>Done!</h2><p className="goal">{length(all)}</p><button className="btn p" onClick={() => finish(a, t)}>{t.done_at ? 'Close' : 'Mark done'}</button><button className="btn" onClick={() => save({ from: null, before: 0 })}>Start over</button></div></Gym>
  return <Gym title={t.title} tone={calm(p.say) ? 'calm' : 'work'}>
    <div className="through" role="progressbar" aria-label="Whole workout" aria-valuemin={0} aria-valuemax={all} aria-valuenow={Math.round(ran)}><i style={{ width: `${ran / all * 100}%` }} /></div>
    <div className="body now"><div className="art">{e && <Figure of={e} label key={at} />}</div>
      <h2 role="status">{p.say}</h2><p className="count" role="timer">{clock(left)}</p>
      <div className="through part"><i style={{ width: `${(ran - begins) / p.seconds * 100}%` }} /></div>
      {e && <p>{e.tip}</p>}</div>
    <footer><p className="then"><b>{next ? `Next: ${next.say}, ${length(next.seconds)}` : 'Last one'}</b><span>{at + 1} of {parts.length}, {clock(Math.ceil(all - ran))} to go</span></p>
      <div className="keys"><button className="ib" aria-label="Previous" onClick={() => jump(ran - begins > 3 ? at : at - 1)}><Icon name="left" /></button>
        <button className="btn p" onClick={() => { wake(); hush(); save(c.from ? { from: null, before: ran } : { from: Date.now(), before: c.before }) }}><Icon name={c.from ? 'pause' : 'play'} />{c.from ? 'Pause' : ran ? 'Resume' : 'Start'}</button>
        <button className="ib" aria-label="Skip to the next" onClick={() => jump(at + 1)}><Icon name="right" /></button></div></footer>
  </Gym>
}

/* ---- making one ---- */
export type Draft = { kind: '' | 'strength' | 'timed'; plan: string; moves: Move[]; text: string }
export const draftOf = (w?: Workout | null): Draft => ({ kind: w?.kind ?? '', plan: w?.plan ?? newId(), moves: w?.kind === 'strength' ? w.moves : [newMove()], text: w?.kind === 'timed' ? writeParts(w.parts) : '' })
/** A workout ready to save, or what's wrong with it. */
export function readDraft(d: Draft): Workout | null | string {
  if (!d.kind) return null
  if (d.kind === 'timed') {
    const { parts, bad } = readParts(d.text)
    return bad.length ? `Add a time to “${bad[0]}”, such as “${bad[0]} 1 min”.` : !parts.length ? 'Type at least one command and its time.' : parts.length > 300 ? 'That’s more than 300 commands. Try a shorter workout.' : { kind: 'timed', plan: d.plan, parts }
  }
  const moves = d.moves.filter((m) => m.name.trim()).map((m) => ({ ...m, name: m.name.trim(), reps: m.reps.trim() || '10' }))
  return !moves.length ? 'Add at least one exercise.' : moves.some((m) => !m.sets) ? 'Choose how many sets for each exercise.' : { kind: 'strength', plan: d.plan, moves }
}
export function WorkoutFields({ d, set }: { d: Draft; set: (d: Draft) => void }) {
  const edit = (i: number, x: Partial<Move>) => set({ ...d, moves: d.moves.map((m, j) => j === i ? { ...m, ...x } : m) }), read = d.kind === 'timed' ? readParts(d.text) : null
  const lift = (i: number) => { const moves = [...d.moves]; moves.splice(i - 1, 0, ...moves.splice(i, 1)); set({ ...d, moves }) }
  if (d.kind === 'timed') return <div className="sh" style={{ padding: 0, gap: 6 }}><label>Commands and times, one per line<textarea rows={8} placeholder={'Walk 5 min\nRun 3 min\nWalk 5 min'} value={d.text} onChange={(e) => set({ ...d, text: e.target.value })} /></label>
    <p className="soft sm" aria-live="polite">{read!.parts.length ? `${read!.parts.length} ${read!.parts.length === 1 ? 'command' : 'commands'}, ${length(total(read!.parts))}` : 'Minutes and seconds both work, such as “Plank 45 sec”.'}{read!.bad.length > 0 && `. No time yet: ${read!.bad.join(', ')}`}</p></div>
  return <fieldset className="exs"><legend>Exercises</legend><datalist id="exercises">{EXERCISES.map((e) => <option key={e.name} value={e.name} />)}</datalist>
    {d.moves.map((m, i) => { const e = exercise(m.name); return <div className="card ex" key={m.id}>
      <div className="row">{e ? <Figure of={e} still /> : <span className="fig none" />}<label className="grow">Exercise {i + 1}<input list="exercises" maxLength={60} value={m.name} onChange={(x) => edit(i, { name: x.target.value })} /></label></div>
      <div className="three"><label>Sets<input type="number" inputMode="numeric" min={1} max={20} value={m.sets || ''} onChange={(x) => edit(i, { sets: Math.min(20, Math.max(0, Math.floor(+x.target.value))) })} /></label><label>Reps<input maxLength={40} value={m.reps} onChange={(x) => edit(i, { reps: x.target.value })} /></label>
        <label>Rest<select value={m.rest} onChange={(x) => edit(i, { rest: +x.target.value })}>{[...new Set([0, 30, 45, 60, 75, 90, 120, 150, 180, 240, 300, m.rest])].sort((x, y) => x - y).map((s) => <option key={s} value={s}>{s ? clock(s) : 'None'}</option>)}</select></label></div>
      <div className="row sp"><button type="button" className="btn" disabled={!i} onClick={() => lift(i)}><Icon name="up" />Move up</button><button type="button" className="btn d" disabled={d.moves.length === 1} onClick={() => set({ ...d, moves: d.moves.filter((x) => x !== m) })}>Remove</button></div></div> })}
    <button type="button" className="btn" onClick={() => set({ ...d, moves: [...d.moves, newMove()] })}><Icon name="plus" />Add exercise</button></fieldset>
}

/** Offers the ready-made week until it's on this person's list. */
export function WeekPlan() {
  const a = useApp(), [start, setStart] = useState(() => nextMonday(a.today)), keys = new Set(WEEK_PLAN.map((d) => d.workout.plan))
  if (a.rows.tasks.some((t) => !t.done_at && t.workout && keys.has(t.workout.plan) && t.member_ids.includes(a.me.id))) return null
  return <div className="card weekplan"><h2>5-day plan, about 40 minutes a day</h2><p className="soft">Strength on Monday, Wednesday and Friday. Treadmill and core on Tuesday and Thursday. Uses a bench, a rack, a barbell, dumbbells and a treadmill.</p>
    <div className="moves">{WEEK_PLAN.map((d) => <div className="mv" key={d.day}><div className="row"><Figure of={exercise(d.workout.kind === 'strength' ? d.workout.moves[0].name : d.workout.parts[1].say)!} still /><span className="grow"><b>{d.title}</b><span className="soft sm">{['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'][d.day]}, {d.workout.kind === 'strength' ? d.workout.moves.map((m) => m.name.toLowerCase()).join(', ') : `${minutes(d.workout)} minutes of timed commands`}</span></span></div></div>)}</div>
    <label>Start on or after<input type="date" value={start} min={a.today} onChange={(e) => setStart(e.target.value)} /></label>
    <button className="btn p" disabled={!start} onClick={() => a.run(addWeek(a.home.id, a.me.id, start, canHide(a)), 'Five workouts added. They repeat every week.')}>Add to my tasks</button></div>
}
