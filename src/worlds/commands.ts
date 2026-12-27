// Every action in one table. It runs the shortcuts, fills the command menu and writes the shortcut list, so they always agree.
import { redo, undo } from 'prosemirror-history'
import type { Command } from 'prosemirror-state'
import type { EditorView } from 'prosemirror-view'
import * as E from './editor.ts'
import { schema } from './schema.ts'

export const apple = /Mac|iP(hone|[oa]d)/.test(navigator.platform)
export const touch = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 1
const by = (onApple: string[], elsewhere: string[]) => apple ? onApple : elsewhere

/** What the commands can ask the app to do. */
export interface Does {
  view(): EditorView | null
  save(): void; newEntry(): void; quickOpen(): void; menu(): void; help(): void; settings(): void; showList(): void; searchAll(): void
  title(): void; details(): void; next(by: 1 | -1): void; back(by: 1 | -1): void
  find(replace: boolean): void; findNext(by: 1 | -1): void; findSelection(): void
  link(): void; linkEntry(): void; openLink(): boolean; linkAll(): void
  claude(): void; history(): void; trash(): void; count(): void; size(by: 1 | -1 | 0): void; pastePlain(): void; toolbar(): void; image(): void; print(): void
}
export type Group = 'Text' | 'Paragraphs' | 'Editing' | 'Links' | 'Find' | 'Getting around' | 'Entry' | 'View'
/** `needs`: 'text' works only while the cursor is in the article; 'entry' needs an open entry. */
export type Cmd = { id: string; name: string; group: Group; keys?: string[]; needs?: 'text' | 'entry'; run: (d: Does) => unknown }

const edit = (c: Command) => (d: Does) => { const v = d.view(); if (!v || !v.editable) return; c(v.state, v.dispatch, v); v.focus() }
const { marks: M, nodes: N } = schema
const t = (id: string, name: string, group: Group, keys: string[], c: Command): Cmd => ({ id, name, group, keys, needs: 'text', run: edit(c) })

export const COMMANDS: Cmd[] = [
  t('bold', 'Bold', 'Text', ['Mod-b'], E.mark(M.strong)), t('italic', 'Italic', 'Text', ['Mod-i'], E.mark(M.em)), t('underline', 'Underline', 'Text', ['Mod-u'], E.mark(M.underline)),
  t('strike', 'Strikethrough', 'Text', ['Mod-Shift-x'], E.mark(M.strike)), t('highlight', 'Highlight', 'Text', ['Mod-Shift-h'], E.mark(M.highlight)),
  t('sup', 'Superscript', 'Text', ['Mod-Shift-='], E.mark(M.superscript)), t('sub', 'Subscript', 'Text', ['Mod-Alt-='], E.mark(M.subscript)),
  t('case', 'Change capitals', 'Text', ['Shift-F3', 'Mod-Alt-u'], E.cycleCase), t('clear', 'Clear formatting', 'Text', ['Mod-\\'], E.clearFormatting),

  t('p', 'Plain paragraph', 'Paragraphs', ['Mod-Alt-0'], E.paragraph), t('h1', 'Large heading', 'Paragraphs', ['Mod-Alt-1'], E.heading(1)), t('h2', 'Heading', 'Paragraphs', ['Mod-Alt-2'], E.heading(2)), t('h3', 'Small heading', 'Paragraphs', ['Mod-Alt-3'], E.heading(3)),
  t('numbers', 'Numbered list', 'Paragraphs', ['Mod-Shift-7'], E.list(N.ordered_list)), t('bullets', 'Bulleted list', 'Paragraphs', ['Mod-Shift-8'], E.list(N.bullet_list)), t('quote', 'Quote', 'Paragraphs', ['Mod-Shift-9'], E.quote),
  t('indent', 'Indent', 'Paragraphs', ['Mod-]'], E.indent), t('outdent', 'Outdent', 'Paragraphs', ['Mod-['], E.outdent), t('rule', 'Scene break line', 'Paragraphs', [], E.rule),

  t('undo', 'Undo', 'Editing', ['Mod-z'], undo), t('redo', 'Redo', 'Editing', ['Mod-Shift-z', 'Mod-y'], redo),
  { id: 'plain', name: 'Paste without formatting', group: 'Editing', keys: ['Mod-Shift-v'], needs: 'text', run: (d) => d.pastePlain() },
  t('dup', 'Duplicate paragraph or selection', 'Editing', ['Mod-d', 'Mod-Shift-d'], E.duplicate),
  t('up', 'Move paragraph up', 'Editing', by(['Mod-Ctrl-ArrowUp'], ['Alt-Shift-ArrowUp']), E.move(-1)), t('down', 'Move paragraph down', 'Editing', by(['Mod-Ctrl-ArrowDown'], ['Alt-Shift-ArrowDown']), E.move(1)),
  t('below', 'New paragraph below', 'Editing', ['Mod-Enter'], E.newBelow(1)), t('above', 'New paragraph above', 'Editing', ['Mod-Shift-Enter'], E.newBelow(0)),
  t('word', 'Select word', 'Editing', [], E.selectWord), t('block', 'Select paragraph', 'Editing', ['Mod-l'], E.selectBlock), t('cut', 'Delete paragraph', 'Editing', ['Mod-Shift-Backspace'], E.deleteBlock),
  { id: 'image', name: 'Insert picture', group: 'Editing', needs: 'entry', run: (d) => d.image() },

  { id: 'link', name: 'Add or edit web link', group: 'Links', keys: ['Mod-k'], needs: 'text', run: (d) => d.link() },
  { id: 'linkEntry', name: 'Link to an entry', group: 'Links', keys: ['Mod-Shift-k'], needs: 'text', run: (d) => d.linkEntry() },
  t('unlink', 'Remove link', 'Links', ['Mod-Alt-k'], E.unlink),
  { id: 'openLink', name: 'Open link at cursor', group: 'Links', keys: ['Alt-Enter'], needs: 'text', run: (d) => d.openLink() },
  { id: 'linkAll', name: 'Link all suggested mentions', group: 'Links', keys: ['Mod-Shift-l'], needs: 'entry', run: (d) => d.linkAll() },

  { id: 'find', name: 'Find in this article', group: 'Find', keys: ['Mod-f'], needs: 'entry', run: (d) => d.find(false) },
  { id: 'replace', name: 'Find and replace', group: 'Find', keys: by(['Mod-Alt-f'], ['Mod-h', 'Mod-Alt-f']), needs: 'entry', run: (d) => d.find(true) },
  { id: 'findNext', name: 'Next match', group: 'Find', keys: ['Mod-g', 'F3'], needs: 'entry', run: (d) => d.findNext(1) }, { id: 'findPrev', name: 'Previous match', group: 'Find', keys: ['Mod-Shift-g'], needs: 'entry', run: (d) => d.findNext(-1) },
  { id: 'findSel', name: 'Find the selected text', group: 'Find', keys: ['Mod-e'], needs: 'text', run: (d) => d.findSelection() },
  { id: 'searchAll', name: 'Search every entry', group: 'Find', keys: ['Mod-Shift-f'], run: (d) => d.searchAll() },

  { id: 'open', name: 'Open an entry', group: 'Getting around', keys: ['Mod-o'], run: (d) => d.quickOpen() }, { id: 'menu', name: 'All commands', group: 'Getting around', keys: ['Mod-Shift-p'], run: (d) => d.menu() },
  { id: 'list', name: 'Go to the entry list', group: 'Getting around', keys: ['Mod-Shift-e'], run: (d) => d.showList() },
  { id: 'prev', name: 'Previous entry in the list', group: 'Getting around', keys: ['Mod-Alt-ArrowUp'], run: (d) => d.next(-1) }, { id: 'next', name: 'Next entry in the list', group: 'Getting around', keys: ['Mod-Alt-ArrowDown'], run: (d) => d.next(1) },
  { id: 'back', name: 'Back to the last entry', group: 'Getting around', keys: ['Mod-Alt-ArrowLeft', 'Mod-Alt-['], run: (d) => d.back(-1) }, { id: 'forward', name: 'Forward again', group: 'Getting around', keys: ['Mod-Alt-ArrowRight', 'Mod-Alt-]'], run: (d) => d.back(1) },
  { id: 'title', name: 'Go to the name', group: 'Getting around', keys: ['Mod-Alt-t'], needs: 'entry', run: (d) => d.title() }, { id: 'details', name: 'Go to type and tags', group: 'Getting around', keys: ['Mod-Alt-d'], needs: 'entry', run: (d) => d.details() },

  { id: 'new', name: 'New entry', group: 'Entry', keys: ['Mod-n', 'Mod-Alt-n'], run: (d) => d.newEntry() }, { id: 'save', name: 'Save now', group: 'Entry', keys: ['Mod-s'], run: (d) => d.save() },
  { id: 'claude', name: 'Ask Claude', group: 'Entry', keys: ['Mod-j'], needs: 'entry', run: (d) => d.claude() }, { id: 'count', name: 'Word count', group: 'Entry', keys: ['Mod-Shift-c'], needs: 'entry', run: (d) => d.count() },
  { id: 'history', name: 'Earlier versions', group: 'Entry', keys: ['Mod-Alt-Shift-h'], needs: 'entry', run: (d) => d.history() }, { id: 'print', name: 'Print', group: 'Entry', needs: 'entry', run: (d) => d.print() },
  { id: 'trash', name: 'Move entry to trash', group: 'Entry', keys: ['Mod-Alt-Backspace'], needs: 'entry', run: (d) => d.trash() },

  { id: 'bigger', name: 'Larger text', group: 'View', keys: ['Mod-Shift-.', ...(touch ? ['Mod-='] : [])], run: (d) => d.size(1) }, { id: 'smaller', name: 'Smaller text', group: 'View', keys: ['Mod-Shift-,', ...(touch ? ['Mod--'] : [])], run: (d) => d.size(-1) },
  { id: 'usual', name: 'Usual text size', group: 'View', keys: touch ? ['Mod-0'] : [], run: (d) => d.size(0) }, { id: 'toolbar', name: 'Show or hide the formatting bar', group: 'View', keys: ['Mod-Alt-b'], run: (d) => d.toolbar() },
  { id: 'settings', name: 'World and settings', group: 'View', keys: ['Mod-,'], run: (d) => d.settings() }, { id: 'help', name: 'Keyboard shortcuts', group: 'View', keys: ['Mod-/', 'F1'], run: (d) => d.help() },
]
/** Handled by the phone or the editor itself. Listed for reference. */
export const BUILT_IN: [string, string[]][] = [
  ['Cut, copy, paste', ['Mod-x', 'Mod-c', 'Mod-v']], ['Select everything', ['Mod-a']],
  ...(apple ? [
    ['Move by word', ['Alt-ArrowLeft', 'Alt-ArrowRight']], ['Start or end of line', ['Mod-ArrowLeft', 'Mod-ArrowRight']], ['Start or end of paragraph', ['Alt-ArrowUp', 'Alt-ArrowDown']], ['Top or bottom of article', ['Mod-ArrowUp', 'Mod-ArrowDown']],
    ['Delete word before', ['Alt-Backspace']], ['Delete to start of line', ['Mod-Backspace']], ['Delete to end of line', ['Ctrl-k']],
  ] : [['Move by word', ['Mod-ArrowLeft', 'Mod-ArrowRight']], ['Top or bottom of article', ['Mod-Home', 'Mod-End']], ['Delete word before', ['Mod-Backspace']]]) as [string, string[]][],
  ['Up or down a screen', ['PageUp', 'PageDown']], ['Line break in a paragraph', ['Shift-Enter']], ['Indent or outdent', ['Tab', 'Shift-Tab']], ['Leave the article', ['Escape']],
]
export const TYPED: [string, string][] = [['#, ## or ###, then space', 'Headings'], ['- or 1., then space', 'Lists'], ['>, then space', 'Quote'], ['---', 'Scene break line'], ['--', 'Em dash'], ['[[', 'Link to an entry']]

const CODES: Record<string, string> = { Slash: '/', Period: '.', Comma: ',', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Equal: '=', Minus: '-', Semicolon: ';', Quote: "'", Backquote: '`' }
const SHIFTED: Record<string, string> = { '?': '/', '>': '.', '<': ',', '{': '[', '}': ']', '|': '\\', '+': '=', _: '-', '&': '7', '*': '8', '(': '9', ')': '0' }
/**
 * Names a key press the way the table does. Option changes the character a key types (Option+2 is ™) and Shift changes symbols,
 * so those go by the key's position. Letters go by what they type, for other layouts.
 */
export function press(e: Pick<KeyboardEvent, 'key' | 'code' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>, onApple = apple): string {
  const code = e.code ?? ''
  let k = e.key === 'Esc' ? 'Escape' : e.key
  if (/^[a-z]$/i.test(k)) k = k.toLowerCase()
  else if (k.length === 1 || k === 'Dead') k = /^Digit\d$/.test(code) ? code[5] : CODES[code] ?? (/^Key[A-Z]$/.test(code) ? code[3].toLowerCase() : SHIFTED[k] ?? k)
  return [(onApple ? e.metaKey : e.ctrlKey) && 'Mod', (onApple ? e.ctrlKey : e.metaKey) && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', k].filter(Boolean).join('-')
}
const sorted = (key: string) => { const p = key.split(/-(?=.)/), k = p.pop()!; return [...['Mod', 'Ctrl', 'Alt', 'Shift'].filter((m) => p.includes(m)), k].join('-') }
export const KEYS = new Map(COMMANDS.flatMap((c) => (c.keys ?? []).map((k) => [sorted(k), c] as const)))
export const byId = (id: string) => COMMANDS.find((c) => c.id === id)!

const GLYPH: Record<string, string> = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Escape: 'esc', PageUp: 'Page Up', PageDown: 'Page Down', ...(apple ? { Mod: '⌘', Ctrl: '⌃', Alt: '⌥', Shift: '⇧', Enter: '↩', Backspace: '⌫', Tab: '⇥' } : { Mod: 'Ctrl', Ctrl: 'Win' }) }
export function show(key: string): string {
  const p = key.split(/-(?=.)/), k = p.pop()!, mods = (apple ? ['Ctrl', 'Alt', 'Shift', 'Mod'] : ['Mod', 'Ctrl', 'Alt', 'Shift']).filter((m) => p.includes(m))
  return [...mods.map((m) => GLYPH[m] ?? m), GLYPH[k] ?? (k.length === 1 ? k.toUpperCase() : k)].join(apple ? '' : '+')
}
export const keyFor = (id: string) => { const k = byId(id).keys?.[0]; return k ? show(k) : '' }
