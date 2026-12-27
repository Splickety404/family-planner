// What an article can contain. Everything shown or saved passes through this, so scripts, styles and odd links never get in.
import { DOMParser as Parser, DOMSerializer, Schema, type Mark, type Node, type NodeSpec } from 'prosemirror-model'
import { tableNodes } from 'prosemirror-tables'

const SAFE_LINK = /^(https?:|mailto:|tel:|#entry:)/i, SAFE_IMAGE = /^(https?:|data:image\/|wb-image:)/i
export const entryIn = (href: unknown) => typeof href === 'string' && href.startsWith('#entry:') ? href.slice(7) : null
const li = { content: 'paragraph block*' }

export const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { content: 'inline*', group: 'block', parseDOM: [{ tag: 'p' }], toDOM: () => ['p', 0] },
    heading: { attrs: { level: { default: 2 } }, content: 'inline*', group: 'block', defining: true, parseDOM: [1, 2, 3, 4, 5, 6].map((level) => ({ tag: 'h' + level, attrs: { level } })), toDOM: (n) => ['h' + n.attrs.level, 0] },
    blockquote: { content: 'block+', group: 'block', defining: true, parseDOM: [{ tag: 'blockquote' }], toDOM: () => ['blockquote', 0] },
    horizontal_rule: { group: 'block', parseDOM: [{ tag: 'hr' }], toDOM: () => ['hr'] },
    code_block: { content: 'text*', marks: '', group: 'block', code: true, defining: true, parseDOM: [{ tag: 'pre', preserveWhitespace: 'full' }], toDOM: () => ['pre', ['code', 0]] },
    ordered_list: { content: 'list_item+', group: 'block', attrs: { order: { default: 1 } }, parseDOM: [{ tag: 'ol', getAttrs: (d) => ({ order: +(d.getAttribute('start') ?? 1) || 1 }) }], toDOM: (n) => n.attrs.order === 1 ? ['ol', 0] : ['ol', { start: n.attrs.order }, 0] },
    bullet_list: { content: 'list_item+', group: 'block', parseDOM: [{ tag: 'ul' }], toDOM: () => ['ul', 0] },
    list_item: { ...li, defining: true, parseDOM: [{ tag: 'li' }], toDOM: () => ['li', 0] },
    image: {
      inline: true, group: 'inline', draggable: true, attrs: { src: {}, alt: { default: null }, title: { default: null }, width: { default: null }, height: { default: null } },
      parseDOM: [{ tag: 'img[src]', getAttrs: (d) => SAFE_IMAGE.test(d.getAttribute('src')!) && Object.fromEntries(['src', 'alt', 'title', 'width', 'height'].map((k) => [k, d.getAttribute(k)])) }],
      toDOM: (n) => ['img', n.attrs],
    },
    hard_break: { inline: true, group: 'inline', selectable: false, linebreakReplacement: true, parseDOM: [{ tag: 'br' }], toDOM: () => ['br'] },
    text: { group: 'inline' },
    // No buttons for these, but tables pasted into older articles stay intact.
    ...tableNodes({ tableGroup: 'block', cellContent: 'block+', cellAttributes: {} }) as Record<string, NodeSpec>,
  },
  marks: {
    link: {
      attrs: { href: {}, title: { default: null } }, inclusive: false,
      parseDOM: [{ tag: 'a[href]', getAttrs: (d) => { const href = d.getAttribute('href')!.trim(); return SAFE_LINK.test(href) && { href, title: d.getAttribute('title') } } }],
      toDOM: (m) => { const id = entryIn(m.attrs.href); return ['a', { href: m.attrs.href, ...(id ? { class: 'entry-link', 'data-entry-id': id } : { rel: 'noreferrer' }), title: m.attrs.title }, 0] },
    },
    strong: { parseDOM: [{ tag: 'strong' }, { tag: 'b:not([style*="font-weight:normal"])' }, { style: 'font-weight', getAttrs: (v) => /^(bold(er)?|[6-9]\d\d)$/.test(v) && null }], toDOM: () => ['strong', 0] },
    em: { parseDOM: [{ tag: 'em' }, { tag: 'i' }, { style: 'font-style=italic' }], toDOM: () => ['em', 0] },
    underline: { parseDOM: [{ tag: 'u' }, { style: 'text-decoration', getAttrs: (v) => /underline/.test(v) && null }], toDOM: () => ['u', 0] },
    strike: { parseDOM: [{ tag: 's' }, { tag: 'strike' }, { tag: 'del' }, { style: 'text-decoration', getAttrs: (v) => /line-through/.test(v) && null }], toDOM: () => ['s', 0] },
    highlight: { parseDOM: [{ tag: 'mark' }], toDOM: () => ['mark', 0] },
    superscript: { excludes: 'subscript superscript', parseDOM: [{ tag: 'sup' }], toDOM: () => ['sup', 0] },
    subscript: { excludes: 'subscript superscript', parseDOM: [{ tag: 'sub' }], toDOM: () => ['sub', 0] },
    code: { parseDOM: [{ tag: 'code' }], toDOM: () => ['code', 0] },
  },
})
const parser = Parser.fromSchema(schema), writer = DOMSerializer.fromSchema(schema)
// DOMParser's documents never run scripts or load images, so untrusted text is safe to read this way.
const inert = (html: string) => new DOMParser().parseFromString('<body>' + html, 'text/html').body
export const parse = (html: string): Node => parser.parse(inert(html))
/** Text with single line breaks inside a paragraph kept as they are. */
export const toDom = (n: Node) => writer.serializeFragment(n.content)
export function toHtml(n: Node): string { const box = document.implementation.createHTMLDocument('').createElement('div'); box.append(writer.serializeFragment(n.content, { document: box.ownerDocument })); return box.innerHTML }
export const isEmpty = (n: Node) => !n.textContent.trim() && !has(n, (x) => x.type.name === 'image' || x.type.name === 'horizontal_rule')
export const has = (n: Node, test: (x: Node) => boolean) => { let yes = false; n.descendants((x) => { yes ||= test(x); return !yes }); return yes }
export const contentOf = (n: Node) => isEmpty(n) ? '' : toHtml(n)
export const linkOf = (marks: readonly Mark[]) => marks.find((m) => m.type.name === 'link')
export const plain = (n: Node) => n.textBetween(0, n.content.size, '\n', (x) => x.type.name === 'hard_break' ? '\n' : '').trim()
export const plainText = (html: string) => { try { return plain(parse(html)) } catch { return '' } }
