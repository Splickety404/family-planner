// The article editor: ProseMirror set up for writing, with a hardware keyboard in mind.
import { baseKeymap, chainCommands, exitCode, lift, selectNodeBackward, setBlockType, toggleMark, wrapIn } from 'prosemirror-commands'
import { dropCursor } from 'prosemirror-dropcursor'
import { gapCursor } from 'prosemirror-gapcursor'
import { closeHistory, history } from 'prosemirror-history'
import { InputRule, ellipsis, emDash, inputRules, textblockTypeInputRule, undoInputRule, wrappingInputRule } from 'prosemirror-inputrules'
import { keymap } from 'prosemirror-keymap'
import { Fragment, Slice, type MarkType, type Node, type NodeType, type ResolvedPos } from 'prosemirror-model'
import { liftListItem, sinkListItem, splitListItem, wrapInList } from 'prosemirror-schema-list'
import { NodeSelection, Plugin, PluginKey, Selection, TextSelection, EditorState, type Command, type Transaction } from 'prosemirror-state'
import { goToNextCell, tableEditing } from 'prosemirror-tables'
import { Decoration, DecorationSet, EditorView } from 'prosemirror-view'
import { linkOf, schema } from './schema.ts'
import type { Span } from './search.ts'

const N = schema.nodes, M = schema.marks

// Marks drawn over the text without changing it: mentions, Find results and the part Claude is working on.
type Marks = { mentions: Span[]; find: Span[]; at: number; target: Span | null }
const none: Marks = { mentions: [], find: [], at: -1, target: null }
const marksKey = new PluginKey<Marks>('marks')
const marksPlugin = new Plugin<Marks>({
  key: marksKey,
  state: {
    init: () => none,
    apply(tr, was) {
      const set = tr.getMeta(marksKey) as Partial<Marks> | undefined
      if (!tr.docChanged) return set ? { ...was, ...set } : was
      const move = (s: Span) => ({ ...s, from: tr.mapping.map(s.from, 1), to: tr.mapping.map(s.to, -1) }), live = (s: Span) => s.to > s.from
      return { mentions: was.mentions.map(move).filter(live), find: was.find.map(move).filter(live), at: was.at, target: was.target && move(was.target), ...set }
    },
  },
  props: {
    decorations(state) {
      const m = marksKey.getState(state)!, deco = (s: Span, cls: string) => Decoration.inline(s.from, s.to, { class: cls })
      return DecorationSet.create(state.doc, [...m.mentions.map((s) => deco(s, 'mention')), ...m.find.map((s, i) => deco(s, i === m.at ? 'hit now' : 'hit')), ...(m.target ? [deco(m.target, 'target')] : [])])
    },
  },
})
export const setMarks = (v: EditorView, m: Partial<Marks>) => v.dispatch(v.state.tr.setMeta(marksKey, m).setMeta('addToHistory', false))
export const getMarks = (v: EditorView) => marksKey.getState(v.state)!

// ---- commands ----
export const mark = (t: MarkType): Command => toggleMark(t)
const inside = (state: EditorState, t: NodeType) => { const { $from } = state.selection; for (let d = $from.depth; d > 0; d--) if ($from.node(d).type === t) return d; return 0 }
export const isIn = (state: EditorState, name: string, level?: number) => { const d = inside(state, N[name]); return !!d && (level === undefined || state.selection.$from.node(d).attrs.level === level) }
export const hasMark = (state: EditorState, t: MarkType) => { const { from, to, empty, $from } = state.selection; return empty ? !!t.isInSet(state.storedMarks ?? $from.marks()) : state.doc.rangeHasMark(from, to, t) }
/** Pressing a heading's shortcut again turns it back into a paragraph. */
export const heading = (level: number): Command => (state, go) => isIn(state, 'heading', level) ? setBlockType(N.paragraph)(state, go) : setBlockType(N.heading, { level })(state, go)
export const paragraph: Command = setBlockType(N.paragraph)
export const quote: Command = (state, go) => {
  const d = inside(state, N.blockquote)
  if (!d) return wrapIn(N.blockquote)(state, go)
  const { $from, $to } = state.selection, range = $from.blockRange($to, (n) => n.type === N.blockquote)
  if (!range) return lift(state, go)
  go?.(state.tr.lift(range, d - 1).scrollIntoView())
  return true
}
export const list = (t: NodeType): Command => (state, go) => {
  const { $from } = state.selection
  for (let d = $from.depth; d > 0; d--) {
    const n = $from.node(d)
    if (n.type === t) return liftListItem(N.list_item)(state, go)
    if (n.type === N.bullet_list || n.type === N.ordered_list) { go?.(state.tr.setNodeMarkup($from.before(d), t).scrollIntoView()); return true }
  }
  return wrapInList(t)(state, go)
}
const EM = '\u2003' // an em space: unlike a tab, it survives being saved as HTML
export const indent: Command = (state, go) => {
  if (goToNextCell(1)(state, go)) return true
  if (inside(state, N.list_item)) { sinkListItem(N.list_item)(state, go); return true }
  const { $from, empty } = state.selection
  if (!$from.parent.isTextblock) return false
  go?.((empty ? state.tr.insertText($from.parent.type.spec.code ? '  ' : EM) : state.tr.insertText(EM, $from.start())).scrollIntoView())
  return true
}
export const outdent: Command = (state, go) => {
  if (goToNextCell(-1)(state, go)) return true
  if (inside(state, N.list_item)) return liftListItem(N.list_item)(state, go)
  const start = state.selection.$from.start()
  if (state.selection.$from.parent.textContent.startsWith(EM)) go?.(state.tr.delete(start, start + 1))
  else if (inside(state, N.blockquote)) return lift(state, go)
  return true
}
export const clearFormatting: Command = (state, go) => {
  const { from, to, empty, $from } = state.selection, tr = state.tr, a = empty ? $from.start() : from, b = empty ? $from.end() : to
  for (const t of Object.values(M)) if (t !== M.link) tr.removeMark(a, b, t)
  tr.setStoredMarks([])
  state.doc.nodesBetween(a, b, (n, pos) => { if (n.type === N.heading || n.type === N.code_block) tr.setNodeMarkup(pos, N.paragraph) })
  go?.(tr.scrollIntoView())
  return true
}
/** The innermost block, or its list item, that can swap places with its neighbors. */
const mover = ($p: ResolvedPos) => { let d = $p.depth; while (d > 1 && $p.node(d).type !== N.list_item && $p.node(d - 1).type !== N.blockquote) d--; return Math.max(1, d) }
export const move = (dir: -1 | 1): Command => (state, go) => {
  const { $from, $to } = state.selection, d = mover($from)
  if (!$from.depth || $to.depth < d || $from.start(d - 1) !== $to.start(d - 1)) return false
  const parent = $from.node(d - 1), first = $from.index(d - 1), last = $to.index(d - 1), other = dir < 0 ? first - 1 : last + 1
  if (other < 0 || other >= parent.childCount) return true
  const from = $from.before(d), to = $to.after(d), n = parent.child(other), part = state.doc.slice(from, to).content, tr = state.tr
  if (dir < 0) tr.replaceWith(from - n.nodeSize, to, part.append(Fragment.from(n)))
  else tr.replaceWith(from, to + n.nodeSize, Fragment.from(n).append(part))
  const by = dir * n.nodeSize
  go?.(tr.setSelection(TextSelection.between(tr.doc.resolve(state.selection.from + by), tr.doc.resolve(state.selection.to + by))).scrollIntoView())
  return true
}
export const duplicate: Command = (state, go) => {
  const { $from, $to, from, to, empty } = state.selection
  if (!empty && $from.sameParent($to)) { const tr = state.tr.insert(to, state.doc.slice(from, to).content); go?.(tr.setSelection(TextSelection.create(tr.doc, to, to + (to - from))).scrollIntoView()); return true }
  if (!$from.depth) return false
  const d = mover($from), end = $from.after(d), tr = state.tr.insert(end, $from.node(d))
  go?.(tr.setSelection(Selection.near(tr.doc.resolve(from + $from.node(d).nodeSize))).scrollIntoView())
  return true
}
export const deleteBlock: Command = (state, go) => {
  const { $from } = state.selection
  if (!$from.depth) return false
  const d = mover($from), tr = state.tr
  if ($from.node(d - 1).childCount === 1) { if (d === 1) tr.replaceWith(0, state.doc.content.size, N.paragraph.create()); else return selectNodeBackward(state, go) || liftListItem(N.list_item)(state, go) }
  else tr.delete($from.before(d), $from.after(d))
  go?.(tr.setSelection(Selection.near(tr.doc.resolve(Math.min($from.before(d), tr.doc.content.size)))).scrollIntoView())
  return true
}
/** A new paragraph below this one, wherever the cursor is in the line. */
export const newBelow = (dir: 0 | 1): Command => (state, go) => {
  const { $to } = state.selection
  if (!$to.depth) return false
  const at = dir ? $to.after(1) : $to.before(1), tr = state.tr.insert(at, N.paragraph.create())
  go?.(tr.setSelection(TextSelection.create(tr.doc, at + 1)).scrollIntoView())
  return true
}
export const rule: Command = (state, go) => {
  const tr = state.tr.replaceSelectionWith(N.horizontal_rule.create()), next = tr.selection.$from
  if (!next.nodeAfter && next.depth === 0) tr.insert(tr.doc.content.size, N.paragraph.create()).setSelection(Selection.atEnd(tr.doc))
  go?.(tr.scrollIntoView())
  return true
}
/** Lowercase, then Capitalized, then CAPITALS, keeping formatting. Uses the word at the cursor if nothing is selected. */
export const cycleCase: Command = (state, go) => {
  const s = state.selection.empty ? wordAt(state) : state.selection
  if (!s) return false
  const text = state.doc.textBetween(s.from, s.to, ' '), up = text.toUpperCase(), low = text.toLowerCase(), cap = low.replace(/(^|[^\p{L}\p{N}'’])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase())
  const to = text === up && up !== low ? 'low' : text === low ? 'cap' : text === cap ? 'up' : 'low', tr = state.tr
  state.doc.nodesBetween(s.from, s.to, (n, pos) => {
    if (!n.isText) return
    const a = Math.max(pos, s.from), b = Math.min(pos + n.nodeSize, s.to), old = n.text!.slice(a - pos, b - pos), before = state.doc.textBetween(Math.max(state.doc.resolve(a).start(), a - 1), a)
    const now = to === 'up' ? old.toUpperCase() : to === 'low' ? old.toLowerCase() : old.toLowerCase().replace(/(^|[^\p{L}\p{N}'’])(\p{L})/gu, (all, x: string, y: string, i: number) => i === 0 && !x && /[\p{L}\p{N}'’]/u.test(before) && a !== s.from ? all : x + y.toUpperCase())
    if (now.length === old.length && now !== old) tr.replaceWith(a, b, schema.text(now, n.marks))
  })
  if (!state.selection.empty) tr.setSelection(TextSelection.create(tr.doc, s.from, s.to))
  go?.(tr)
  return true
}
export function wordAt(state: EditorState): Span | null {
  const { $from } = state.selection
  if (!$from.parent.isTextblock) return null
  const text = $from.parent.textBetween(0, $from.parent.content.size, undefined, '\ufffc'), at = $from.parentOffset
  const a = /[\p{L}\p{N}_'’-]*$/u.exec(text.slice(0, at))![0].length, b = /^[\p{L}\p{N}_'’-]*/u.exec(text.slice(at))![0].length
  return a + b ? { from: $from.pos - a, to: $from.pos + b } : null
}
export const selectWord: Command = (state, go) => { const w = wordAt(state); if (w) go?.(state.tr.setSelection(TextSelection.create(state.doc, w.from, w.to))); return !!w }
export const selectBlock: Command = (state, go) => { const { $from, $to } = state.selection; go?.(state.tr.setSelection(TextSelection.create(state.doc, $from.start(), $to.end()))); return true }

/** The whole link the cursor is in or touching, or the selection's first link. */
export function linkAt(state: EditorState): (Span & { href: string }) | null {
  const { $from, from, to, empty } = state.selection
  let m = empty ? linkOf($from.marks()) ?? linkOf($from.nodeAfter?.marks ?? []) ?? linkOf($from.nodeBefore?.marks ?? []) : undefined
  let at = from
  if (!empty) state.doc.nodesBetween(from, to, (n, pos) => { if (!m && n.isText) { m = linkOf(n.marks); at = Math.max(from, pos) } })
  if (!m) return null
  const $at = state.doc.resolve(at), start = $at.start()
  let a = -1, b = -1, hit: Span | null = null
  $at.parent.forEach((n, off) => { if (m!.isInSet(n.marks)) { if (a < 0) a = start + off; b = start + off + n.nodeSize; if (at >= a && at <= b) hit = { from: a, to: b } } else a = -1 })
  return hit && { ...(hit as Span), href: m.attrs.href }
}
export function addLink(tr: Transaction, s: Span, href: string, title: string | null = null) { return tr.removeMark(s.from, s.to, M.link).addMark(s.from, s.to, M.link.create({ href, title })) }
export const unlink: Command = (state, go) => {
  const s = state.selection.empty ? linkAt(state) : state.selection
  if (!s) return false
  go?.(state.tr.removeMark(s.from, s.to, M.link))
  return true
}

export function flatten(content: Fragment): Fragment {
  const out: Node[] = []
  const add = (n: Node) => { if (n.isTextblock) { if (out.length && n.content.size) out.push(N.hard_break.create()); n.forEach((x) => { out.push(x) }) } else if (n.isInline) out.push(n); else n.forEach(add) }
  content.forEach(add)
  return Fragment.from(out)
}
/** One step in Undo, separate from the typing around it. */
export const oneStep = (tr: Transaction) => closeHistory(tr)

// ---- the view ----
const mac = /Mac|iP(hone|[oa]d)/.test(navigator.platform)
/** Home and End, which phones don't handle inside editable text. */
const lineEdge = (dir: 'backward' | 'forward', extend: boolean): Command => (_s, _go, view) => {
  const sel = (view!.root as Document).getSelection() as Selection_ | null
  if (!sel?.modify) return false
  sel.modify(extend ? 'extend' : 'move', dir, 'lineboundary')
  return true
}
type Selection_ = globalThis.Selection & { modify?: (a: string, d: string, g: string) => void }
const docEdge = (end: boolean, extend: boolean): Command => (state, go) => {
  const edge = end ? Selection.atEnd(state.doc) : Selection.atStart(state.doc)
  go?.(state.tr.setSelection(extend ? TextSelection.between(state.selection.$anchor, edge.$head) : edge).scrollIntoView())
  return true
}
/** Page Up and Page Down move the cursor by a screenful, keeping its place on the screen. */
const page = (dir: 1 | -1, extend: boolean): Command => (state, go, view) => {
  const box = view!.dom.closest<HTMLElement>('.scroll')
  if (!box) return false
  const at = view!.coordsAtPos(state.selection.head), by = dir * (box.clientHeight - 80), was = box.scrollTop
  box.scrollTop += by
  const moved = box.scrollTop - was, r = box.getBoundingClientRect(), y = Math.min(Math.max(at.top + (moved ? 0 : by), r.top + 10), r.bottom - 30)
  const hit = Math.abs(moved) < 2 ? null : view!.posAtCoords({ left: at.left, top: y + 4 })
  const head = hit ? state.doc.resolve(hit.pos) : (dir > 0 ? Selection.atEnd(state.doc) : Selection.atStart(state.doc)).$head
  const s = Selection.near(head, dir)
  go?.(state.tr.setSelection(extend ? TextSelection.between(state.selection.$anchor, s.$head) : s).scrollIntoView())
  return true
}
const bothWays = (key: string, make: (extend: boolean) => Command) => ({ [key]: make(false), ['Shift-' + key]: make(true) })
const lineBreak: Command = chainCommands(exitCode, (state, go) => { go?.(state.tr.replaceSelectionWith(N.hard_break.create(), true).scrollIntoView()); return true })
const smartEnter: Command = (state, go) => { // an empty heading or the end of a quote's blank line drops back to a plain paragraph
  const { $from, empty } = state.selection
  return empty && $from.parent.type === N.heading && !$from.parent.content.size ? setBlockType(N.paragraph)(state, go) : false
}
const headingBack: Command = (state, go) => { const { $from, empty } = state.selection; return empty && $from.parentOffset === 0 && ($from.parent.type === N.heading || $from.parent.type === N.code_block) ? setBlockType(N.paragraph)(state, go) : false }

export type Hooks = {
  changed(v: EditorView): void; moved(v: EditorView): void; follow(href: string): void
  /** The cursor tried to go up from the first line. */
  above(): void
  /** `[[` was typed. */
  brackets(v: EditorView): void
  image(file: File): Promise<string | null>
  locked(): boolean
}
const plugins = (hooks: Hooks) => [
  inputRules({ rules: [
    textblockTypeInputRule(/^(#{1,3})\s$/, N.heading, (m) => ({ level: m[1].length })), wrappingInputRule(/^\s*>\s$/, N.blockquote),
    wrappingInputRule(/^\s*([-+*])\s$/, N.bullet_list), wrappingInputRule(/^(\d+)\.\s$/, N.ordered_list, (m) => ({ order: +m[1] }), (m, n) => n.childCount + n.attrs.order === +m[1]),
    new InputRule(/^(?:—-|---|\*\*\*)$/, (state, _m, from, to) => { const tr = state.tr.delete(from, to), at = tr.selection.$from; return tr.replaceWith(at.before(), at.after(), [N.horizontal_rule.create(), N.paragraph.create()]).setSelection(TextSelection.create(tr.doc, at.before() + 2)) }),
    emDash, ellipsis,
  ] }),
  keymap({
    Enter: chainCommands(smartEnter, splitListItem(N.list_item)), 'Shift-Enter': lineBreak, Tab: indent, 'Shift-Tab': outdent,
    Backspace: chainCommands(undoInputRule, headingBack), 'Mod-Backspace': headingBack, 'Alt-ArrowUp': byParagraph(-1), 'Alt-ArrowDown': byParagraph(1),
    ...bothWays('Home', (x) => lineEdge('backward', x)), ...bothWays('End', (x) => lineEdge('forward', x)), ...bothWays('PageUp', (x) => page(-1, x)), ...bothWays('PageDown', (x) => page(1, x)),
    'Mod-Home': docEdge(false, false), 'Mod-End': docEdge(true, false), 'Shift-Mod-Home': docEdge(false, true), 'Shift-Mod-End': docEdge(true, true),
    ...(mac ? { 'Mod-ArrowUp': docEdge(false, false), 'Mod-ArrowDown': docEdge(true, false), 'Shift-Mod-ArrowUp': docEdge(false, true), 'Shift-Mod-ArrowDown': docEdge(true, true) } : {}),
    ArrowUp: (state) => { const { $head, empty } = state.selection; if (empty && $head.parentOffset === 0 && $head.pos === Selection.atStart(state.doc).head) { hooks.above(); return true } return false },
  }),
  keymap(baseKeymap), history({ newGroupDelay: 600 }), dropCursor(), gapCursor(), tableEditing(), marksPlugin,
]
/** Option with up or down goes to the start or end of the paragraph, then on to the next one. */
function byParagraph(dir: -1 | 1): Command {
  return (state, go) => {
    const { $head } = state.selection
    if (!$head.parent.isTextblock) return false
    let to = dir < 0 ? $head.start() : $head.end()
    if (to === $head.pos) { const next = Selection.findFrom(state.doc.resolve(dir < 0 ? $head.before() : $head.after()), dir, true); if (!next) return true; to = dir < 0 ? next.$head.start() : next.$head.end() }
    go?.(state.tr.setSelection(TextSelection.create(state.doc, to)).scrollIntoView())
    return true
  }
}

export function makeEditor(place: HTMLElement, doc: Node, hooks: Hooks): EditorView {
  const view: EditorView = new EditorView(place, {
    state: freshState(doc, hooks),
    // Capitals and corrections come from the phone, as in Notes.
    attributes: { role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Article', autocapitalize: 'sentences', autocorrect: 'on', spellcheck: 'true', class: 'article' },
    editable: () => !hooks.locked(),
    scrollThreshold: { top: 40, bottom: 70, left: 0, right: 0 }, scrollMargin: { top: 60, bottom: 110, left: 0, right: 0 },
    dispatchTransaction(tr) {
      view.updateState(view.state.apply(tr))
      if (tr.docChanged) hooks.changed(view)
      if (tr.docChanged || tr.selectionSet || tr.storedMarksSet) hooks.moved(view)
    },
    handleTextInput(v, from, _to, text) {
      if (text !== '[' || v.state.doc.textBetween(Math.max(v.state.doc.resolve(from).start(), from - 1), from) !== '[') return false
      v.dispatch(v.state.tr.delete(from - 1, from)); hooks.brackets(v)
      return true
    },
    handleClick(v, _pos, e) {
      const a = (e.target as HTMLElement).closest?.('a')
      if (!a || !v.state.selection.empty && !(v.state.selection instanceof NodeSelection)) return false
      hooks.follow(a.getAttribute('href')!)
      return true
    },
    handlePaste(v, e) {
      const text = e.clipboardData?.getData('text/plain').trim() ?? '', file = [...e.clipboardData?.files ?? []].find((f) => f.type.startsWith('image/'))
      if (!v.state.selection.empty && /^https?:\/\/\S+$/i.test(text)) { v.dispatch(addLink(v.state.tr, v.state.selection, text)); return true }
      if (!file || e.clipboardData?.getData('text/html')) return false
      void hooks.image(file).then((src) => { if (src && !v.isDestroyed) v.dispatch(v.state.tr.replaceSelectionWith(N.image.create({ src })).scrollIntoView()) })
      return true
    },
    handleDOMEvents: {
      // The iPhone's own B, I, U buttons, and shake or three-finger undo, arrive this way.
      beforeinput(v, e) {
        const t = { formatBold: M.strong, formatItalic: M.em, formatUnderline: M.underline, formatStrikeThrough: M.strike }[(e as InputEvent).inputType]
        if (!t) return false
        e.preventDefault(); toggleMark(t)(v.state, v.dispatch)
        return true
      },
      click(_v, e) { if ((e.target as HTMLElement).closest?.('a')) e.preventDefault(); return false },
    },
  })
  return view
}
export const freshState = (doc: Node, hooks: Hooks) => EditorState.create({ doc, plugins: plugins(hooks) })
/** Swaps in text that arrived from elsewhere, keeping the cursor about where it was. */
export function replaceDoc(v: EditorView, doc: Node, undoable = false) {
  const a = v.state.doc.content.findDiffStart(doc.content)
  if (a === null) return
  let { a: endA, b: endB } = v.state.doc.content.findDiffEnd(doc.content)!
  const over = a - Math.min(endA, endB)
  if (over > 0) { endA += over; endB += over }
  const tr = v.state.tr.replace(a, endA, doc.slice(a, endB))
  if (!tr.doc.eq(doc)) tr.replace(0, tr.doc.content.size, new Slice(doc.content, 0, 0))
  v.dispatch(undoable ? closeHistory(tr) : tr.setMeta('addToHistory', false))
}
