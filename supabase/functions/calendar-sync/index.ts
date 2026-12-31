// Copies the household's events to its Google calendar, and Google's own events back for the app to show.
// Runs on Supabase. The robot's key comes from the GOOGLE_SERVICE_ACCOUNT secret and never leaves the server.
import postgres from 'npm:postgres@3.4.7'
import { call as callGoogle, cors, GoogleError, googleToken, reply, robot as readRobot, signedIn } from '../_shared/google.ts'
import { keep, keepCopies, lost, SAVE, type FullItem } from './keep.ts'
import { addDays, localDate } from '../_shared/dates.ts'
import { explain, fromGoogle, plan, type AppEvent, type GoogleItem, type Master, type Mirror, type Pushed } from './plan.ts'

declare const Deno: { env: { get(k: string): string | undefined }; serve(h: (r: Request) => Promise<Response>): void }

const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { prepare: false, max: 2, idle_timeout: 20 })
const API = 'https://www.googleapis.com/calendar/v3/calendars/'

function google(access: string, calendar: string) {
  const call = (_where: string, path: string, init: RequestInit = {}) => callGoogle(access, API + encodeURIComponent(calendar) + path, init)
  const list = async (where: string, query: Record<string, string>) => {
    const items: GoogleItem[] = []
    for (let page = ''; ;) {
      const r = await call(where, '/events?' + new URLSearchParams({ ...query, maxResults: '2500', ...(page && { pageToken: page }) }))
      if (!r.ok) throw new GoogleError(r.status, where)
      const body = await r.json(); items.push(...body.items); if (!(page = body.nextPageToken)) return items
    }
  }
  return { call, list }
}

async function sync(household: string) {
  const robot = readRobot()
  return await sql.begin(async (tx) => {
    // One sync at a time per household: a second phone waits, then sees the finished state.
    await tx`select pg_advisory_xact_lock(hashtext(${'calendar-sync:' + household}))`
    const [h] = await tx`select id, google_calendar_id, time_zone, both_color from public.households where id = ${household}`
    if (!h?.google_calendar_id) return 'not connected'
    const fail = async (problem: string) => { await tx`update public.households set google_problem = ${problem} where id = ${household}`; return problem }
    if (!robot?.private_key) return fail('The robot’s key is missing from Supabase’s secrets.')
    if (!h.time_zone) return fail('The household’s time zone isn’t set.')
    try {
      const g = google(await googleToken(robot!, 'https://www.googleapis.com/auth/calendar'), h.google_calendar_id), tz = h.time_zone as string
      const events = (await tx`select *, to_char(starts_on, 'YYYY-MM-DD') starts_on, to_char(ends_on, 'YYYY-MM-DD') ends_on, to_char(start_time, 'HH24:MI') start_time, to_char(end_time, 'HH24:MI') end_time,
        to_char(repeat_until, 'YYYY-MM-DD') repeat_until, array(select to_char(d, 'YYYY-MM-DD') from unnest(skipped) d) skipped from public.events where household_id = ${household}`) as unknown as AppEvent[]
      const types = await tx`select id, color from public.event_types where household_id = ${household}`, people = await tx`select id, color from public.members where household_id = ${household}`
      const look = { types: new Map(types.map((t) => [t.id, t.color])), people: new Map(people.map((p) => [p.id, p.color])), both: h.both_color }
      const masters = (await g.list('reading', { privateExtendedProperty: 'planner=' + household, showDeleted: 'true' })).map((m) => ({ id: m.id, status: m.status ?? 'confirmed', etag: (m as unknown as Master).etag }))
      const pushed = (await tx`select event_id, hash, etag from private.google_pushed where household_id = ${household}`) as unknown as Pushed[]
      const steps = plan(events, masters, pushed, look, tz)
      let sent = 0
      for (const step of steps) {
        if (step.kind === 'delete') {
          const r = await g.call('removing', '/events/' + step.id, { method: 'DELETE' })
          if (!r.ok && r.status !== 404 && r.status !== 410) throw new GoogleError(r.status, 'removing')
        } else {
          let r = step.kind === 'insert' ? await g.call('adding', '/events', { method: 'POST', body: JSON.stringify(step.body) }) : null
          if (!r || r.status === 409) r = await g.call('updating', '/events/' + step.body.id, { method: 'PUT', body: JSON.stringify(step.body) })
          if (!r.ok) throw new GoogleError(r.status, step.kind === 'insert' ? 'adding' : 'updating')
          const etag = (await r.json()).etag as string
          await tx`insert into private.google_pushed values (${step.event.id}, ${household}, ${step.hash}, ${etag}) on conflict (event_id) do update set hash = excluded.hash, etag = excluded.etag`
        }
        sent++
      }
      await tx`delete from private.google_pushed where household_id = ${household} and not (event_id = any(${events.map((e) => e.id)}::uuid[]))`

      // Google's own events, a few months back and a year ahead.
      const day = 864e5, from = new Date(Date.now() - 90 * day).toISOString(), to = new Date(Date.now() + 400 * day).toISOString()
      const mirror = (await g.list('reading', { singleEvents: 'true', timeMin: from, timeMax: to, timeZone: tz })).map(fromGoogle).filter((x): x is Mirror => !!x)
      const old = new Map((await tx`select id, title, to_char(starts_on, 'YYYY-MM-DD') starts_on, to_char(ends_on, 'YYYY-MM-DD') ends_on, to_char(start_time, 'HH24:MI') start_time,
        to_char(end_time, 'HH24:MI') end_time, location, notes, link from public.google_events where household_id = ${household}`).map((r) => [r.id, JSON.stringify(r)]))
      const fields = ['id', 'title', 'starts_on', 'ends_on', 'start_time', 'end_time', 'location', 'notes', 'link'] as const
      const changed = mirror.filter((m) => old.get(m.id) !== JSON.stringify(Object.fromEntries(fields.map((f) => [f, m[f]]))))
      if (changed.length) await tx`insert into public.google_events ${tx(changed.map((m) => ({ ...m, household_id: household })))} on conflict (id) do update set
        title = excluded.title, starts_on = excluded.starts_on, ends_on = excluded.ends_on, start_time = excluded.start_time, end_time = excluded.end_time, location = excluded.location, notes = excluded.notes, link = excluded.link`
      const gone = [...old.keys()].filter((id) => !mirror.some((m) => m.id === id))
      if (gone.length) await tx`delete from public.google_events where household_id = ${household} and id = any(${gone})`
      await tx`update public.households set google_synced_at = now(), google_problem = null where id = ${household}`
      return `sent ${sent}, read ${mirror.length}`
    } catch (e) {
      if (e instanceof GoogleError) return fail(explain(e.status, e.where, robot!.client_email))
      throw e
    }
  })
}

/** Leaves Google for good. Its events become the planner's own, all in one step: if anything goes wrong, nothing changes. */
async function unlink(household: string): Promise<{ unlinked?: true; kept?: number; ends?: string[]; problem?: string }> {
  const robot = readRobot()
  return await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext(${'calendar-sync:' + household}))`
    const [h] = await tx`select google_calendar_id, time_zone from public.households where id = ${household}`
    if (!h?.google_calendar_id) return { unlinked: true as const, kept: 0, ends: [] }
    if (!robot?.private_key || !h.time_zone) return { problem: 'The planner can’t read Google right now, so nothing was changed.' }
    const tz = h.time_zone as string, day = 864e5, now = Date.now(), at = (n: number) => new Date(now + n * day).toISOString()
    try {
      const g = google(await googleToken(robot, 'https://www.googleapis.com/auth/calendar'), h.google_calendar_id)
      const items = await g.list('reading', { timeZone: tz }) as FullItem[]
      const copies = await g.list('reading', { singleEvents: 'true', timeMin: at(-90), timeMax: at(400), timeZone: tz }) as FullItem[]
      const today = localDate(new Date(now), tz), { events, split } = await keep(items, copies, { from: addDays(today, -87), to: addDays(today, 397) }, household, tz), ends: string[] = []
      for (const id of split) {
        const each: FullItem[] = []
        for (let page = ''; ;) {
          const r = await g.call('reading', `/events/${encodeURIComponent(id)}/instances?` + new URLSearchParams({ maxResults: '2500', timeMax: at(3 * 365), timeZone: tz, ...(page && { pageToken: page }) }))
          if (!r.ok) throw new GoogleError(r.status, 'reading')
          const body = await r.json(); each.push(...body.items); if (!(page = body.nextPageToken)) break
        }
        const kept = await keepCopies(each, household)
        events.push(...kept)
        if (kept.some((e) => e.starts_on > addDays(today, 2 * 365))) ends.push(kept[0].title)
      }
      // Everything Google shows has to be there before Google goes.
      const gone = lost(copies, events)
      if (gone.length) throw new Error(`${gone.length} events would be lost`)
      for (let i = 0; i < events.length; i += 500) await tx.unsafe(SAVE, [JSON.stringify(events.slice(i, i + 500))])
      await tx`delete from public.google_events where household_id = ${household}`
      await tx`delete from private.google_pushed where household_id = ${household}`
      await tx`update public.households set google_calendar_id = null, google_synced_at = null, google_problem = null where id = ${household}`
      return { unlinked: true as const, kept: events.length, ends }
    } catch (e) {
      if (e instanceof GoogleError) return { problem: explain(e.status, e.where, robot.client_email) + ' Nothing was changed.' }
      throw e
    }
  })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors })
  if (req.method !== 'POST') return reply({ error: 'Use POST.' }, 405)
  const user = await signedIn(req)
  if (!user) return reply({ error: 'Sign in first.' }, 401)
  // Anyone in the household who can see the calendar may ask for a sync; it only ever copies the household's own events.
  const [m] = await sql`select m.household_id, m.role from public.members m left join public.member_access a on a.member_id = m.id and a.section = 'calendar'
    where m.user_id = ${user} and (m.role = 'owner' or a.level in ('view', 'edit')) limit 1`
  if (!m) return reply({ error: 'No calendar access.' }, 403)
  const { action } = await req.json().catch(() => ({}))
  if (action === 'unlink') {
    if (m.role !== 'owner') return reply({ error: 'Only the household’s owners can do this.' }, 403)
    try { return reply(await unlink(m.household_id)) } catch (e) { console.error(e); return reply({ error: 'Something went wrong, so nothing was changed.' }, 500) }
  }
  try { return reply({ result: await sync(m.household_id) }) } catch (e) { console.error(e); return reply({ error: 'Sync failed. It will try again.' }, 500) }
})
