// Sends reminders to phones. The schedule calls it every 5 minutes; people call it to get set up or send a test.
import postgres from 'npm:postgres@3.4.7'
import { cors, reply, signedIn } from '../_shared/google.ts'
import { localDate } from '../_shared/dates.ts'
import { makeKeys, push, type Device, type Keys } from '../_shared/push.ts'
import { due, news, type Ev, type News, type Message, type Person, type Todo } from './when.ts'

declare const Deno: { env: { get(k: string): string | undefined }; serve(h: (r: Request) => Promise<Response>): void }

const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { prepare: false, max: 2, idle_timeout: 20 })
const SUBJECT = 'https://splickety404.github.io/family-planner/'

async function keys(): Promise<Keys> {
  const [k] = await sql`select public_key, private_jwk from private.push_keys`
  if (k) return { publicKey: k.public_key, privateJwk: k.private_jwk }
  const made = await makeKeys()
  await sql`insert into private.push_keys (public_key, private_jwk) values (${made.publicKey}, ${sql.json(made.privateJwk as Record<string, string>)}) on conflict do nothing`
  return keys()
}

/** Sends to every phone of each person. Phones that have turned reminders off are forgotten. */
async function deliver(k: Keys, to: string[], message: Omit<Message, 'to'>): Promise<number> {
  if (!to.length) return 0
  const devices = await sql`select id, endpoint, p256dh, auth from public.push_devices where member_id = any(${to}::uuid[])`
  let sent = 0
  for (const d of devices) {
    const status = await push(d as unknown as Device, { title: message.title, body: message.body, url: message.url, tag: message.key }, k, SUBJECT).catch(() => 0)
    if (status === 404 || status === 410) await sql`delete from public.push_devices where id = ${d.id}`
    else if (status >= 200 && status < 300) sent++
    else console.error('push failed', status)
  }
  return sent
}

async function run() {
  const now = new Date(), from = new Date(+now - 15 * 60000), k = await keys()
  let sent = 0
  for (const h of await sql`select id, time_zone from public.households where time_zone is not null`) {
    const people = await sql`select m.id, m.user_id, m.display_name, coalesce(p.event_reminders, true) event_reminders, coalesce(p.morning_summary, true) morning_summary, coalesce(p.event_news, true) event_news
      from public.members m left join public.member_prefs p on p.id = m.id where m.household_id = ${h.id}` as unknown as Person[]
    if (!people.some((p) => p.user_id)) continue
    // Taken off the list as it's read, so nothing is announced twice. Events deleted since are left out.
    const fresh = await sql`with taken as (delete from private.event_news where household_id = ${h.id} returning *)
      select t.id::text, t.event_id, t.by_id, t.added, e.title, to_char(e.starts_on, 'YYYY-MM-DD') starts_on, to_char(e.start_time, 'HH24:MI') start_time
      from taken t join public.events e on e.id = t.event_id where t.at > now() - interval '1 day' order by t.id` as unknown as News[]
    if (fresh.length) {
      const readers = await sql`select m.id from public.members m left join public.member_access a on a.member_id = m.id and a.section = 'calendar'
        where m.household_id = ${h.id} and (m.role = 'owner' or a.level >= 'view')`
      for (const m of news(fresh, readers.map((r) => r.id as string), people, localDate(now, h.time_zone))) sent += await deliver(k, m.to, m)
    }
    const events = await sql`select id, title, member_ids, remind_minutes, location, travel_minutes, repeat_unit, repeat_every, repeat_days, repeat_nth,
      to_char(starts_on, 'YYYY-MM-DD') starts_on, to_char(ends_on, 'YYYY-MM-DD') ends_on, to_char(start_time, 'HH24:MI') start_time, to_char(repeat_until, 'YYYY-MM-DD') repeat_until,
      array(select to_char(x, 'YYYY-MM-DD') from unnest(skipped) x) skipped from public.events where household_id = ${h.id} and remind_minutes is not null` as unknown as Ev[]
    const todos = await sql`select id, title, to_char(due, 'YYYY-MM-DD') due, done_at, member_ids,
      left(to_jsonb(t)->>'due_time', 5) due_time, (to_jsonb(t)->>'remind_minutes')::int remind_minutes from public.tasks t where household_id = ${h.id} and done_at is null and due is not null` as unknown as Todo[]
    for (const m of due(now, from, h.time_zone, events, todos, people)) {
      // Claim it first, so two runs never send the same reminder.
      const [claimed] = await sql`insert into private.sent_reminders (key) values (${m.key}) on conflict do nothing returning key`
      if (claimed) sent += await deliver(k, m.to, m)
    }
  }
  await sql`delete from private.sent_reminders where sent_at < now() - interval '14 days'`
  return sent
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors })
  if (req.method !== 'POST') return reply({ error: 'Use POST.' }, 405)
  try {
    const key = req.headers.get('x-backup-key')
    if (key) {
      const [k] = await sql`select key from private.backup_key`
      if (!k || k.key !== key) return reply({ error: 'Not allowed.' }, 403)
      return reply({ sent: await run() })
    }
    const user = await signedIn(req)
    if (!user) return reply({ error: 'Sign in first.' }, 401)
    const [me] = await sql`select id from public.members where user_id = ${user} limit 1`
    if (!me) return reply({ error: 'Not in a household.' }, 403)
    const { action } = await req.json().catch(() => ({}))
    if (action === 'key') return reply({ key: (await keys()).publicKey })
    if (action === 'test') {
      const sent = await deliver(await keys(), [me.id], { key: 'test:' + Date.now(), title: 'Reminders are on', body: 'This phone will get event reminders and the 8 am task summary.', url: './#more' })
      return reply({ sent })
    }
    return reply({ error: 'Unknown request.' }, 400)
  } catch (e) { console.error(e); return reply({ error: 'Reminders had a problem. They will try again.' }, 500) }
})
