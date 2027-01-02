import { useState, type FormEvent } from 'react'
import { deleteTask, moveTask, newId, put, saveSteps, set as change, skipTask } from '../lib/changes.ts'
import { addDays, describeRepeat, lands, nextLanding, shortDate, weekday } from '../lib/dates.ts'
import type { Task } from '../lib/types.ts'
import { minutes } from '../lib/workouts.ts'
import { byPlace, canTime, dueText, eventColor, names, tint, useApp } from './app.ts'
import { Dialog, RepeatField, startsCustom, tick, TimeField, WhoField } from './bits.tsx'
import { describeRemind, remindAt, remindMinutes } from '../../supabase/functions/reminders/when.ts'
import { RemindField, usual } from './events.tsx'
import { Icon } from './Icon.tsx'
import { canHide, draftOf, readDraft, WorkoutFields, WorkoutList, workoutsReady } from './workout.tsx'

export function TaskSheet({ id, message }: { id: string; message?: string }) {
  const a = useApp(), t = a.rows.tasks.find((x) => x.id === id)
  const [moving, setMoving] = useState(false)
  if (!t) return <Dialog title="Task removed"><p>This task was deleted.</p></Dialog>
  const steps = byPlace(a.rows.task_steps.filter((s) => s.task_id === id)), left = steps.filter((s) => !s.done).length
  const e = a.rows.events.find((x) => x.id === t.event_id), list = a.rows.task_lists.find((l) => l.id === t.list_id)
  const late = !!t.due && t.due < a.today && !t.done_at
  return (
    <Dialog title={t.title}>
      {message && left > 0 && <p className="late" style={{ margin: 0 }} role="alert">{message}</p>}
      <p>{t.done_at ? 'Finished ' + shortDate(new Date(t.done_at).toLocaleDateString('en-CA'), a.today) + (t.done_by ? ` by ${names(a, [t.done_by])}` : '') : t.due ? <span className={late ? 'red' : ''}>{late ? 'Was due ' : 'Due '}{dueText(t, a.today)}</span> : 'No due date'}, {names(a, t.member_ids)}<br />
        <span className="soft">{list?.name ?? 'No list'}, {t.priority} priority{t.repeat_unit && `, ${describeRepeat(t, t.repeat_anchor ?? t.due!).replace(/^./, (c) => c.toLowerCase())}${t.repeat_from === 'done' ? ' after it’s finished' : ''}`}{t.personal && <><br />Private: only {t.member_ids.join() === a.me.id ? 'you' : names(a, t.member_ids)} can see it</>}</span></p>
      {t.due_time && t.remind_minutes != null && !t.done_at && <p className="soft">Reminder: {t.remind_minutes ? describeRemind(t.remind_minutes, false, null, t.due_time).replace(/^./, (c) => c.toLowerCase()) : 'when it’s due'}</p>}
      {t.workout && <p className="soft">{t.workout.kind === 'strength' ? `About ${minutes(t.workout)} minutes, plus your warm-up` : `${minutes(t.workout)} minutes`}</p>}
      {t.notes && <p className="soft" style={{ whiteSpace: 'pre-wrap' }}>{t.notes}</p>}
      {t.workout && <WorkoutList t={t} />}
      {steps.length > 0 && <div><h3>Steps</h3>{steps.map((s) => <label className="cb" key={s.id}><input type="checkbox" checked={s.done} disabled={!!t.done_at} onChange={(ev) => a.run([change('task_steps', s.id, { done: ev.target.checked })])} />{s.title}</label>)}</div>}
      {e && <button className="ev k" style={tint(eventColor(a, e))} onClick={() => a.open({ kind: 'event', id: e.id, date: t.event_date ?? e.starts_on })}><Icon name="link" /><div><b>{e.title}</b><span>Linked event, {shortDate(t.event_date ?? e.starts_on, a.today)}</span></div></button>}
      <button className={t.workout && !t.done_at ? 'btn' : 'btn p'} onClick={() => { if (!left) a.close(); tick(a, t) }}>{t.done_at ? 'Mark not done' : 'Mark done'}</button>
      {t.repeat_unit && !t.done_at && <div className="two">
        <button className="btn" onClick={() => { const { ops, next } = skipTask(t, a.today); if (next) { a.run(ops, `Skipped. Next: ${shortDate(next, a.today)}`); a.close() } else a.say('This was the last one, so there is nothing to skip to.') }}>Skip this one</button>
        <button className="btn" aria-expanded={moving} onClick={() => setMoving(!moving)}>Move this one</button></div>}
      {moving && <label>New date, for this one only<input type="date" value={t.due ?? ''} onChange={(ev) => { if (ev.target.value) a.run(moveTask(t, ev.target.value), `Moved to ${shortDate(ev.target.value, a.today)}`) }} /></label>}
      <div className="two"><button className="btn" onClick={() => a.open({ kind: 'taskForm', task: t })}>Edit</button><button className="btn d" onClick={() => { a.run(deleteTask(a.rows, t), 'Task deleted'); a.close() }}>Delete</button></div>
    </Dialog>
  )
}

export function TaskForm({ task, start }: { task: Task | null; start?: Partial<Task> }) {
  const a = useApp(), lists = byPlace(a.rows.task_lists)
  const [v, setV] = useState<Task>(() => task ?? {
    id: '', household_id: a.home.id, list_id: lists[0]?.id ?? null, title: '', notes: '', due: null, member_ids: [a.me.id], priority: 'medium', repeat_unit: null, repeat_every: 1, repeat_days: [], repeat_until: null,
    repeat_from: 'due', repeat_anchor: null, event_id: null, event_date: null, done_at: null, done_by: null, ...start,
  })
  const [steps, setSteps] = useState(() => task ? byPlace(a.rows.task_steps.filter((s) => s.task_id === task.id)).map((s) => s.title).join('\n') : '')
  const [draft, setDraft] = useState(() => draftOf(v.workout)), canWork = workoutsReady(a) || !!v.workout
  const [custom, setCustom] = useState(() => startsCustom(v)), [error, setError] = useState('')
  // Workouts start out private, everything else is for everyone.
  const hides = canHide(a), mine = v.member_ids.includes(a.me.id), personal = v.personal ?? (!!draft.kind && mine)
  const times = canTime(a), remind = v.remind_minutes ?? null, [own, setOwn] = useState(() => remind !== null && !usual({ start_time: v.due_time ?? null, travel_minutes: null, remind_minutes: remind }).includes(remind))
  /** A first time brings a reminder 5 minutes ahead. One chosen as a time of day stays there when the task's time changes. */
  function pickTime(t: string | null) {
    if (!t) { setOwn(false); return set({ due_time: null, remind_minutes: null }) }
    const was = own && remind !== null && v.due_time ? remindAt(remind, v.due_time) : null
    set({ due_time: t, ...(!v.due_time ? { remind_minutes: 5 } : was && { remind_minutes: remindMinutes(was.days, was.time, t) }), ...(!v.due && !v.repeat_nth && { due: a.today }) })
  }
  const set = (x: Partial<Task>) => setV((o) => ({ ...o, ...x }))
  const same = !!task && task.due === v.due && task.repeat_unit === v.repeat_unit && task.repeat_every === v.repeat_every && task.repeat_days.join() === v.repeat_days.join() && (task.repeat_nth ?? null) === (v.repeat_nth ?? null)
  // "The 3rd Thursday" can come after the due date that was typed, and is enough without one.
  const from = v.due ?? a.today, first = v.repeat_nth && !same ? nextLanding({ ...v, repeat_every: 1 }, from, addDays(from, -1)) : null
  function save(ev: FormEvent) {
    ev.preventDefault()
    const row = { ...v, title: v.title.trim() } as Task & { created_at?: string; updated_at?: string }
    delete row.created_at; delete row.updated_at
    if (!row.title) return setError('Give the task a name.')
    if (row.repeat_unit && !row.due && !row.repeat_nth) return setError('A repeating task needs a first due date.')
    if (row.repeat_unit && !row.repeat_every) return setError('Choose how often it repeats.')
    if (row.repeat_until && row.due && row.repeat_until < row.due) return setError('The repeating stops before the task is due.')
    const workout = readDraft(draft)
    if (typeof workout === 'string') return setError(workout)
    if (canWork) row.workout = workout; else delete row.workout
    if (hides && personal && !mine) return setError('You wouldn’t be able to see this yourself. Check your name under Who, or let everyone see it.')
    if (hides) row.personal = personal; else delete row.personal
    if (times) { row.due_time = v.due_time ?? null; row.remind_minutes = row.due_time ? remind : null } else { delete row.due_time; delete row.remind_minutes }
    if ((row.remind_minutes ?? 0) < 0) return setError('The reminder is after the task is due. Choose an earlier time.')
    if (row.repeat_nth) row.repeat_from = 'due'
    if (!same) {
      if (row.repeat_nth) { if (!first) return setError('The repeating stops before the first one.'); row.due = first }
      if (row.repeat_unit === 'week' && row.repeat_days.length && !lands(row, row.due!, row.due!)) row.due = addDays(row.due!, Math.min(...row.repeat_days.map((d) => (d - weekday(row.due!) + 7) % 7)))
      row.repeat_anchor = null // the pattern now follows the date chosen here
    }
    const titles = (workout ? '' : steps).split('\n').map((s) => s.trim().slice(0, 200)).filter(Boolean)
    if (task) { const { id, household_id, done_at, done_by, ...edits } = row; a.run([change('tasks', id, edits), ...saveSteps(a.rows, { id, household_id }, titles)], 'Task updated') }
    else { const id = newId(); a.run([put('tasks', { ...row, id }), ...saveSteps(a.rows, { id, household_id: row.household_id }, titles)], 'Task added') }
    a.close()
  }
  const e = a.rows.events.find((x) => x.id === v.event_id)
  const priority = <label>Priority<select value={v.priority} onChange={(ev) => set({ priority: ev.target.value as Task['priority'] })}><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select></label>
  const list = <label>List<select value={v.list_id ?? ''} onChange={(ev) => set({ list_id: ev.target.value || null })}>{!v.list_id && <option value="">No list</option>}{lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
  return (
    <Dialog title={task ? 'Edit task' : 'New task'}>
      <form className="sh" style={{ padding: 0 }} onSubmit={save} noValidate>
        {e && <p className="soft">For {e.title}</p>}
        <label>Task<input value={v.title} maxLength={200} onChange={(ev) => set({ title: ev.target.value })} autoFocus={!task} /></label>
        {canWork && <label>Kind<select value={draft.kind} onChange={(ev) => { setDraft({ ...draft, kind: ev.target.value as typeof draft.kind }); if (!ev.target.value !== !draft.kind) set({ personal: undefined }) }}><option value="">Regular task</option><option value="strength">Strength workout, with sets and reps</option><option value="timed">Timed workout, with commands</option></select></label>}
        {draft.kind && <WorkoutFields d={draft} set={setDraft} />}
        <div className="two"><label>Due<input type="date" value={v.due ?? ''} onChange={(ev) => set(ev.target.value || v.repeat_nth ? { due: ev.target.value || null } : { due: null, due_time: null, remind_minutes: null })} /></label>
          {times ? <TimeField label="Time (optional)" value={v.due_time ?? null} none="Any time" set={pickTime} /> : priority}</div>
        {times && v.due_time && <RemindField v={{ start_time: v.due_time, travel_minutes: null, remind_minutes: remind }} set={(remind_minutes) => set({ remind_minutes })} own={own} setOwn={setOwn} atTime="When it’s due" />}
        <WhoField value={v.member_ids} set={(member_ids) => set({ member_ids })} />
        {hides && <label>Who can see it<select value={personal ? 'some' : 'all'} onChange={(ev) => set({ personal: ev.target.value === 'some' })}><option value="all">Everyone</option><option value="some">{v.member_ids.length > 1 ? 'Only ' + names(a, v.member_ids) : 'Only me'}</option></select></label>}
        {times ? <div className="two">{list}{priority}</div> : list}
        <RepeatField value={v} set={set} custom={custom} setCustom={setCustom} start={from} />
        {first && first !== v.due && <p className="soft sm">The first one will be due {shortDate(first, a.today)}.</p>}
        {v.repeat_unit && !v.repeat_nth && <label>Count from<select value={v.repeat_from} onChange={(ev) => set({ repeat_from: ev.target.value as Task['repeat_from'] })}><option value="due">The due date (like trash day)</option><option value="done">The day it’s finished (like a filter)</option></select></label>}
        {!draft.kind && <label>Steps, one per line<textarea rows={3} value={steps} onChange={(ev) => setSteps(ev.target.value)} /></label>}
        <label>Notes<textarea rows={2} value={v.notes} onChange={(ev) => set({ notes: ev.target.value })} /></label>
        {error && <p role="alert" className="error">{error}</p>}
        <button className="btn p">Save task</button>
      </form>
    </Dialog>
  )
}
