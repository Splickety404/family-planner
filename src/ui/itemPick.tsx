import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { findItems, lately } from '../lib/budget.ts'
import type { Item } from '../lib/types.ts'
import { useApp } from './app.ts'

/** A category box to type in. The list narrows with each letter, and opens with the ones used lately. */
export function ItemPick({ items, value, set, label = 'Category', hideLabel, none, needed }: {
  /** In the order to list them. */ items: Item[]; value: string; set: (id: string) => void; label?: string; hideLabel?: boolean
  /** What leaving it empty is called. */ none: string; /** Marks it while it's empty. */ needed?: boolean
}) {
  const { rows } = useApp(), id = useId(), wrap = useRef<HTMLDivElement>(null), box = useRef<HTMLInputElement>(null), settled = useRef(false)
  const [open, setOpen] = useState(false), [text, setText] = useState(''), [at, setAt] = useState(-1)
  const now = rows.budget_items.find((i) => i.id === value), typed = text.trim() !== ''
  const list = useMemo(() => {
    if (!open) return []
    const group = (i: Item) => rows.budget_groups.find((g) => g.id === i.group_id)?.name ?? ''
    if (typed) return findItems(rows, items, text).map((i) => ({ id: i.id, name: i.name, side: group(i), head: '' }))
    const recent = items.length > 8 ? lately(rows, items) : []
    return [...(value ? [{ id: '', name: none, side: '', head: '' }] : []), ...recent.map((i, n) => ({ id: i.id, name: i.name, side: group(i), head: n ? '' : 'Used lately' })),
      ...items.map((i, n) => ({ id: i.id, name: i.name, side: '', head: n && items[n - 1].group_id === i.group_id ? '' : group(i) }))]
  }, [open, text, typed, items, rows, value, none])
  useEffect(() => {
    if (!open) return
    // Once a phone's keyboard is up, leave room under the box for the list.
    const t = setTimeout(() => wrap.current?.scrollIntoView({ block: innerHeight < 900 ? 'start' : 'nearest', behavior: 'smooth' }), 350)
    return () => clearTimeout(t)
  }, [open])
  useEffect(() => { if (at >= 0) document.getElementById(`${id}-${at}`)?.scrollIntoView({ block: 'nearest' }) }, [at, id])
  const start = () => { settled.current = false; setText(''); setAt(-1); setOpen(true) }
  const choose = (to: string) => { settled.current = true; setOpen(false); setText(''); if (to !== value) set(to); box.current?.blur() }
  function leave() {
    // A whole name typed out counts as choosing it.
    const same = settled.current || !open ? [] : items.filter((i) => i.name.toLowerCase() === text.trim().toLowerCase())
    if (same.length === 1 && same[0].id !== value) set(same[0].id)
    setOpen(false); setText('')
  }
  function key(e: KeyboardEvent) {
    if (!open) { if (e.key === 'ArrowDown') { e.preventDefault(); start() } return }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (list.length) setAt((at + (e.key === 'ArrowDown' ? 1 : at < 0 ? 0 : -1) + list.length) % list.length) }
    else if (e.key === 'Enter') { e.preventDefault(); if (list[at]) choose(list[at].id); else if (!typed) choose(value) }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); choose(value) }
  }
  return <div className={'find' + (open ? ' on' : '')} ref={wrap}>
    <label>{!hideLabel && label}<input ref={box} role="combobox" aria-label={hideLabel ? label : undefined} aria-expanded={open} aria-controls={id} aria-autocomplete="list" aria-activedescendant={open && at >= 0 ? `${id}-${at}` : undefined}
      autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="done" style={needed && !value ? { borderColor: 'var(--blush)' } : undefined}
      placeholder={open ? now?.name ?? 'Type to find one' : none} value={open ? text : now?.name ?? ''} onFocus={start} onClick={() => { if (!open) start() }} onBlur={leave} onKeyDown={key}
      onChange={(e) => { setOpen(true); settled.current = false; setText(e.target.value); setAt(e.target.value.trim() ? 0 : -1) }} /></label>
    {open && <div className="opts" role="listbox" id={id} aria-label={label} onMouseDown={(e) => e.preventDefault()}>
      {list.map((o, n) => <div key={n} role="presentation">{o.head && <p>{o.head}</p>}
        <button type="button" tabIndex={-1} role="option" id={`${id}-${n}`} aria-selected={n === at} onClick={() => choose(o.id)}><span>{o.name}</span>{o.side && <span className="soft sm">{o.side}</span>}</button></div>)}
      {!list.length && <p role="status">No category matches “{text.trim()}”.</p>}</div>}
  </div>
}
