import { useState, type FormEvent } from 'react'
import { changeEvent, deleteEvent, newId, put, type Scope } from '../lib/changes.ts'
import { addDays, daysBetween, describeRepeat, fmt, fmtTime, lands, minusMinutes, nextLanding, weekday } from '../lib/dates.ts'
import type { CalEvent, EventType } from '../lib/types.ts'
import { byPlace, eventColor, eventIcon, names, tint, typeOf, useApp, type Sheet } from './app.ts'
import { daysBefore, describeRemind, remindAt, remindMinutes } from '../../supabase/functions/reminders/when.ts'
import { ColorField, Dialog, RepeatField, startsCustom, SymbolField, TaskRow, TimeField, WhoField } from './bits.tsx'
import { Icon } from './Icon.tsx'

const longDate = (d: string) => fmt(d, { weekday: 'long', month: 'long', day: 'numeric' })

export function EventSheet({ id, date }: { id: string; date: string }) {
  const a = useApp(), e = a.rows.events.find((x) => x.id === id)
  if (!e) return <Dialog title="Event removed"><p>This event was deleted.</p></Dialog>
  const span = daysBetween(e.starts_on, e.ends_on), tasks = a.rows.tasks.filter((t) => t.event_id === id && (!e.repeat_unit || !t.event_date || t.event_date === date))
  const prep = addDays(date, -3)
  if (e.google_link) return (
    <Dialog title={e.title}>
      <div className="ev k" style={tint(eventColor(a, e))}><Icon name="calendar" /><div><b>{longDate(date)}{span > 0 && ` to ${longDate(addDays(date, span))}`}</b>
        <span>{e.start_time ? fmtTime(e.start_time) + (e.end_time ? ' to ' + fmtTime(e.end_time) : '') : 'All day'}</span></div></div>
      {e.location && <p><a href={'https://maps.apple.com/?q=' + encodeURIComponent(e.location)} target="_blank" rel="noreferrer">{e.location}</a></p>}
      {e.notes && <p className="soft" style={{ whiteSpace: 'pre-wrap' }}>{e.notes}</p>}
      <p className="soft">Added in Google Calendar, so it can only be changed there.</p>
      <a className="btn" href={e.google_link} target="_blank" rel="noreferrer">Open in Google Calendar</a>
    </Dialog>
  )
  return (
    <Dialog title={e.title}>
      <div className="ev k" style={tint(eventColor(a, e))}><Icon name={eventIcon(a, e)} /><div><b>{longDate(date)}{span > 0 && ` to ${longDate(addDays(date, span))}`}</b>
        <span>{e.start_time ? fmtTime(e.start_time) + (e.end_time ? ' to ' + fmtTime(e.end_time) : '') : 'All day'}{e.repeat_unit && ', ' + describeRepeat(e, e.starts_on).replace(/^./, (c) => c.toLowerCase())}</span></div></div>
      <p>{typeOf(a, e)?.name ?? 'Event'}, {names(a, e.member_ids)}
        {e.location && <><br /><a href={'https://maps.apple.com/?q=' + encodeURIComponent(e.location)} target="_blank" rel="noreferrer">{e.location}</a></>}
        {e.travel_minutes && <><br />{e.travel_minutes} minutes to get there{e.start_time && `, leave by ${fmtTime(minusMinutes(e.start_time, e.travel_minutes))}`}</>}
        {e.guests && <><br />Guests: {e.guests}</>}
        {e.remind_minutes != null && <><br />Reminder: {describeRemind(e.remind_minutes, !e.start_time, e.travel_minutes, e.start_time).replace(/^./, (c) => c.toLowerCase())}</>}</p>
      {e.notes && <p className="soft" style={{ whiteSpace: 'pre-wrap' }}>{e.notes}</p>}
      <div><h3 style={{ marginBottom: 8 }}>Linked tasks</h3><div className="items">{tasks.map((t) => <TaskRow key={t.id} t={t} showDue />)}{!tasks.length && <p className="soft sm">None yet. Add one to prepare for this event.</p>}</div></div>
      <button className="btn" onClick={() => a.open({ kind: 'taskForm', task: null, start: { event_id: id, event_date: date, due: prep < a.today ? a.today : prep } })}><Icon name="plus" /> Add a linked task</button>
      <div className="two"><button className="btn p" onClick={() => a.open({ kind: 'eventForm', event: e, date })}>Edit</button>
        <button className="btn d" onClick={() => { if (e.repeat_unit) a.open({ kind: 'scope', event: e, date, edited: null }); else { a.run(deleteEvent(a.rows, e, date, 'all'), 'Event deleted'); a.close() } }}>Delete</button></div>
    </Dialog>
  )
}

type Timed = Pick<CalEvent, 'start_time' | 'travel_minutes' | 'remind_minutes'>
export const usual = (v: Timed) => v.start_time ? [0, 5, 10, 15, 30, 60, 120, 1440, ...(v.travel_minutes ? [v.travel_minutes] : [])] : [-480, 360, 1800]
/** `atTime` is what a reminder right at the time is called. */
export function RemindField({ v, set, own, setOwn, atTime }: { v: Timed; set: (m: number | null) => void; own: boolean; setOwn: (o: boolean) => void; atTime?: string }) {
  const m = v.remind_minutes, at = own && m != null ? remindAt(m, v.start_time) : null
  const choices = [...new Set([...usual(v), ...(m != null && !own ? [m] : [])])]
  return <>
    <label>Reminder<select value={own ? 'own' : m ?? ''} onChange={(e) => {
      setOwn(e.target.value === 'own')
      // Starts from the evening before, which always comes ahead of the event.
      set(e.target.value === '' ? null : e.target.value === 'own' ? remindMinutes(1, '18:00', v.start_time) : +e.target.value)
    }}>
      <option value="">No reminder</option>{choices.map((c) => <option key={c} value={c}>{c === 0 && atTime ? atTime : describeRemind(c, !v.start_time, v.travel_minutes, v.start_time)}</option>)}<option value="own">Choose the day and time…</option></select></label>
    {at && <div className="two">
      <label>Remind on<select value={at.days} onChange={(e) => set(remindMinutes(+e.target.value, at.time, v.start_time))}>{[...new Set([0, 1, 2, 3, 7, 14, at.days])].sort((x, y) => x - y).map((n) => <option key={n} value={n}>{daysBefore(n)}</option>)}</select></label>
      <TimeField label="Remind at" value={at.time} set={(t) => t && set(remindMinutes(at.days, t, v.start_time))} />
    </div>}
  </>
}

export function ScopeSheet({ event: e, date, edited }: Extract<Sheet, { kind: 'scope' }>) {
  const a = useApp()
  const go = (s: Scope) => { a.run(edited ? changeEvent(a.rows, e, date, edited, s) : deleteEvent(a.rows, e, date, s), edited ? 'Event updated' : 'Event deleted'); a.close() }
  return <Dialog title={edited ? 'Change repeating event' : 'Delete repeating event'}><p>This event repeats. Which ones should {edited ? 'change' : 'be deleted'}?</p>
    <button className="btn" onClick={() => go('one')}>Only this one</button><button className="btn" onClick={() => go('next')}>This one and later ones</button><button className="btn" onClick={() => go('all')}>Every one</button></Dialog>
}

const blank = (household_id: string, me: string, date: string, type_id: string | null): CalEvent => ({
  id: '', household_id, title: '', starts_on: date, ends_on: date, start_time: '09:00', end_time: '10:00', type_id, member_ids: [me], color: null, icon: null,
  location: '', notes: '', guests: '', travel_minutes: null, repeat_unit: null, repeat_every: 1, repeat_days: [], repeat_until: null, skipped: [], remind_minutes: 30,
})

const birthday = (types: EventType[], id: string | null) => /birthday/i.test(types.find((t) => t.id === id)?.name ?? '')

export function EventForm({ event, date }: { event: CalEvent | null; date: string }) {
  const a = useApp(), types = byPlace(a.rows.event_types)
  const [v, setV] = useState<CalEvent>(() => event ? { ...event, starts_on: date, ends_on: addDays(date, daysBetween(event.starts_on, event.ends_on)) } : blank(a.home.id, a.me.id, date, types[0]?.id ?? null))
  const [custom, setCustom] = useState(() => startsCustom(v)), [error, setError] = useState('')
  const set = (x: Partial<CalEvent>) => setV((o) => ({ ...o, ...x }))
  const [own, setOwn] = useState(() => v.remind_minutes != null && !usual(v).includes(v.remind_minutes))
  /** A reminder at a chosen time of day stays at that time when the event's own time changes. */
  const keep = (start: string | null) => own && v.remind_minutes != null ? { remind_minutes: remindMinutes(remindAt(v.remind_minutes, v.start_time).days, remindAt(v.remind_minutes, v.start_time).time, start) } : {}
  // Birthdays come back every year. Choosing another type takes that away again, unless the repeat was changed by hand.
  const [yearly, setYearly] = useState(false)
  function pickType(type_id: string | null) {
    const was = birthday(types, v.type_id), is = birthday(types, type_id)
    if (is && !was && !v.repeat_unit) { set({ type_id, repeat_unit: 'year', repeat_every: 1, repeat_days: [], repeat_nth: null, repeat_until: null }); setCustom(false); return setYearly(true) }
    if (!is && yearly && v.repeat_unit === 'year' && v.repeat_every === 1 && !v.repeat_nth) set({ type_id, repeat_unit: null, repeat_until: null }); else set({ type_id })
    setYearly(false)
  }
  // "The 2nd Sunday" can come after the start date that was typed.
  const first = v.repeat_nth ? nextLanding({ ...v, repeat_every: 1 }, v.starts_on, addDays(v.starts_on, -1)) : null
  function save(ev: FormEvent) {
    ev.preventDefault()
    const { id, household_id, skipped, ...rest } = v as CalEvent & { updated_at?: string }
    delete rest.created_at; delete rest.updated_at; delete rest.added_by
    const edited = { ...rest, title: v.title.trim(), end_time: v.start_time ? v.end_time || null : null }
    if (!edited.title) return setError('Give the event a title.')
    if (v.ends_on < v.starts_on) return setError('The end date is before the start date.')
    if (v.ends_on === v.starts_on && edited.start_time && edited.end_time && edited.end_time < edited.start_time) return setError('The end time is before the start time. For an overnight event, choose the next day as the end date.')
    if (v.start_time && v.remind_minutes != null && v.remind_minutes < 0) return setError('The reminder is after the event starts. Choose an earlier time.')
    if (v.repeat_unit && !v.repeat_every) return setError('Choose how often it repeats.')
    if (v.repeat_until && v.repeat_until < v.starts_on) return setError('The repeating stops before the event starts.')
    // With chosen weekdays, begin on the first chosen day.
    if (v.repeat_unit === 'week' && v.repeat_days.length && !lands(v, v.starts_on, v.starts_on)) {
      const move = Math.min(...v.repeat_days.map((d) => (d - weekday(v.starts_on) + 7) % 7))
      edited.starts_on = addDays(v.starts_on, move); edited.ends_on = addDays(v.ends_on, move)
    }
    if (v.repeat_nth) {
      if (!first) return setError('The repeating stops before the first one.')
      edited.ends_on = addDays(v.ends_on, daysBetween(v.starts_on, first)); edited.starts_on = first
    }
    if (event?.repeat_unit) return a.open({ kind: 'scope', event, date, edited })
    a.run(event ? changeEvent(a.rows, event, date, edited, 'all') : [put('events', { ...edited, id: newId(), household_id, skipped })], event ? 'Event updated' : 'Event added')
    a.close()
  }
  return (
    <Dialog title={event ? 'Edit event' : 'New event'}>
      <form className="sh" style={{ padding: 0 }} onSubmit={save} noValidate>
        <label>Title<input value={v.title} maxLength={200} onChange={(e) => set({ title: e.target.value })} autoFocus={!event} /></label>
        <label className="cb"><input type="checkbox" checked={!v.start_time} onChange={(e) => set(e.target.checked ? { start_time: null, end_time: null, remind_minutes: v.remind_minutes == null ? null : -480, ...keep(null) } : { start_time: '09:00', end_time: '10:00', remind_minutes: v.remind_minutes == null ? null : 30, ...keep('09:00') })} />All day</label>
        <div className="two">
          <label>Starts<input type="date" required value={v.starts_on} onChange={(e) => e.target.value && set({ starts_on: e.target.value, ends_on: addDays(e.target.value, Math.max(0, daysBetween(v.starts_on, v.ends_on))) })} /></label>
          <label>Ends<input type="date" required min={v.starts_on} value={v.ends_on} onChange={(e) => e.target.value && set({ ends_on: e.target.value })} /></label>
          {v.start_time && <><TimeField label="Start time" value={v.start_time} set={(t) => {
            if (!t) return
            const mins = (x: string) => +x.slice(0, 2) * 60 + +x.slice(3), len = v.end_time ? mins(v.end_time) - mins(v.start_time!) : 0, end = mins(t) + len
            set({ start_time: t, ...keep(t), ...(v.end_time && len > 0 && end < 1440 && { end_time: minusMinutes('00:00', -end) }) })
          }} /><TimeField label="End time" value={v.end_time} none="No end time" set={(end_time) => set({ end_time })} /></>}
        </div>
        <RemindField v={v} set={(remind_minutes) => set({ remind_minutes })} own={own} setOwn={setOwn} />
        <WhoField value={v.member_ids} set={(member_ids) => set({ member_ids })} />
        <label>Type<select value={v.type_id ?? ''} onChange={(e) => pickType(e.target.value || null)}>{!v.type_id && <option value="">No type</option>}{types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
        <RepeatField value={v} set={set} custom={custom} setCustom={setCustom} start={v.starts_on} />
        {first && first !== v.starts_on && <p className="soft sm">The first one will be {longDate(first)}.</p>}
        <ColorField label="Color" value={v.color} set={(color) => set({ color })} auto="Automatic" />
        <SymbolField value={v.icon} set={(icon) => set({ icon })} auto="Match the type" />
        <label>Place<input value={v.location} onChange={(e) => set({ location: e.target.value })} /></label>
        <label>Travel time in minutes<input type="number" inputMode="numeric" min={1} max={1440} value={v.travel_minutes ?? ''} onChange={(e) => set({ travel_minutes: Math.min(1440, Math.max(0, Math.round(+e.target.value))) || null })} /></label>
        <label>Guests<input value={v.guests} placeholder="Names only. No invitations are sent." onChange={(e) => set({ guests: e.target.value })} /></label>
        <label>Notes<textarea rows={3} value={v.notes} onChange={(e) => set({ notes: e.target.value })} /></label>
        {error && <p role="alert" className="error">{error}</p>}
        <button className="btn p">Save event</button>
      </form>
    </Dialog>
  )
}
