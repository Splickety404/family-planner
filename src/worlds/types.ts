export type World = { id: string; member_id: string; name: string; description: string; types: string[]; rev: number; updated_at: string }
export type Entry = {
  id: string; world_id: string; member_id: string; type: string; name: string; tags: string; content: string; image: string
  skip_links: string[]; deleted_at: string | null; rev: number; created_at: string; updated_at: string
}
export type Version = { id: string; entry_id: string; name: string; content: string; reason: 'edit' | 'conflict'; saved_at: string }
/** What the writer can change on an entry. */
export type Fields = Pick<Entry, 'type' | 'name' | 'tags' | 'content' | 'image' | 'skip_links' | 'deleted_at'>
export const FIELDS = ['type', 'name', 'tags', 'content', 'image', 'skip_links', 'deleted_at'] as const
export const FIRST_TYPES = ['character', 'location']

export const tagsOf = (e: Pick<Entry, 'tags'>) => e.tags.split(',').map((t) => t.trim()).filter(Boolean)
export const titleCase = (s: string) => s.replace(/(^|\s)\S/g, (c) => c.toUpperCase())
/** A name without its leading The, A or An. */
export const bare = (name: string) => name.trim().replace(/^(the|an?)\s+/i, '')
export const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true })
export const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
