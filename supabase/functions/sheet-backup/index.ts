// Copies the household's data into its Google Sheet. Runs every night, and when an owner taps Back up now.
import postgres from 'npm:postgres@3.4.7'
import { call, cors, GoogleError, googleToken, reply, robot as readRobot, signedIn } from '../_shared/google.ts'
import { shared, explain, missingTabs, moreRows, tabs, TITLES, type Data } from './tabs.ts'

declare const Deno: { env: { get(k: string): string | undefined }; serve(h: (r: Request) => Promise<Response>): void }

const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { prepare: false, max: 2, idle_timeout: 20 })
const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets/'

async function backup(household: string): Promise<string> {
  const [h] = await sql`select id, name, google_sheet_id, time_zone from public.households where id = ${household}`
  if (!h?.google_sheet_id) return 'not connected'
  const fail = async (problem: string) => { await sql`update public.households set backup_problem = ${problem} where id = ${household}`; return problem }
  const robot = readRobot()
  if (!robot) return fail('The robot’s key is missing from Supabase’s secrets.')
  const d = (k: string) => sql`to_char(${sql(k)}, 'YYYY-MM-DD')`, t = (k: string) => sql`to_char(${sql(k)}, 'HH24:MI')`
  const data: Data = {
    household: h as unknown as Data['household'],
    members: await sql`select * from public.members where household_id = ${household}`,
    event_types: await sql`select * from public.event_types where household_id = ${household}`,
    events: await sql`select *, ${d('starts_on')} starts_on, ${d('ends_on')} ends_on, ${t('start_time')} start_time, ${t('end_time')} end_time, ${d('repeat_until')} repeat_until,
      array(select to_char(x, 'YYYY-MM-DD') from unnest(skipped) x) skipped from public.events where household_id = ${household}`,
    task_lists: await sql`select * from public.task_lists where household_id = ${household}`,
    tasks: await sql`select *, ${d('due')} due, ${d('repeat_until')} repeat_until, to_char(done_at at time zone ${h.time_zone ?? 'UTC'}, 'YYYY-MM-DD') done_at from public.tasks where household_id = ${household}`,
    task_steps: await sql`select * from public.task_steps where household_id = ${household}`,
    google_events: await sql`select *, ${d('starts_on')} starts_on, ${d('ends_on')} ends_on, ${t('start_time')} start_time, ${t('end_time')} end_time from public.google_events where household_id = ${household}`,
    budget_groups: await sql`select * from public.budget_groups where household_id = ${household}`,
    budget_items: await sql`select * from public.budget_items where household_id = ${household}`,
    budget_plans: await sql`select *, ${d('month')} as month from public.budget_plans where household_id = ${household}`,
    budget_moves: await sql`select *, ${d('month')} as month from public.budget_moves where household_id = ${household}`,
    transactions: await sql`select *, ${d('month')} as month, ${d('date')} as date from public.transactions where household_id = ${household}`,
  }
  const made = new Date().toLocaleString('en-US', { timeZone: h.time_zone ?? 'UTC', dateStyle: 'medium', timeStyle: 'short' })
  try {
    const access = await googleToken(robot, 'https://www.googleapis.com/auth/spreadsheets'), base = SHEETS + encodeURIComponent(h.google_sheet_id)
    const check = async (r: Response) => { if (!r.ok) throw new GoogleError(r.status, 'sheet'); return r.json() }
    const filled = tabs(shared(data), made)
    const look = async () => (await check(await call(access, base + '?fields=sheets.properties(sheetId,title,gridProperties.rowCount)'))).sheets.map((x: { properties: { sheetId: number; title: string } }) => x.properties)
    const edit = async (requests: unknown[]) => { if (requests.length) await check(await call(access, base + ':batchUpdate', { method: 'POST', body: JSON.stringify({ requests }) })) }
    await edit(missingTabs(await look()))
    await edit(moreRows(await look(), filled))
    await check(await call(access, base + '/values:batchClear', { method: 'POST', body: JSON.stringify({ ranges: TITLES.map((x) => `'${x}'`) }) }))
    // RAW keeps every entry as plain text, so a title starting with "=" is never treated as a formula.
    await check(await call(access, base + '/values:batchUpdate', { method: 'POST', body: JSON.stringify({ valueInputOption: 'RAW', data: filled.map((x) => ({ range: `'${x.title}'!A1`, values: x.rows })) }) }))
    await sql`update public.households set backup_at = now(), backup_problem = null where id = ${household}`
    return 'copied'
  } catch (e) {
    if (e instanceof GoogleError) return fail(explain(e.status, robot.client_email))
    throw e
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors })
  if (req.method !== 'POST') return reply({ error: 'Use POST.' }, 405)
  try {
    // The nightly schedule proves itself with the key only the database knows; it backs up every household.
    const key = req.headers.get('x-backup-key')
    if (key) {
      const [k] = await sql`select key from private.backup_key`
      if (!k || k.key !== key) return reply({ error: 'Not allowed.' }, 403)
      const all = await sql`select id from public.households where google_sheet_id is not null`
      const results = []
      for (const h of all) results.push(await backup(h.id).catch((e) => { console.error(e); return 'failed' }))
      return reply({ results })
    }
    // Otherwise, an owner pressing Back up now.
    const user = await signedIn(req)
    if (!user) return reply({ error: 'Sign in first.' }, 401)
    const [m] = await sql`select household_id from public.members where user_id = ${user} and role = 'owner' limit 1`
    if (!m) return reply({ error: 'Only owners can start a backup.' }, 403)
    return reply({ result: await backup(m.household_id) })
  } catch (e) { console.error(e); return reply({ error: 'Backup failed. It will try again tonight.' }, 500) }
})
