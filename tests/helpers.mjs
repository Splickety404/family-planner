// Runs the real database setup in an in-memory Postgres and checks who can see what.
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

export const A = '00000000-0000-0000-0000-00000000000a', B = '00000000-0000-0000-0000-00000000000b'
export const HELPER = '00000000-0000-0000-0000-00000000000c', STRANGER = '00000000-0000-0000-0000-00000000000d'
export const read = (p) => readFile(new URL(p, import.meta.url), 'utf8')

export async function setup() {
  const db = new PGlite()
  await db.exec(`create role anon; create role authenticated; create schema auth;
    grant usage on schema auth, public to anon, authenticated;
    create table auth.users (id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    insert into auth.users values ('${A}','first@example.com'),('${B}','second@example.com'),('${HELPER}','helper@example.com'),('${STRANGER}','stranger@example.com');`)
  await db.exec(await read('../supabase/migrations/0001_foundation.sql'))
  await db.exec('create publication supabase_realtime')
  const first = (await read('../supabase/setup/first-household.sql')).replace('FIRST_EMAIL', 'First@example.com').replace('SECOND_EMAIL', 'second@example.com')
  await db.exec(first)
  await db.exec(await read('../supabase/migrations/0002_calendar_tasks.sql'))
  await db.exec(await read('../supabase/migrations/0003_google_calendar.sql'))
  await db.exec(await read('../supabase/migrations/0004_sheet_backup.sql'))
  await db.exec(await read('../supabase/migrations/0005_reminders.sql'))
  await db.exec(await read('../supabase/migrations/0006_budget.sql'))
  await db.exec(await read('../supabase/migrations/0007_receipts.sql'))
  await db.exec(await read('../supabase/migrations/0009_bank.sql'))
  await db.exec(await read('../supabase/migrations/0010_budget_door.sql'))
  await db.exec(await read('../supabase/migrations/0011_requests.sql'))
  await db.exec(await read('../supabase/migrations/0012_love_letters.sql'))
  await db.exec(await read('../supabase/migrations/0013_calendar_requests.sql'))
  await db.exec(await read('../supabase/migrations/0014_new_events.sql'))
  await db.exec(await read('../supabase/migrations/0015_workouts.sql'))
  await db.exec(await read('../supabase/migrations/0016_task_weekdays.sql'))
  await db.exec(await read('../supabase/migrations/0017_private_tasks.sql'))
  await db.exec(await read('../supabase/migrations/0018_task_times.sql'))
  const as = async (uid, sql, role = 'authenticated') => {
    await db.exec(`select set_config('test.uid', '${uid}', false); set role ${role}`)
    try { return await db.query(sql) } finally { await db.exec('reset role') }
  }
  const h = (await db.query('select id from public.households')).rows[0].id
  return { db, as, h, first }
}

