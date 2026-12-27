import type { SupabaseClient } from '@supabase/supabase-js'
import type { Remote, Saved } from './store.ts'
import type { Entry, Version, World } from './types.ts'

const PAGE = 200
type Failure = { code?: string; message: string } | null
const outcome = (error: Failure, status: number, data: { rev: number; updated_at: string }[] | null): Saved =>
  !error ? data?.[0] ?? 'conflict' : error.code === '23505' ? 'conflict' : !status || status >= 500 || [401, 404, 408, 429].includes(status) ? 'retry' : { refused: error.message }

export function supabaseRemote(db: SupabaseClient, user: string): Remote {
  const back = 'rev,updated_at'
  return {
    async member() { const { data, error } = await db.from('members').select('id').eq('user_id', user).order('created_at').limit(1); return error ? undefined : data[0]?.id ?? null },
    async world(member) { const { data, error } = await db.from('worlds').select('*').eq('member_id', member).maybeSingle(); return error ? undefined : data as World | null },
    async addWorld({ rev: _r, updated_at: _u, ...row }) { const r = await db.from('worlds').insert(row).select(back); return outcome(r.error, r.status, r.data) },
    async saveWorld(id, rev, row) { const r = await db.from('worlds').update(row).eq('id', id).eq('rev', rev).select(back); return outcome(r.error, r.status, r.data) },
    async changed(world, since) {
      const all: Entry[] = []
      for (let from = 0; ; from += PAGE) {
        let q = db.from('world_entries').select('*').eq('world_id', world)
        if (since) q = q.gte('updated_at', since)
        const { data, error } = await q.order('id').range(from, from + PAGE - 1)
        if (error) return undefined
        all.push(...data as Entry[])
        if (data.length < PAGE) return all
      }
    },
    async ids(world) {
      const all: string[] = []
      for (let from = 0; ; from += 1000) {
        const { data, error } = await db.from('world_entries').select('id').eq('world_id', world).order('id').range(from, from + 999)
        if (error) return undefined
        all.push(...data.map((r) => r.id as string))
        if (data.length < 1000) return all
      }
    },
    async entry(id) { const { data, error } = await db.from('world_entries').select('*').eq('id', id).maybeSingle(); return error ? undefined : data as Entry | null },
    async add({ rev: _r, updated_at: _u, ...row }) { const r = await db.from('world_entries').insert(row).select(back); return outcome(r.error, r.status, r.data) },
    async save(id, rev, row) { const r = await db.from('world_entries').update(row).eq('id', id).eq('rev', rev).select(back); return outcome(r.error, r.status, r.data) },
    async remove(id) { return !(await db.from('world_entries').delete().eq('id', id)).error },
    async versions(id) { const { data, error } = await db.from('world_versions').select('id,entry_id,name,content,reason,saved_at').eq('entry_id', id).order('saved_at', { ascending: false }).limit(60); return error ? undefined : data as Version[] },
    async keep(v) { return !(await db.from('world_versions').insert(v)).error },
  }
}
