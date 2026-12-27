// World Builder export files. Reads files made by the original app too.
import type { Entry, Fields, World } from './types.ts'

export type File = { world: { name: string; description: string }; types: string[]; entries: Record<string, unknown>[] }
const s = (v: unknown) => typeof v === 'string' ? v : Array.isArray(v) ? v.join(', ') : ''
const LINK = /(#entry:|data-entry-id=")([^"'\s>&]*)/g
export const relink = (html: string, ids: Map<string, string>) => html.replace(LINK, (all, start: string, id: string) => ids.has(id) ? start + ids.get(id) : all)

export const exportFile = (w: World, entries: Entry[]) => ({
  exportedAt: new Date().toISOString(), world: { name: w.name, description: w.description }, types: w.types,
  entries: entries.map((e) => ({ id: e.id, type: e.type, name: e.name, tags: e.tags, content: e.content, imageUrl: e.image, createdAt: e.created_at, updatedAt: e.updated_at })),
})
export const fileName = (world: string) => (world.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'world') + '-export.json'

export function readFile(text: string): File | string {
  let d: any
  try { d = JSON.parse(text) } catch { return 'That file isn’t valid JSON.' }
  if (!d || !Array.isArray(d.entries)) return 'That doesn’t look like a World Builder export.'
  const types = (Array.isArray(d.types) ? d.types : s(d.types).split(',')).map((t: unknown) => s(t).trim()).filter(Boolean)
  return { world: { name: s(d.world?.name), description: s(d.world?.description) }, types, entries: d.entries.filter((e: unknown) => e && typeof e === 'object') }
}

/** Gives entries new ids and points the links between them at those. Entries that are already here, unchanged, are skipped. */
export function planImport(file: File, have: Entry[], newId: () => string = () => crypto.randomUUID()) {
  const key = (type: string, name: string, tags: string, content: string) => JSON.stringify([type, name, tags, content.replace(LINK, '$1')])
  const known = new Map(have.filter((e) => !e.deleted_at).map((e) => [key(e.type, e.name, e.tags, e.content), e.id])), ids = new Map<string, string>()
  const add: { id: string; row: Partial<Fields> }[] = []
  let skipped = 0
  for (const raw of file.entries) {
    const row = { type: s(raw.type).trim() || 'character', name: s(raw.name).trim().slice(0, 300) || 'Untitled', tags: s(raw.tags), content: s(raw.content) }
    const already = known.get(key(row.type, row.name, row.tags, row.content)), id = already ?? newId(), image = s(raw.imageUrl)
    if (raw.id != null) ids.set(String(raw.id), id)
    if (already) skipped++
    else add.push({ id, row: { ...row, image: /^(https?:|data:image\/)/.test(image) ? image : '' } })
  }
  for (const a of add) a.row.content = relink(a.row.content!, ids)
  return { add, skipped, types: [...new Set([...file.types, ...add.map((a) => a.row.type!)])] }
}
