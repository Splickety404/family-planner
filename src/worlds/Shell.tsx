import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent as KeyEvent } from 'react'
import { flushSync } from 'react-dom'
import { undo } from 'prosemirror-history'
import { TextSelection, type EditorState } from 'prosemirror-state'
import type { Node } from 'prosemirror-model'
import type { EditorView } from 'prosemirror-view'
import { AskPanel } from './Ask.tsx'
import { Dialog, Icon, isEscape, listKey, Picker, shrink, Thumb, type Choice } from './bits.tsx'
import { apple, byId, COMMANDS, keyFor, KEYS, press, touch, type Does } from './commands.ts'
import { Help, History, LinkForm, Settings, Trash } from './dialogs.tsx'
import { addLink, getMarks, hasMark, isIn, linkAt, makeEditor, replaceDoc, setMarks, unlink, wordAt, type Hooks } from './editor.ts'
import { contentOf, entryIn, parse, plain, plainText, schema } from './schema.ts'
import { countWords, findMentions, findText, type Mention } from './search.ts'
import { isDirty, type Store } from './store.ts'
import { bare, byName, tagsOf, titleCase, type Entry } from './types.ts'

type Sheet = { kind: 'open' | 'menu' | 'help' | 'settings' | 'trash' | 'history' | 'entryLink' | 'newType' } | { kind: 'link'; href: string; needsText: boolean }
type Toast = { text: string; act?: [string, () => void]; key: number }
const M = schema.marks, SIZES = [15, 16, 17, 18, 19, 20, 22, 24, 27, 30]
const small = matchMedia('(max-width: 820px)')
const texts = new Map<string, [content: string, text: string]>()
const textOf = (e: Entry) => { const had = texts.get(e.id); if (had?.[0] === e.content) return had[1]; const t = plainText(e.content); texts.set(e.id, [e.content, t]); return t }

export function Shell({ store, signOut, planner }: { store: Store; signOut: () => void; planner: string }) {
  const snap = useSyncExternalStore(store.subscribe, store.get), all = useMemo(() => snap.docs.map((d) => d.e), [snap.docs]), live = useMemo(() => all.filter((e) => !e.deleted_at).sort(byName), [all])
  const [open, setOpen] = useState<string | null>(null), [pane, setPane] = useState<'list' | 'entry'>('list'), [sheet, setSheet] = useState<Sheet | null>(null), [toast, setToast] = useState<Toast | null>(null)
  const [query, setQuery] = useState(''), [types, setTypes] = useState<string[]>([]), [tags, setTags] = useState<string[]>([]), [at, setAt] = useState(-1)
  const [asking, setAsking] = useState<{ inArticle: boolean } | null>(null), [finding, setFinding] = useState<{ replace: boolean; n: number; q?: string } | null>(null), [mentions, setMentions] = useState<Mention[]>([])
  const [active, setActive] = useState(''), [words, setWords] = useState(''), [tick, setTick] = useState(0), [draftDoc, setDraftDoc] = useState<Node | null>(null)
  const [hard, setHard] = useState(false), [bar, setBar] = useState<boolean | null>(null), [size, setSizeNow] = useState(() => +(localStorage.getItem('worlds.size') ?? 0) || 18)
  const view = useRef<EditorView | null>(null), states = useRef(new Map<string, EditorState>()), last = useRef({ raw: '', html: '' }), timer = useRef<ReturnType<typeof setTimeout>>(undefined), past = useRef<{ list: string[]; at: number }>({ list: [], at: -1 })
  const search = useRef<HTMLInputElement>(null), title = useRef<HTMLInputElement>(null), tagBox = useRef<HTMLInputElement>(null), rows = useRef<HTMLUListElement>(null), picture = useRef<HTMLInputElement>(null), toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const doc = open ? snap.docs.find((d) => d.e.id === open) : undefined, entry = doc && !doc.e.deleted_at ? doc.e : undefined

  const say = useCallback((text: string, act?: Toast['act']) => { clearTimeout(toastTimer.current); setToast({ text, act, key: Date.now() }); toastTimer.current = setTimeout(() => setToast(null), act ? 7000 : 3500) }, [])
  useEffect(() => { store.say = say }, [store, say])

  // ---- the list ----
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    const fits = live.filter((e) => (!types.length || types.includes(e.type)) && tags.every((t) => tagsOf(e).includes(t)))
    if (!q) return fits.map((e) => ({ e, found: '' }))
    const names = fits.filter((e) => (e.name + '\n' + e.tags).toLowerCase().includes(q)), rest = fits.filter((e) => !names.includes(e))
    return [...names.map((e) => ({ e, found: '' })), ...rest.flatMap((e) => { const t = textOf(e), i = t.toLowerCase().indexOf(q); return i < 0 ? [] : [{ e, found: (i > 30 ? '…' : '') + t.slice(Math.max(0, i - 30), i + 60).replace(/\s+/g, ' ') }] })]
  }, [live, query, types, tags])
  const allTags = useMemo(() => [...new Set(live.flatMap(tagsOf))].sort((a, b) => a.localeCompare(b)), [live]), allTypes = useMemo(() => [...new Set([...snap.world.types, ...live.map((e) => e.type)])].filter(Boolean), [snap.world.types, live])
  useEffect(() => { setTags((was) => was.every((t) => allTags.includes(t)) ? was : was.filter((t) => allTags.includes(t))) }, [allTags])
  useEffect(() => { rows.current?.querySelector('.on, .open')?.scrollIntoView({ block: 'nearest' }) }, [at, open])

  // ---- the article ----
  const capture = useCallback(() => {
    clearTimeout(timer.current)
    const v = view.current, id = v?.dom.dataset.entry
    if (!v || !id) return
    const html = contentOf(v.state.doc)
    if (html === last.current.html) return
    last.current = { raw: html, html }
    store.edit(id, { content: html })
  }, [store])
  useEffect(() => { store.capture = capture; return () => { store.capture = () => {} } }, [store, capture])

  const now = useRef({ all, asking, shown, open, entry, finding, sheet })
  now.current = { all, asking, shown, open, entry, finding, sheet }
  const look = useCallback(() => { // after typing pauses: save, count, and look for mentions
    capture()
    const v = view.current, { entry, all, asking } = now.current
    if (!v || !entry) return
    setTick((n) => n + 1)
    const found = asking ? [] : findMentions(v.state.doc, all, entry.id, entry.skip_links)
    setMarks(v, { mentions: found }); setMentions(found)
  }, [capture])

  const does = useRef<Does>(null!), follow = useRef<(href: string) => void>(() => {})
  const hooks = useRef<Hooks>({
    changed: () => { clearTimeout(timer.current); timer.current = setTimeout(() => lookRef.current(), 450) },
    moved: (v) => {
      const s = v.state
      setActive([hasMark(s, M.strong) && 'bold', hasMark(s, M.em) && 'italic', hasMark(s, M.underline) && 'underline', hasMark(s, M.strike) && 'strike', hasMark(s, M.link) && 'link', isIn(s, 'heading', 2) && 'h2', isIn(s, 'heading', 3) && 'h3', isIn(s, 'bullet_list') && 'bullets', isIn(s, 'ordered_list') && 'numbers', isIn(s, 'blockquote') && 'quote'].filter(Boolean).join(' '))
      const n = s.selection.empty ? 0 : countWords(s.doc.textBetween(s.selection.from, s.selection.to, ' '))
      setWords(n ? `${n.toLocaleString()} selected` : '')
    },
    follow: (href) => follow.current(href), above: () => title.current?.focus(), brackets: () => does.current.linkEntry(), image: (f) => shrink(f), locked: () => !!now.current.asking,
  })
  const lookRef = useRef(look); lookRef.current = look

  const place = useCallback((el: HTMLDivElement | null) => {
    if (!el) return
    const id = el.dataset.id!, e = store.doc(id)!.e, start = parse(e.content), v = makeEditor(el, start, hooks.current), kept = states.current.get(id)
    if (kept?.doc.eq(start)) v.updateState(kept) // keeps this entry's cursor and Undo from earlier
    v.dom.dataset.entry = id
    last.current = { raw: e.content, html: contentOf(start) }; view.current = v
    lookRef.current(); hooks.current.moved(v)
    return () => { capture(); states.current.set(id, v.state); v.destroy(); if (view.current === v) view.current = null }
  }, [store, capture])
  useEffect(() => { // a newer copy came in from another device
    const v = view.current
    if (!entry || !v || v.dom.dataset.entry !== entry.id || entry.content === last.current.raw) return
    const d = parse(entry.content); last.current = { raw: entry.content, html: contentOf(d) }; replaceDoc(v, d); lookRef.current()
  }, [entry])
  useLayoutEffect(() => { view.current?.setProps({}) }, [asking])
  useEffect(() => { if (view.current && !asking) lookRef.current() }, [asking])

  // ---- going places ----
  const go = useCallback((id: string, focus: 'text' | 'title' | null, keep = true) => {
    const was = now.current.open
    capture()
    flushSync(() => { setAsking(null); setFinding(null); setOpen(id); setPane('entry') }) // now, so the cursor can be placed while the phone still allows it
    if (was && was !== id) store.tidy(was)
    if (keep && was !== id) { const p = past.current; p.list = [...p.list.slice(0, p.at + 1), id].slice(-50); p.at = p.list.length - 1 }
    if (focus === 'title') title.current?.focus(); else if (focus === 'text') view.current?.focus()
  }, [store, capture])
  const wantsCursor = () => hard || !touch ? 'text' as const : null // on a phone with no keyboard attached, don't cover the page just to read
  const create = (type = types[0] ?? snap.world.types[0]) => { setQuery(''); go(store.create({ type }), 'title') }
  const showList = () => { capture(); flushSync(() => { setPane('list'); setAt(shown.findIndex((x) => x.e.id === open)) }); if (hard || !touch) { search.current?.focus(); search.current?.select() } else (document.activeElement as HTMLElement | null)?.blur() }
  const remove = () => { if (!entry) return; const { id, name } = entry; capture(); if (doc && !doc.rev && !isDirty(doc)) store.tidy(id); else { store.edit(id, { deleted_at: new Date().toISOString() }); say(`Moved “${name || 'Untitled'}” to the trash`, ['Undo', () => { store.edit(id, { deleted_at: null }); go(id, null) }]) } setOpen(null); setAsking(null); showList() }
  follow.current = (href) => {
    const id = entryIn(href)
    if (!id) return void window.open(href, '_blank', 'noopener')
    const e = store.doc(id)?.e
    if (!e || e.deleted_at) say(e ? 'That entry is in the trash' : 'That entry no longer exists'); else go(id, wantsCursor())
  }

  // ---- links ----
  /** Remembers what to link while a dialog is open. The place moves along if the text changes. */
  const hold = () => { const v = view.current!, s = v.state.selection, w = s.empty ? linkAt(v.state) : { from: s.from, to: s.to }; setMarks(v, { target: w ?? { from: s.from, to: s.from } }); return w }
  const linkTo = (href: string, name: string, titleText: string | null = null) => {
    const v = view.current, t = v && getMarks(v).target
    if (!v || !t) return
    const tr = v.state.tr, to = t.to > t.from ? t.to : t.from + name.length
    if (t.to <= t.from) tr.insertText(name, t.from)
    addLink(tr, { from: t.from, to }, href, titleText).setSelection(TextSelection.create(tr.doc, to)).setStoredMarks([]).scrollIntoView()
    v.dispatch(tr); v.focus(); lookRef.current()
  }
  const linkMentions = (list: Mention[]) => { const v = view.current; if (!v || !list.length) return; const tr = v.state.tr; for (const m of getMarks(v).mentions as Mention[]) if (list.some((x) => x.id === m.id)) addLink(tr, m, '#entry:' + m.id, m.name); v.dispatch(tr); lookRef.current() }
  const closeSheet = useCallback(() => {
    flushSync(() => setSheet(null)) // the dialog has to be gone before anything behind it can take the cursor
    const v = view.current
    if (v && getMarks(v).target && !now.current.asking) setTimeout(() => { if (view.current === v && !now.current.sheet && !now.current.asking) setMarks(v, { target: null }) })
    if (hardRef.current || !touch) { if (v && paneRef.current === 'entry') v.focus(); else search.current?.focus() }
  }, [])
  const hardRef = useRef(hard); hardRef.current = hard

  const setSize = (by: 1 | -1 | 0) => { const i = SIZES.indexOf(size), n = by ? SIZES[Math.max(0, Math.min(SIZES.length - 1, (i < 0 ? 3 : i) + by))] : 18; setSizeNow(n); localStorage.setItem('worlds.size', String(n)) }
  const barOn = bar ?? !(hard && small.matches)
  does.current = {
    view: () => view.current,
    save: () => { void store.flush(true).then((ok) => say(ok ? 'All changes saved' : 'Saved on this device. It will reach your account when you’re back online.')) },
    newEntry: () => create(), quickOpen: () => setSheet({ kind: 'open' }), menu: () => setSheet({ kind: 'menu' }), help: () => setSheet({ kind: 'help' }), settings: () => setSheet({ kind: 'settings' }),
    showList, searchAll: () => { flushSync(() => setPane('list')); search.current?.focus(); search.current?.select() },
    title: () => { title.current?.focus(); title.current?.select() }, details: () => tagBox.current?.focus(),
    next: (by) => { const i = shown.findIndex((x) => x.e.id === open), to = shown[i < 0 ? 0 : i + by]; if (to) go(to.e.id, 'text') },
    back: (by) => { const p = past.current; let i = p.at + by; while (p.list[i] && (!store.doc(p.list[i]) || store.doc(p.list[i])!.e.deleted_at)) i += by; if (p.list[i]) { p.at = i; go(p.list[i], 'text', false) } },
    find: (replace) => { const v = view.current; if (!v) return; const s = v.state.selection, q = s.empty ? undefined : v.state.doc.textBetween(s.from, s.to, ' '); flushSync(() => { setAsking(null); setFinding((f) => ({ replace: replace || !!f?.replace, n: (f?.n ?? 0) + 1, q: q && q.length < 100 ? q : f?.q })) }); document.querySelector<HTMLInputElement>('.find input')?.focus() },
    findNext: (by) => { if (!finding) return does.current.find(false); stepFind(by) },
    findSelection: () => { const v = view.current!, w = v.state.selection.empty ? wordAt(v.state) : v.state.selection; if (w) setFinding((f) => ({ replace: !!f?.replace, n: (f?.n ?? 0) + 1, q: v.state.doc.textBetween(w.from, w.to, ' ') })) },
    link: () => { const v = view.current!, l = linkAt(v.state); if (l && entryIn(l.href)) return does.current.linkEntry(); const w = hold(); setSheet({ kind: 'link', href: l?.href ?? '', needsText: !w }) },
    linkEntry: () => { hold(); setSheet({ kind: 'entryLink' }) },
    openLink: () => { const l = view.current && linkAt(view.current.state); if (l) follow.current(l.href); else say('The cursor isn’t on a link'); return true },
    linkAll: () => linkMentions(mentions), claude: () => { const v = view.current; if (!v) return; if (asking) { document.querySelector<HTMLElement>('.ask textarea,.ask input')?.focus(); return } capture(); const used = v.hasFocus() || !v.state.selection.empty || v.state.selection.from > 1; setFinding(null); setAsking({ inArticle: used }) },
    history: () => setSheet({ kind: 'history' }), trash: remove, image: () => picture.current?.click(), print: () => window.print(), size: setSize, toolbar: () => setBar(!barOn),
    count: () => { const v = view.current; if (!v) return; const t = plain(v.state.doc), s = v.state.selection, n = countWords(t); say(`${n.toLocaleString()} ${n === 1 ? 'word' : 'words'}, ${t.length.toLocaleString()} characters, about ${Math.max(1, Math.round(n / 230))} min to read${s.empty ? '' : `. ${countWords(v.state.doc.textBetween(s.from, s.to, ' ')).toLocaleString()} words selected`}`) },
    pastePlain: () => { const v = view.current; if (!v) return; navigator.clipboard?.readText().then((t) => { if (t) v.pasteText(t) }, () => say('The phone didn’t allow pasting. Try the Paste button.')) },
  }
  const stepFind = (by: 1 | -1) => { const v = view.current; if (!v) return; const m = getMarks(v); if (!m.find.length) return; const n = (m.at + by + m.find.length) % m.find.length, f = m.find[n]; setMarks(v, { at: n }); v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, f.from, f.to)).scrollIntoView()); setTick((x) => x + 1) }

  // ---- the keyboard ----
  const hardware = useRef(() => {}); hardware.current = () => { if (touch && !hard) setHard(true) }
  const closeAsk = () => { flushSync(() => setAsking(null)); if (hardRef.current || !touch) view.current?.focus() }
  const escape = useRef(() => {}); escape.current = () => {
    if (finding) { setFinding(null); if (view.current) setMarks(view.current, { find: [], at: -1 }); view.current?.focus() }
    else if (asking) closeAsk()
    else if (pane === 'list' && query) setQuery('')
    else if (pane === 'list' && small.matches) { if (entry) go(entry.id, 'text') }
    else if (document.activeElement === search.current) { if (entry) view.current?.focus() }
    else showList()
  }
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.isComposing || e.defaultPrevented) return
      // An on-screen keyboard never sends these, so a real one is attached.
      if (e.metaKey || e.ctrlKey || e.altKey || /^(Arrow|Tab|Esc|Page|Home|End|F\d)/.test(e.key)) hardware.current()
      if (now.current.sheet) return // the dialog has the keyboard
      if (isEscape(e) && !e.shiftKey && !e.altKey) { if ((e.target as HTMLElement).closest?.('.ask')) return /* it stops a running answer first */; e.preventDefault(); e.stopPropagation(); return escape.current() }
      const c = KEYS.get(press(e)), inText = !!view.current?.hasFocus()
      if (c) {
        if (c.needs === 'text' && !inText) { if (!(e.target as HTMLElement).closest?.('input,textarea') && now.current.entry) e.preventDefault(); return }
        if (c.id === 'plain' && !(apple && !/Chrome\//.test(navigator.userAgent))) return // other browsers paste plain text themselves
        if (now.current.asking && c.needs === 'text') return
        e.preventDefault(); e.stopPropagation()
        if (c.needs && !now.current.entry) return
        c.run(does.current)
      } else if (e.target === document.body && !e.metaKey && !e.ctrlKey && !e.altKey) {
        // Nothing has the cursor, such as after a tap elsewhere: arrows go to the list, and Enter back to the writing.
        if (/^Arrow(Up|Down)$/.test(e.key) && paneRef.current === 'list') { e.preventDefault(); search.current?.focus(); setAt((n) => Math.max(0, n)) }
        else if (/^(Enter|Arrow|Tab)/.test(e.key) && view.current && paneRef.current === 'entry') { e.preventDefault(); view.current.focus() }
      }
    }
    document.addEventListener('keydown', down, true)
    return () => document.removeEventListener('keydown', down, true)
  }, [])
  const paneRef = useRef(pane); paneRef.current = pane
  useEffect(() => { // fits the app to the space above an on-screen keyboard, which phones otherwise lay over it
    const vv = window.visualViewport, root = document.documentElement
    if (!vv || !touch) return
    let tallest = vv.height
    const fit = () => { tallest = Math.max(tallest, vv.height); if (vv.scale > 1.01) return; root.style.setProperty('--h', vv.height + 'px'); root.style.setProperty('--top', vv.offsetTop + 'px'); if (tallest - vv.height > 180) setHard(false) }
    const turn = () => { tallest = 0; setTimeout(fit, 300) }
    fit(); vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit); addEventListener('orientationchange', turn)
    return () => { vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit); removeEventListener('orientationchange', turn) }
  }, [])

  const listKeys = (e: KeyEvent) => {
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); const x = shown[at] ?? (query ? shown[0] : undefined); if (x) go(x.e.id, 'text'); return }
    const to = listKey(e, at, shown.length); if (to !== null) { e.preventDefault(); setAt(to) }
  }
  const total = useMemo(() => view.current ? countWords(plain(view.current.state.doc)) : 0, [tick, open])
  const back = useMemo(() => entry ? live.filter((e) => e.id !== entry.id && e.content.includes('#entry:' + entry.id)) : [], [live, entry])
  const state = !doc ? '' : doc.failed ? 'Not saved online' : !isDirty(doc) ? (doc.rev ? 'Saved' : '') : !snap.online ? 'Saved on this device' : snap.saving ? 'Saving…' : 'Editing…'
  const canUndoDraft = draftDoc && view.current?.state.doc === draftDoc

  // ---- dialogs ----
  const openChoices = useCallback((q: string): Choice[] => {
    const l = q.toLowerCase(), hit = live.filter((e) => !l || (e.name + ' ' + e.tags).toLowerCase().includes(l)).sort((a, b) => +!bare(a.name).toLowerCase().startsWith(l) - +!bare(b.name).toLowerCase().startsWith(l))
    return [...hit.slice(0, 60).map((e) => ({ id: e.id, label: e.name || 'Untitled', note: titleCase(e.type), icon: <Thumb image={e.image} name={e.name} type={e.type} />, run: () => go(e.id, 'text') })),
      ...(q && !live.some((e) => e.name.toLowerCase() === l) ? snap.world.types.map((t) => ({ id: 'new-' + t, label: `New ${t}: ${q}`, icon: <Icon name="plus" />, run: () => go(store.create({ type: t, name: q }), 'text') })) : [])]
  }, [live, snap.world.types, go, store])
  const commandChoices = useCallback((q: string): Choice[] => {
    const l = q.toLowerCase().split(/\s+/), has = !!now.current.entry
    return COMMANDS.filter((c) => c.id !== 'menu' && (!c.needs || has) && l.every((w) => (c.name + ' ' + c.group).toLowerCase().includes(w))).map((c) => ({ id: c.id, label: c.name, keys: c.keys?.[0] && keyFor(c.id), run: () => { if (c.needs === 'text') view.current?.focus(); c.run(does.current) } }))
  }, [])
  const linkChoices = useCallback((q: string): Choice[] => {
    const l = q.toLowerCase(), hit = live.filter((e) => e.id !== open && (!l || e.name.toLowerCase().includes(l) || l.includes(bare(e.name).toLowerCase()) && bare(e.name).length > 2)).sort((a, b) => +(b.name.toLowerCase() === l) - +(a.name.toLowerCase() === l))
    return [...hit.slice(0, 60).map((e) => ({ id: e.id, label: e.name || 'Untitled', note: titleCase(e.type), icon: <Thumb image={e.image} name={e.name} type={e.type} />, run: () => linkTo('#entry:' + e.id, e.name, e.name) })),
      ...(q ? snap.world.types.map((t) => ({ id: 'new-' + t, label: `Create ${t}: ${q}`, note: live.some((e) => e.name.toLowerCase() === l) ? 'An entry with this name already exists' : 'And link to it', icon: <Icon name="plus" />, run: () => { const id = store.create({ type: t, name: q }); linkTo('#entry:' + id, q, q); say(`Created and linked ${q}`) } })) : [])]
  }, [live, open, snap.world.types, store])
  const heldText = () => { const v = view.current, t = v && getMarks(v).target; return v && t && t.to > t.from ? v.state.doc.textBetween(t.from, t.to, ' ').trim() : '' }

  const Tool = ({ id, children, name }: { id: string; children: React.ReactNode; name?: string }) => { const c = byId(id), k = keyFor(id); return <button className="tool" aria-label={c.name} aria-pressed={active.split(' ').includes(name ?? id)} title={c.name + (k ? ` (${k})` : '')} disabled={!!asking} onMouseDown={(e) => e.preventDefault()} onClick={() => { if (!view.current?.hasFocus()) view.current?.focus(); c.run(does.current) }}>{children}</button> }
  const toggle = (set: typeof setTags, t: string) => set((was) => was.includes(t) ? was.filter((x) => x !== t) : [...was, t])
  const chips = (label: string, list: string[], on: string[], set: typeof setTags) => list.length > 1 || on.length ? <div className="chips" role="group" aria-label={label}>{list.map((t) => <button key={t} className="chip" aria-pressed={on.includes(t)} onClick={() => toggle(set, t)}>{label === 'Types' ? titleCase(t) : t}</button>)}{on.length > 0 && <button className="chip clear" onClick={() => set([])}>Clear</button>}</div> : null

  return (
    <div className={`app ${pane} ${hard ? 'hard' : ''}`} style={{ '--size': size + 'px' } as React.CSSProperties}>
      <aside aria-label="Entries">
        <header><h1>{snap.world.name || 'World Builder'}</h1><button className="ib" aria-label="World and settings" title={`World and settings (${keyFor('settings')})`} onClick={() => setSheet({ kind: 'settings' })}><Icon name="gear" /></button></header>
        <div className="search"><Icon name="search" /><input ref={search} type="search" role="combobox" aria-expanded aria-controls="entries" aria-label="Search entries" aria-activedescendant={shown[at] ? 'e-' + shown[at].e.id : undefined} placeholder="Search everything" value={query} autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} enterKeyHint="go" onChange={(e) => { setQuery(e.target.value); setAt(e.target.value ? 0 : -1) }} onKeyDown={listKeys} onBlur={() => setAt(-1)} /></div>
        {chips('Types', allTypes, types, setTypes)}{chips('Tags', allTags, tags, setTags)}
        <ul id="entries" ref={rows} role="listbox" aria-label="Entries">
          {shown.map(({ e, found }, i) => <li key={e.id} id={'e-' + e.id} role="option" aria-selected={e.id === open} className={(i === at ? 'on ' : '') + (e.id === open ? 'open' : '')} onMouseDown={(ev) => ev.preventDefault()} onClick={() => go(e.id, wantsCursor())}><Thumb image={e.image} name={e.name} type={e.type} /><span className="grow"><b>{e.name || 'Untitled'}</b><small>{found || titleCase(e.type)}</small></span></li>)}
        </ul>
        {!shown.length && <p className="empty">{live.length ? 'No entries match.' : snap.state === 'ready' ? 'No entries yet. Start with a person or a place.' : 'Opening…'}</p>}
        <footer><div className="chips" role="group" aria-label="New entry">{snap.world.types.map((t) => <button key={t} className="chip new" onClick={() => create(t)}><Icon name="plus" />{titleCase(t)}</button>)}<button className="chip" aria-label="Add a type of entry" onClick={() => setSheet({ kind: 'newType' })}>New type</button></div>
          <p className="soft" role="status">{!snap.stored ? 'This browser isn’t keeping a copy, so stay online.' : !snap.online ? `Offline. ${snap.waiting ? `${snap.waiting} waiting to save.` : 'Showing the copy on this device.'}` : snap.failed ? <>Some entries aren’t saved online. <button className="text" onClick={() => does.current.save()}>Try again</button></> : snap.waiting || snap.saving ? 'Saving…' : snap.synced ? 'All changes saved' : ''}</p></footer>
      </aside>

      <main>
        {!entry ? <div className="blank"><p>Choose an entry, or start a new one.</p><button className="btn p" onClick={() => create()}>New entry <kbd>{keyFor('new')}</kbd></button><button className="btn" onClick={() => setSheet({ kind: 'help' })}>Keyboard shortcuts <kbd>{keyFor('help')}</kbd></button></div> : <>
          <header className="bar">
            <button className="ib only-small" aria-label="Back to entries" onClick={showList}><Icon name="left" /></button>
            <span className="state grow" role="status">{state}</span><span className="soft count">{words || `${total.toLocaleString()} ${total === 1 ? 'word' : 'words'}`}</span>
            {hard && <button className="ib only-small" aria-label="Formatting bar" aria-pressed={barOn} onMouseDown={(e) => e.preventDefault()} onClick={() => setBar(!barOn)}><b>Aa</b></button>}
            <button className="ib" aria-label="Ask Claude" title={`Ask Claude (${keyFor('claude')})`} aria-pressed={!!asking} onMouseDown={(e) => e.preventDefault()} onClick={() => asking ? closeAsk() : does.current.claude()}><Icon name="spark" /></button>
            <button className="ib" aria-label="All commands" title={`All commands (${keyFor('menu')})`} onMouseDown={(e) => e.preventDefault()} onClick={() => setSheet({ kind: 'menu' })}><Icon name="dots" /></button>
          </header>
          {finding && <FindBar key="find" view={view} ask={finding} tick={tick} step={stepFind} close={() => escape.current()} changed={() => lookRef.current()} />}
          <div className="scroll" onMouseDown={(e) => { if (e.target === e.currentTarget && !asking) { e.preventDefault(); view.current?.focus() } }}>
            <div className="page">
              <div className="head">
                <NameField key={entry.id} box={title} name={entry.name} save={(name) => store.edit(entry.id, { name })} down={() => view.current?.focus()} />
                {entry.image && <img className="portrait" src={entry.image} alt="" />}
                <div className="about">
                  <label>Type<select value={entry.type} onChange={(e) => { if (e.target.value === '\n') setSheet({ kind: 'newType' }); else store.edit(entry.id, { type: e.target.value }) }}>{[...new Set([...snap.world.types, entry.type])].map((t) => <option key={t} value={t}>{titleCase(t)}</option>)}<option value={'\n'}>New type…</option></select></label>
                  <label className="grow">Tags<TagField key={entry.id} box={tagBox} tags={entry.tags} save={(tags) => store.edit(entry.id, { tags })} down={() => view.current?.focus()} /></label>
                  <label className="btn file" title="Main picture"><Icon name="image" />{entry.image ? 'Replace' : 'Picture'}<input type="file" accept="image/*" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; const image = await shrink(f); if (image) store.edit(entry.id, { image }); else say('That picture couldn’t be opened') }} /></label>
                  {entry.image && <button className="ib" aria-label="Remove picture" onClick={() => { const image = entry.image; store.edit(entry.id, { image: '' }); say('Picture removed', ['Undo', () => store.edit(entry.id, { image })]) }}><Icon name="x" /></button>}
                </div>
              </div>
              <div key={entry.id} data-id={entry.id} ref={place} className={'editor' + (asking ? ' locked' : '')} />
              {back.length > 0 && <section className="back"><h2>Mentioned in</h2>{back.map((e) => <button key={e.id} className="chip" onClick={() => go(e.id, wantsCursor())}>{e.name || 'Untitled'}</button>)}</section>}
            </div>
          </div>
          {canUndoDraft && <div className="strip"><span className="grow">Claude’s draft is in place.</span><button className="btn" onClick={() => { const v = view.current!; undo(v.state, v.dispatch); setDraftDoc(null); v.focus() }}>Undo Claude’s edit</button></div>}
          {!asking && !finding && mentions.length > 0 && <div className="strip" role="group" aria-label="Suggested links"><span className="soft">Link</span><div className="chips">{mentions.slice(0, 8).map((m) => <span key={m.id} className="pair"><button className="chip" onMouseDown={(e) => e.preventDefault()} onClick={() => linkMentions([m])}>{m.name}</button><button className="chip" aria-label={`Don’t suggest ${m.name} here`} onMouseDown={(e) => e.preventDefault()} onClick={() => { store.edit(entry.id, { skip_links: [...entry.skip_links, m.id] }); setTimeout(() => lookRef.current()) }}><Icon name="x" /></button></span>)}</div>{mentions.length > 1 && <button className="btn" title={keyFor('linkAll')} onMouseDown={(e) => e.preventDefault()} onClick={() => linkMentions(mentions)}>Link all {mentions.length}</button>}</div>}
          {asking && view.current && <AskPanel key={entry.id} view={view.current} inArticle={asking.inArticle} world={snap.world} entries={all} self={entry} close={closeAsk} used={() => { setDraftDoc(view.current!.state.doc); lookRef.current(); say('Draft added') }} />}
          {barOn && !asking && <div className="tools" role="toolbar" aria-label="Formatting">
            <Tool id="bold"><b>B</b></Tool><Tool id="italic"><i>I</i></Tool><Tool id="underline"><u>U</u></Tool><Tool id="strike"><s>S</s></Tool><Tool id="h2"><b>H</b></Tool><Tool id="h3"><small><b>H</b></small></Tool>
            <Tool id="bullets"><Icon name="bullets" /></Tool><Tool id="numbers"><Icon name="numbers" /></Tool><Tool id="quote"><Icon name="quote" /></Tool><Tool id="linkEntry" name=" "><Icon name="entry" /></Tool><Tool id="link"><Icon name="link" /></Tool><Tool id="unlink"><s><Icon name="link" /></s></Tool><Tool id="clear"><Icon name="clear" /></Tool><Tool id="undo"><Icon name="undo" /></Tool><Tool id="redo"><Icon name="redo" /></Tool>
          </div>}
        </>}
      </main>

      <input ref={picture} type="file" accept="image/*" hidden onChange={async (e) => { const f = e.target.files?.[0], v = view.current; e.target.value = ''; const src = f && await shrink(f); if (src && v && !v.isDestroyed) { v.dispatch(v.state.tr.replaceSelectionWith(schema.nodes.image.create({ src })).scrollIntoView()); v.focus() } }} />
      {sheet?.kind === 'open' && <Picker title="Open an entry" hint="Type a name, or a new one" choices={openChoices} close={closeSheet} empty="No entries yet. Type a name to make one." />}
      {sheet?.kind === 'menu' && <Picker title="All commands" hint="What would you like to do?" choices={commandChoices} close={closeSheet} />}
      {sheet?.kind === 'entryLink' && <Picker title="Link to an entry" hint="Type a name" start={heldText()} choices={linkChoices} close={closeSheet} empty="Type a name to link to it." />}
      {sheet?.kind === 'link' && <LinkForm href={sheet.href} needsText={sheet.needsText} close={closeSheet} save={(href, text) => linkTo(href, text)} remove={sheet.href ? () => { const v = view.current!; unlink(v.state, v.dispatch); v.focus() } : undefined} />}
      {sheet?.kind === 'help' && <Help close={closeSheet} />}
      {sheet?.kind === 'history' && entry && <History entry={entry} store={store} close={closeSheet} restore={(html) => { replaceDoc(view.current!, parse(html), true); lookRef.current(); say('Earlier version restored') }} />}
      {sheet?.kind === 'trash' && <Trash entries={all.filter((e) => e.deleted_at)} store={store} close={closeSheet} say={say} />}
      {sheet?.kind === 'settings' && <Settings store={store} close={closeSheet} say={say} open={(kind) => setSheet({ kind })} size={size} setSize={setSize} signOut={signOut} planner={planner} />}
      {sheet?.kind === 'newType' && <Dialog title="New type of entry" close={closeSheet}><form onSubmit={(e) => { e.preventDefault(); const t = String(new FormData(e.currentTarget).get('type')).trim().toLowerCase(); if (!t) return; if (!snap.world.types.includes(t)) store.editWorld({ types: [...snap.world.types, t] }); if (entry && pane === 'entry') store.edit(entry.id, { type: t }); closeSheet() }}><label>Name<input data-first name="type" maxLength={60} placeholder="Faction, item, event" enterKeyHint="done" /></label><button className="btn p">Add type</button></form></Dialog>}
      <div className={'toast' + (toast ? ' on' : '')} role="status">{toast && <><span className="grow">{toast.text}</span>{toast.act && <button onClick={() => { toast.act![1](); setToast(null) }}>{toast.act[0]}</button>}</>}</div>
    </div>
  )
}

type Field = { save: (v: string) => void; down: () => void }
/** Holds what's typed, so clearing the name to type a new one doesn't bring the old one back. */
function useTyped(value: string, save: (v: string) => void) {
  const [text, setText] = useState(value), typing = useRef(false)
  useEffect(() => { if (!typing.current) setText(value) }, [value])
  return { value: text, onFocus: () => { typing.current = true }, onChange: (e: { target: { value: string } }) => { setText(e.target.value); save(e.target.value) }, onBlur: () => { typing.current = false; if (!text.trim()) setText(value) } }
}
const down = (go: () => void) => (e: KeyEvent) => { if ((e.key === 'Enter' || e.key === 'ArrowDown') && !e.nativeEvent.isComposing && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); go() } }
function NameField({ box, name, save, down: go }: Field & { box: React.Ref<HTMLInputElement>; name: string }) { const f = useTyped(name, save); return <input ref={box} className="name" aria-label="Name" placeholder="Name" maxLength={300} autoCapitalize="words" autoComplete="off" enterKeyHint="next" {...f} onKeyDown={down(go)} /> }
function TagField({ box, tags, save, down: go }: Field & { box: React.Ref<HTMLInputElement>; tags: string }) { const f = useTyped(tags, save); return <input ref={box} placeholder="Separate with commas" maxLength={2000} autoCapitalize="off" autoComplete="off" enterKeyHint="next" {...f} onKeyDown={down(go)} /> }

function FindBar({ view, ask, tick, step, close, changed }: { view: React.RefObject<EditorView | null>; ask: { replace: boolean; n: number; q?: string }; tick: number; step: (by: 1 | -1) => void; close: () => void; changed: () => void }) {
  const [q, setQ] = useState(ask.q ?? ''), [to, setTo] = useState(''), [exact, setExact] = useState(false), [whole, setWhole] = useState(false), [seen, setSeen] = useState([0, 0]), box = useRef<HTMLInputElement>(null)
  useEffect(() => { if (ask.q) setQ(ask.q); if (document.activeElement === box.current) box.current?.select() }, [ask.n, ask.q])
  const scan = useCallback((show: boolean) => {
    const v = view.current
    if (!v) return
    const find = findText(v.state.doc, q, { matchCase: exact, whole }), from = v.state.selection.from
    let at = find.findIndex((f) => f.from >= from); if (at < 0 && find.length) at = 0
    setMarks(v, { find, at }); setSeen([find.length ? at + 1 : 0, find.length])
    if (show && find[at]) v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, find[at].from, find[at].to)).scrollIntoView())
  }, [q, exact, whole, view])
  useEffect(() => { scan(true) }, [scan])
  useEffect(() => { const v = view.current, m = v && getMarks(v); if (m) setSeen([m.find.length ? m.at + 1 : 0, m.find.length]) }, [tick, view])
  useEffect(() => () => { const v = view.current; if (v && !v.isDestroyed) setMarks(v, { find: [], at: -1 }) }, [view])
  const swap = (all: boolean) => {
    const v = view.current, m = v && getMarks(v)
    if (!v || !m?.find.length) return
    const tr = v.state.tr, list = all ? [...m.find].reverse() : [m.find[Math.max(0, m.at)]]
    for (const f of list) { if (to) tr.replaceWith(f.from, f.to, schema.text(to, v.state.doc.resolve(f.from + 1).marks())); else tr.delete(f.from, f.to) }
    if (!all) tr.setSelection(TextSelection.create(tr.doc, list[0].from + to.length))
    v.dispatch(tr); changed(); scan(true)
  }
  const keys = (e: KeyEvent) => { if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); step(e.shiftKey ? -1 : 1) } }
  const plainBox = { autoComplete: 'off', autoCorrect: 'off', autoCapitalize: 'off', spellCheck: false } as const
  return (
    <div className="find" role="search">
      <div className="row"><input ref={box} aria-label="Find" placeholder="Find" value={q} {...plainBox} enterKeyHint="search" onChange={(e) => setQ(e.target.value)} onKeyDown={keys} /><span className="soft" role="status">{q ? seen[1] ? `${seen[0]} of ${seen[1]}` : 'None' : ''}</span>
        <button className="ib" aria-label="Previous match" onClick={() => step(-1)}><Icon name="up" /></button><button className="ib down" aria-label="Next match" onClick={() => step(1)}><Icon name="up" /></button><button className="ib" aria-label="Close find" onClick={close}><Icon name="x" /></button></div>
      {ask.replace && <div className="row"><input aria-label="Replace with" placeholder="Replace with" value={to} {...plainBox} onChange={(e) => setTo(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); swap(e.metaKey || e.ctrlKey) } }} /><button className="btn" onClick={() => swap(false)}>Replace</button><button className="btn" onClick={() => swap(true)}>All</button></div>}
      <div className="row"><button className="chip" aria-pressed={exact} onClick={() => setExact(!exact)}>Match capitals</button><button className="chip" aria-pressed={whole} onClick={() => setWhole(!whole)}>Whole words</button></div>
    </div>
  )
}
