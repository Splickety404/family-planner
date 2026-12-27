// Made-up world for development only: open /worlds/?demo
import type { Remote, Saved } from './store.ts'
import type { Entry, Version, World } from './types.ts'

export function demoRemote(): Remote {
  const w = window as unknown as { demoOffline?: boolean; demoRows?: Map<string, Entry> }, stamp = () => new Date().toISOString(), at = stamp()
  let world: World = { id: 'w', member_id: 'm', name: 'The Salt Coast', description: 'A cold trading coast where maps are contraband.', types: ['character', 'location', 'faction'], rev: 1, updated_at: at }
  const e = (id: string, type: string, name: string, tags: string, content: string): [string, Entry] => [id, { id, world_id: 'w', member_id: 'm', type, name, tags, content, image: '', skip_links: [], deleted_at: null, rev: 1, created_at: at, updated_at: at }]
  const rows = w.demoRows = new Map([
    e('e1', 'character', 'Mara Venn', 'captain, exile', '<h2>Early life</h2><p>Mara grew up in the lanes behind Saltmere, where her mother mended nets and sold weather. She learned to read water before letters.</p><p>By twenty she was sailing for the Saltmere Guard, and by thirty she had stolen a ship from them.</p><h2>Now</h2><p>She keeps to the <a href="#entry:e3" class="entry-link" data-entry-id="e3">Glass Shoals</a>, where nobody follows.</p><ul><li><p>Owes a debt to the ferrymen</p></li><li><p>Never sleeps ashore</p></li></ul>'),
    e('e2', 'location', 'Saltmere', 'harbor, north', '<p>A harbor town built on its own older self. The lower streets flood twice a month, and people simply move upstairs.</p>'),
    e('e3', 'location', 'The Glass Shoals', 'sea, hazard', '<p>Shallows that ring like bells at low tide.</p>'),
    e('e4', 'faction', 'Saltmere Guard', 'north', '<p>Half navy, half customs house.</p>'),
  ])
  const versions: Version[] = []
  const on = <A extends unknown[], T>(fn: (...a: A) => T, down: T) => async (...a: A): Promise<T> => { await new Promise((ok) => setTimeout(ok, 120)); return w.demoOffline ? down : structuredClone(fn(...a)) }
  return {
    member: on<[], string | null | undefined>(() => 'm', undefined), world: on<[string], World | null | undefined>(() => world, undefined),
    addWorld: on<[World], Saved>(() => 'conflict', 'retry'), saveWorld: on<[string, number, object], Saved>((_i, rev, row) => { if (rev !== world.rev) return 'conflict'; world = { ...world, ...row, rev: rev + 1, updated_at: stamp() }; return world }, 'retry'),
    changed: on<[string, string], Entry[] | undefined>((_w, since) => [...rows.values()].filter((r) => r.updated_at >= since), undefined), ids: on<[string], string[] | undefined>(() => [...rows.keys()], undefined),
    entry: on<[string], Entry | null | undefined>((id) => rows.get(id) ?? null, undefined),
    add: on<[Entry], Saved>((r) => { if (rows.has(r.id)) return 'conflict'; const n = { ...r, rev: 1, updated_at: stamp() }; rows.set(r.id, n); return n }, 'retry'),
    save: on<[string, number, object], Saved>((id, rev, row) => { const r = rows.get(id); if (!r || r.rev !== rev) return 'conflict'; if ('content' in row) versions.unshift({ id: crypto.randomUUID(), entry_id: id, name: r.name, content: r.content, reason: 'edit', saved_at: stamp() }); const n = { ...r, ...row, rev: rev + 1, updated_at: stamp() }; rows.set(id, n); return n }, 'retry'),
    remove: on<[string], boolean>((id) => rows.delete(id) || true, false), versions: on<[string], Version[] | undefined>((id) => versions.filter((v) => v.entry_id === id), undefined),
    keep: on<[Parameters<Remote['keep']>[0]], boolean>((v) => { versions.unshift({ ...v, id: crypto.randomUUID(), saved_at: stamp() }); return true }, false),
  }
}
