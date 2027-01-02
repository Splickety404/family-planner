import type { SupabaseClient } from '@supabase/supabase-js'
import type { Push, Remote, Result } from './store.ts'
import { TABLES, type Op, type TableName } from './types.ts'

const PAGE = 1000
const tidy = (r: Record<string, unknown>) => {
  for (const k of ['start_time', 'end_time', 'due_time']) if (typeof r[k] === 'string') r[k] = (r[k] as string).slice(0, 5)
  return r
}

const fromB64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
const within = <T>(ms: number, p: Promise<T>) => Promise.race([p, new Promise<null>((ok) => setTimeout(() => ok(null), ms))])

/** Turning reminders on and off for this phone. */
function phonePush(db: SupabaseClient): Push {
  const registration = () => 'serviceWorker' in navigator ? within(5000, navigator.serviceWorker.ready) : Promise.resolve(null)
  const save = (member: string, sub: PushSubscription) => {
    const j = sub.toJSON()
    return db.from('push_devices').upsert({ member_id: member, endpoint: sub.endpoint, p256dh: j.keys!.p256dh, auth: j.keys!.auth, label: /iPhone/.test(navigator.userAgent) ? 'iPhone' : /iPad/.test(navigator.userAgent) ? 'iPad' : 'Browser' }, { onConflict: 'endpoint', ignoreDuplicates: true })
  }
  return {
    async state(member) {
      if (!('PushManager' in window) || !('Notification' in window)) {
        const apple = /iPhone|iPad/.test(navigator.userAgent), installed = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone
        return apple && !installed ? 'install' : 'unsupported'
      }
      if (Notification.permission === 'denied') return 'denied'
      const reg = await registration(), sub = await reg?.pushManager.getSubscription()
      if (!reg) return 'unsupported'
      if (sub) { void save(member, sub); return 'on' } // puts the phone back on the list if it was dropped
      return 'off'
    },
    async enable(member) {
      // Asking first keeps this inside the tap, which iPhones require.
      if (await Notification.requestPermission() !== 'granted') return 'Notifications weren’t allowed. You can allow them in Settings.'
      const reg = await registration()
      if (!reg) return 'Reminders aren’t available here.'
      const { data, error } = await db.functions.invoke('reminders', { body: { action: 'key' } })
      if (error || !data?.key) return 'Couldn’t reach the reminders. Check your connection and try again.'
      const sub = await reg.pushManager.getSubscription() ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromB64u(data.key) })
      const saved = await save(member, sub)
      return saved.error ? 'Couldn’t save this phone. Try again.' : 'Reminders are on for this phone'
    },
    async disable() {
      const sub = await (await registration())?.pushManager.getSubscription()
      if (!sub) return
      await within(4000, Promise.resolve(db.from('push_devices').delete().eq('endpoint', sub.endpoint)))
      await sub.unsubscribe()
    },
    async test() {
      const { data, error } = await db.functions.invoke('reminders', { body: { action: 'test' } })
      if (error) return 'Couldn’t reach the reminders. Check your connection and try again.'
      return data?.sent ? 'Test sent. It should arrive in a few seconds.' : 'No phones are set up to receive it yet.'
    },
  }
}

export function supabaseRemote(db: SupabaseClient): Remote {
  // Google is only asked while the household is still linked to it.
  let timer: ReturnType<typeof setTimeout> | undefined, last = 0, linked = false
  const calendar = (now = false) => {
    clearTimeout(timer)
    if (!linked) return
    timer = setTimeout(() => { last = Date.now(); void db.functions.invoke('calendar-sync', { body: {} }).catch(() => {}) }, now ? 0 : 1500)
  }
  return {
    push: phonePush(db),
    calendar,
    async unlinkGoogle() {
      const { data, error } = await db.functions.invoke('calendar-sync', { body: { action: 'unlink' } })
      if (error) { const said = await (error as { context?: Response }).context?.json?.().catch(() => null); return { problem: said?.error ?? 'Couldn’t reach the planner’s server. Check your connection and try again.' } }
      return data?.unlinked || data?.problem ? data : { problem: 'The server hasn’t been updated for this yet, so nothing was changed.' }
    },
    async backup() {
      const { data, error } = await db.functions.invoke('sheet-backup', { body: {} })
      if (error) return 'Couldn’t reach the backup. Check your connection and try again.'
      return data?.result === 'copied' ? 'Backed up to the Sheet' : String(data?.result ?? data?.error ?? 'Backup finished')
    },
    async bank(action, token) {
      const { data, error } = await db.functions.invoke('bank-sync', { body: { action, token } })
      if (!error) return data ?? {}
      const said = await (error as { context?: Response }).context?.json?.().catch(() => null)
      return { error: said?.error ?? 'Couldn’t reach the bank check. Check your connection and try again.' }
    },
    async fetch(table: TableName) {
      const all: Record<string, unknown>[] = []
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await db.from(table).select('*').order('id').range(from, from + PAGE - 1)
        if (error) return error.code === 'PGRST205' ? [] : null // a table whose database step hasn't been run yet
        all.push(...data.map(tidy))
        if (data.length < PAGE) {
          if (table === 'households') { const was = linked; linked = all.some((h) => h.google_calendar_id); if (linked && !was) calendar(true) }
          return all
        }
      }
    },
    async send(op: Op): Promise<Result> {
      const t = db.from(op.table)
      const { error, status } = await (op.kind === 'insert' ? t.upsert(op.row!, { onConflict: 'id', ignoreDuplicates: true })
        : op.kind === 'update' ? t.update(op.row!).eq('id', op.id) : t.delete().eq('id', op.id))
      if (!error) return 'ok'
      return !status || status >= 500 || [401, 404, 408, 429].includes(status) ? 'retry' : 'refused'
    },
    async addMany(table, rows) {
      for (let i = 0; i < rows.length; i += 500) {
        const { error } = await db.from(table).upsert(rows.slice(i, i + 500), { onConflict: 'id', ignoreDuplicates: true })
        if (error) return false
      }
      return true
    },
    async pages(receipt) { const { data } = await db.from('receipt_files').select('pages').eq('id', receipt).maybeSingle(); return data?.pages ?? null },
    watch(changed, connected) {
      let channel = db.channel('household')
      for (const table of TABLES) channel = channel.on('postgres_changes', { event: '*', schema: 'public', table }, () => changed(table))
      channel.subscribe((status) => { if (status === 'SUBSCRIBED') connected() })
      const wake = () => { if (document.visibilityState === 'visible') { connected(); if (Date.now() - last > 120000) calendar(true) } }
      addEventListener('online', wake)
      document.addEventListener('visibilitychange', wake)
      return () => { void db.removeChannel(channel); removeEventListener('online', wake); document.removeEventListener('visibilitychange', wake) }
    },
  }
}
