// Finding text in an article: Find and Replace, and mentions of other entries. Positions are ProseMirror's.
import type { Node } from 'prosemirror-model'
import { linkOf } from './schema.ts'
import type { Entry } from './types.ts'

export type Span = { from: number; to: number }
const straight = (s: string) => s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"') // same length, so positions hold

/** Every run of text, with anything that isn't plain text (images, line breaks, or links if skipped) standing in as one character each. */
function blocks(doc: Node, skipLinks: boolean, visit: (text: string, start: number, block: Node) => void) {
  doc.descendants((n, pos) => {
    if (!n.isTextblock) return true
    let text = ''
    n.forEach((x) => { text += x.isText && !(skipLinks && (linkOf(x.marks) || x.marks.some((m) => m.type.name === 'code'))) ? x.text : '\ufffc'.repeat(x.nodeSize) })
    visit(text, pos + 1, n)
    return false
  })
}

export function findText(doc: Node, query: string, opts: { matchCase?: boolean; whole?: boolean } = {}): Span[] {
  if (!query) return []
  const source = straight(query).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), word = '[\\p{L}\\p{N}_]'
  const re = new RegExp(opts.whole ? `(?<!${word})${source}(?!${word})` : source, 'gu' + (opts.matchCase ? '' : 'i')), out: Span[] = []
  blocks(doc, false, (text, start) => { for (const m of straight(text).matchAll(re)) out.push({ from: start + m.index, to: start + m.index + m[0].length }) })
  return out
}

export type Mention = Span & { id: string; name: string }
/** Exact, whole-word mentions of other entries that this article doesn't link to yet. The first of each. */
export function findMentions(doc: Node, entries: Entry[], self: string, skipped: string[]): Mention[] {
  const names = new Map<string, Entry | null>() // null = two entries share it
  const add = (name: string, e: Entry) => { if (name.length >= 3) names.set(name, names.has(name) && names.get(name) !== e ? null : e) }
  for (const e of entries) { if (e.deleted_at) continue; const name = straight(e.name.trim()), short = name.replace(/^(The|An?)\s+/, ''); add(name, e); if (short !== name) add(short, e) }
  const ordered = [...names.keys()].sort((a, b) => b.length - a.length) // so "Saltmere Guard" is never taken for "Saltmere"
  const skip = new Set([self, ...skipped]), found = new Map<string, Mention>(), isWord = (c: string | undefined) => !!c && /[\p{L}\p{N}_]/u.test(c)
  doc.descendants((n) => { const id = linkOf(n.marks)?.attrs.href; if (typeof id === 'string' && id.startsWith('#entry:')) skip.add(id.slice(7)) })
  blocks(doc, true, (raw, start, block) => {
    if (block.type.name === 'heading' || block.type.spec.code) return
    const text = straight(raw), taken: [number, number][] = []
    for (const name of ordered) for (let at = text.indexOf(name); at !== -1; at = text.indexOf(name, at + name.length)) {
      const end = at + name.length, e = names.get(name)
      if (isWord(text[at - 1]) || isWord(text[end]) || taken.some(([a, b]) => at < b && end > a)) continue
      taken.push([at, end])
      if (!e || skip.has(e.id)) continue
      const was = found.get(e.id)
      if (!was || was.from > start + at) found.set(e.id, { id: e.id, name: e.name, from: start + at, to: start + end })
    }
  })
  return [...found.values()].sort((a, b) => a.from - b.from)
}

export const countWords = (text: string) => text.match(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu)?.length ?? 0
