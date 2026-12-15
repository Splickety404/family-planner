import type { SupabaseClient } from '@supabase/supabase-js'
import type { Remote, Result } from './store.ts'
import { TABLES, type Op, type TableName } from './types.ts'

const PAGE = 1000
const tidy = (r: Record<string, unknown>) => {
  for (const k of ['start_time', 'end_time']) if (typeof r[k] === 'string') r[k] = (r[k] as string).slice(0, 5)
  return r
}

export function supabaseRemote(db: SupabaseClient): Remote {
  let timer: ReturnType<typeof setTimeout> | undefined, last = 0
  const calendar = (now = false) => {
    clearTimeout(timer)
    timer = setTimeout(() => { last = Date.now(); void db.functions.invoke('calendar-sync', { body: {} }).catch(() => {}) }, now ? 0 : 1500)
  }
  return {
    calendar,
    async backup() {
      const { data, error } = await db.functions.invoke('sheet-backup', { body: {} })
      if (error) return 'Couldn’t reach the backup. Check your connection and try again.'
      return data?.result === 'copied' ? 'Backed up to the Sheet' : String(data?.result ?? data?.error ?? 'Backup finished')
    },
    async fetch(table: TableName) {
      const all: Record<string, unknown>[] = []
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await db.from(table).select('*').order('id').range(from, from + PAGE - 1)
        if (error) return null
        all.push(...data.map(tidy))
        if (data.length < PAGE) return all
      }
    },
    async send(op: Op): Promise<Result> {
      const t = db.from(op.table)
      const { error, status } = await (op.kind === 'insert' ? t.upsert(op.row!, { onConflict: 'id', ignoreDuplicates: true })
        : op.kind === 'update' ? t.update(op.row!).eq('id', op.id) : t.delete().eq('id', op.id))
      if (!error) return 'ok'
      return !status || status >= 500 || [401, 404, 408, 429].includes(status) ? 'retry' : 'refused'
    },
    watch(changed, connected) {
      let channel = db.channel('household')
      for (const table of TABLES) channel = channel.on('postgres_changes', { event: '*', schema: 'public', table }, () => changed(table))
      channel.subscribe((status) => { if (status === 'SUBSCRIBED') connected() })
      const wake = () => { if (document.visibilityState === 'visible') { connected(); if (Date.now() - last > 120000) calendar(true) } }
      calendar(true)
      addEventListener('online', wake)
      document.addEventListener('visibilitychange', wake)
      return () => { void db.removeChannel(channel); removeEventListener('online', wake); document.removeEventListener('visibilitychange', wake) }
    },
  }
}
