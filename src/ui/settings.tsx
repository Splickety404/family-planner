import { useState, type FormEvent } from 'react'
import { del, newId, put, set as change } from '../lib/changes.ts'
import { HOLIDAYS } from '../lib/holidays.ts'
import { byPlace, COLORS, tint, useApp } from './app.ts'
import { ColorField, Dialog, SymbolField } from './bits.tsx'
import { Icon } from './Icon.tsx'

export function LookSheet() {
  const a = useApp()
  return (
    <Dialog title="Colors and symbols">
      {a.people.map((p) => <ColorField key={p.id} label={p.display_name} value={p.color} set={(color) => color && a.run([change('members', p.id, { color })])} />)}
      {a.people.length > 1 && <ColorField label="More than one person" value={a.home.both_color} set={(both_color) => both_color && a.run([change('households', a.home.id, { both_color })])} />}
      <div><h3>Event types</h3>{byPlace(a.rows.event_types).map((t) => (
        <button className="li" key={t.id} onClick={() => a.open({ kind: 'type', id: t.id })}>
          <span className={'ava' + (t.color ? ' k' : '')} style={{ ...(t.color ? tint(t.color) : {}), color: 'var(--c,var(--ink))' }}><Icon name={t.icon} /></span>
          <span className="grow"><b>{t.name}</b><br /><span className="soft sm">{t.color ? COLORS[t.color]?.[0] : 'Matches the person'}</span></span><Icon name="right" />
        </button>))}</div>
      <button className="btn" onClick={() => a.open({ kind: 'type', id: null })}><Icon name="plus" /> New event type</button>
    </Dialog>
  )
}

export function TypeForm({ id }: { id: string | null }) {
  const a = useApp(), t = a.rows.event_types.find((x) => x.id === id)
  const [name, setName] = useState(t?.name ?? ''), [color, setColor] = useState(t?.color ?? null), [icon, setIcon] = useState<string | null>(t?.icon ?? 'star')
  function save(e: FormEvent) {
    e.preventDefault()
    const row = { name: name.trim(), color, icon: icon ?? 'star' }
    if (!row.name) return
    a.run([t ? change('event_types', t.id, row) : put('event_types', { ...row, id: newId(), household_id: a.home.id, position: Math.max(0, ...a.rows.event_types.map((x) => x.position + 1)) })], 'Event type saved')
    a.open({ kind: 'look' })
  }
  const used = t ? a.rows.events.filter((e) => e.type_id === t.id) : []
  return (
    <Dialog title={t ? 'Edit ' + t.name : 'New event type'}><form className="sh" style={{ padding: 0 }} onSubmit={save}>
      <label>Name<input value={name} maxLength={40} required onChange={(e) => setName(e.target.value)} /></label>
      <ColorField label="Color" value={color} set={setColor} auto="Match the person" />
      <SymbolField value={icon} set={setIcon} />
      <button className="btn p">Save type</button>
      {t && <button type="button" className="btn d" onClick={() => { a.run([...used.map((e) => change('events', e.id, { type_id: null })), del('event_types', t.id)], `${t.name} deleted. Its events are kept.`); a.open({ kind: 'look' }) }}>Delete type</button>}
    </form></Dialog>
  )
}

export function PeopleSheet() {
  const a = useApp(), owner = a.me.role === 'owner', [name, setName] = useState('')
  const free = Object.keys(COLORS).find((c) => !a.people.some((p) => p.color === c)) ?? 'stone'
  return (
    <Dialog title="People">
      <div>{a.people.map((p) => (
        <div className="row" key={p.id} style={{ padding: '4px 0' }}>
          <span className="ava k" style={tint(p.color)}>{p.display_name[0]}</span>
          {owner ? <input aria-label={'Name of ' + p.display_name} defaultValue={p.display_name} maxLength={40} onBlur={(e) => { const n = e.target.value.trim(); if (n && n !== p.display_name) a.run([change('members', p.id, { display_name: n })], 'Name changed'); else e.target.value = p.display_name }} />
            : <span className="grow">{p.display_name}</span>}
          <span className="soft sm" style={{ flex: 'none', width: 84 }}>{p.user_id ? 'Signs in' : 'No sign-in'}</span>
        </div>))}</div>
      {owner ? <>
        <p className="soft sm">Add someone to give them events and tasks, such as a child. They won’t need a sign-in.</p>
        <form className="row" onSubmit={(e) => { e.preventDefault(); const n = name.trim(); if (!n) return; a.run([put('members', { id: newId(), household_id: a.home.id, user_id: null, display_name: n, color: free, role: 'helper', created_at: new Date().toISOString() })], n + ' added'); setName('') }}>
          <input aria-label="New person’s name" placeholder="Name" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} /><button className="btn p">Add</button></form>
        <button className="btn" onClick={() => a.open({ kind: 'look' })}><Icon name="palette" /> Choose colors</button>
      </> : <p className="soft sm">Only the household’s owners can add people.</p>}
    </Dialog>
  )
}

export function HolidaySheet() {
  const a = useApp(), on = a.home.holidays
  return <Dialog title="Holidays"><div>{HOLIDAYS.map((h) => <label className="cb" key={h.id}><input type="checkbox" checked={on.includes(h.id)} onChange={(e) => a.run([change('households', a.home.id, { holidays: e.target.checked ? [...on, h.id] : on.filter((x) => x !== h.id) })])} />{h.name}</label>)}</div></Dialog>
}

export function ListsSheet() {
  const a = useApp(), lists = byPlace(a.rows.task_lists), [name, setName] = useState('')
  return (
    <Dialog title="Task lists">
      <div>{lists.map((l, i) => {
        const inside = a.rows.tasks.filter((t) => t.list_id === l.id)
        return <div className="row" key={l.id} style={{ padding: '4px 0' }}><input aria-label={'Name of list ' + l.name} defaultValue={l.name} maxLength={60} onBlur={(e) => { const n = e.target.value.trim(); if (n && n !== l.name) a.run([change('task_lists', l.id, { name: n })], 'List renamed'); else e.target.value = l.name }} />
          {i > 0 && <button className="ib" aria-label={'Delete ' + l.name} onClick={() => a.run([...inside.map((t) => change('tasks', t.id, { list_id: lists[0].id })), del('task_lists', l.id)], `${l.name} deleted${inside.length ? `. Its tasks moved to ${lists[0].name}` : ''}`)}><Icon name="x" /></button>}</div>
      })}</div>
      <form className="row" onSubmit={(e) => { e.preventDefault(); const n = name.trim(); if (!n) return; a.run([put('task_lists', { id: newId(), household_id: a.home.id, name: n, position: Math.max(0, ...lists.map((l) => l.position + 1)) })], n + ' added'); setName('') }}>
        <input aria-label="New list name" placeholder="New list" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /><button className="btn p">Add</button></form>
    </Dialog>
  )
}
