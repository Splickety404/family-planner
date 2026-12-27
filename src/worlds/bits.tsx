import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { PATHS } from '../ui/Icon.tsx'
import { show } from './commands.ts'

const MORE: Record<string, string> = {
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16 16l5 5', gear: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 4.500v5M8 14.500v5', undo: 'M8 5L4 9l4 4M4 9h10a6 6 0 010 12h-3', redo: 'M16 5l4 4-4 4M20 9H10a6 6 0 000 12h3',
  bullets: 'M9 6h11M9 12h11M9 18h11M4.500 6h.01M4.500 12h.01M4.500 18h.01', numbers: 'M10 6h10M10 12h10M10 18h10M4 4l1.500-.500V8M4 13.500c2-1.500 2.500.500 0 4h2.500', quote: 'M5 17V11a4 4 0 014-4M14 17V11a4 4 0 014-4M5 12h4v5H5zM14 12h4v5h-4z',
  spark: 'M12 3l2 7 7 2-7 2-2 7-2-7-7-2 7-2z', entry: 'M5 4h10l4 4v12H5zM15 4v4h4M8.500 13h7M8.500 16.500h5', clear: 'M5 5h12M11 5l-2 14M15 14l5 5M20 14l-5 5', trash: 'M5 7h14M10 4h4M7 7l1 13h8l1-13', keys: 'M3 6h18v12H3zM7 10h.01M11 10h.01M15 10h.01M8 14h8', image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-2 4 4M15.500 9h.01', dots: 'M5 12h.01M12 12h.01M19 12h.01',
}
export const Icon = ({ name }: { name: string }) => <svg className="i" viewBox="0 0 24 24" aria-hidden="true"><path d={MORE[name] ?? PATHS[name as keyof typeof PATHS] ?? ''} /></svg>
export const Key = ({ k }: { k?: string }) => k ? <kbd>{show(k)}</kbd> : null

/** Escape, or Command and period on keyboards with no Escape key. */
export const isEscape = (e: { key: string; metaKey: boolean; code?: string }) => e.key === 'Escape' || e.key === 'Esc' || (e.metaKey && (e.key === '.' || e.code === 'Period'))

export function Dialog({ title, close, wide, bare, children }: { title: string; close: () => void; wide?: boolean; bare?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); d.querySelector<HTMLElement>('[data-first]')?.focus(); return () => d.close() }, [])
  return (
    <dialog ref={ref} aria-label={title} className={(wide ? 'wide ' : '') + (bare ? 'bare' : '')} onCancel={(e) => { e.preventDefault(); close() }}
      onKeyDown={(e) => { if (isEscape(e) && !(e.metaKey && e.shiftKey)) { e.preventDefault(); e.stopPropagation(); close() } }} onPointerDown={(e) => { if (e.target === ref.current) close() }}>
      {!bare && <header><h2>{title}</h2><button className="ib" aria-label="Close" onClick={close}><Icon name="x" /></button></header>}
      <div className="body">{children}</div>
    </dialog>
  )
}

export type Choice = { id: string; label: string; note?: string; keys?: string; icon?: ReactNode; run: () => void }
/** A search box over a list. The cursor stays in the box, so a phone keeps sending it key presses; arrows move the highlight. */
export function Picker({ title, hint, start = '', choices, close, empty = 'Nothing matches.' }: { title: string; hint: string; start?: string; choices: (q: string) => Choice[]; close: () => void; empty?: string }) {
  const [q, setQ] = useState(start), [at, setAt] = useState(0), id = useId(), list = useMemo(() => choices(q.trim()), [q, choices]), on = Math.min(at, list.length - 1), box = useRef<HTMLUListElement>(null)
  useEffect(() => { box.current?.children[on]?.scrollIntoView({ block: 'nearest' }) }, [on])
  const keys = (e: KeyboardEvent) => { const to = listKey(e, on, list.length); if (to !== null) { e.preventDefault(); setAt(to) } else if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); const c = list[on]; if (c) { close(); c.run() } } }
  return (
    <Dialog title={title} close={close} bare>
      <input data-first type="search" role="combobox" aria-expanded aria-label={title} aria-controls={id} aria-activedescendant={list.length ? id + on : undefined} placeholder={hint} value={q} autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} enterKeyHint="go"
        onChange={(e) => { setQ(e.target.value); setAt(0) }} onKeyDown={keys} onFocus={(e) => e.target.select()} />
      <ul ref={box} role="listbox" id={id} aria-label={title}>{list.map((c, i) => (
        <li key={c.id} id={id + i} role="option" aria-selected={i === on} onClick={() => { close(); c.run() }} onMouseMove={() => setAt(i)}>{c.icon}<span className="grow"><b>{c.label}</b>{c.note && <small>{c.note}</small>}</span>{c.keys && <kbd>{c.keys}</kbd>}</li>))}</ul>
      {!list.length && <p className="empty">{empty}</p>}
    </Dialog>
  )
}
/** Where a key moves the highlight in a list, or null if it doesn't. */
export function listKey(e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>, at: number, count: number): number | null {
  if (e.altKey || e.shiftKey) return null
  const k = e.ctrlKey && e.key === 'n' ? 'ArrowDown' : e.ctrlKey && e.key === 'p' ? 'ArrowUp' : e.key
  if (k === 'ArrowDown') return e.metaKey ? count - 1 : Math.min(count - 1, at + 1)
  if (k === 'ArrowUp') return e.metaKey ? 0 : Math.max(0, at - 1)
  if (k === 'PageDown') return Math.min(count - 1, at + 8)
  if (k === 'PageUp') return Math.max(0, at - 8)
  return null
}

export function Thumb({ image, name, type }: { image: string; name: string; type: string }) {
  const first = Array.from(name.replace(/^(the|an?)\s+/i, '').trim())[0] ?? '?', hue = [...type].reduce((n, c) => n + c.charCodeAt(0), 0) % 5
  return image ? <img className="thumb" src={image} alt="" /> : <span className={'thumb t' + hue} aria-hidden="true">{first.toUpperCase()}</span>
}

/** Makes a picture small enough to keep with the entry. */
export async function shrink(file: File, max = 1000): Promise<string | null> {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image(); img.src = url; await img.decode()
    const by = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(img.naturalWidth * by)); c.height = Math.max(1, Math.round(img.naturalHeight * by))
    const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height)
    return c.toDataURL('image/jpeg', 0.82)
  } catch { return null } finally { URL.revokeObjectURL(url) }
}
