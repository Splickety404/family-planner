-- Google Calendar copy. Run once in Supabase's SQL Editor.
begin;

alter table public.households
  add column if not exists google_calendar_id text,   -- the shared calendar the app copies to
  add column if not exists time_zone text,
  add column if not exists google_synced_at timestamptz,
  add column if not exists google_problem text;

-- Events added in Google. The app shows them but can't change them.
create table if not exists public.google_events (
  id text primary key,
  household_id uuid not null references public.households on delete cascade,
  title text not null default '',
  starts_on date not null,
  ends_on date not null,
  start_time time,
  end_time time,
  location text not null default '',
  notes text not null default '',
  link text not null default ''
);
create index if not exists google_events_household on public.google_events (household_id);
alter table public.google_events enable row level security;
drop policy if exists "view" on public.google_events;
create policy "view" on public.google_events for select to authenticated using (private.can(household_id, 'calendar', 'view'));
revoke all on public.google_events from anon, authenticated;
grant select on public.google_events to authenticated;

-- What was last sent to Google, so only real changes are sent again. Not visible to the app.
create table if not exists private.google_pushed (
  event_id uuid primary key,
  household_id uuid not null references public.households on delete cascade,
  hash text not null,               -- the exact text last sent
  etag text not null
);
alter table private.google_pushed enable row level security;
revoke all on private.google_pushed from public, anon, authenticated;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'google_events') then
    alter publication supabase_realtime add table public.google_events;
  end if;
end $$;

commit;
