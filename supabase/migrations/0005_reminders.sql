-- Phone reminders. Run once in Supabase's SQL Editor.
begin;

-- Minutes before the start. Negative means after midnight for all-day events (-480 = 8 am that day).
alter table public.events add column if not exists remind_minutes integer check (remind_minutes between -1440 and 40320);

alter table public.member_prefs
  add column if not exists event_reminders boolean not null default true,
  add column if not exists morning_summary boolean not null default true;
grant update (widgets, event_reminders, morning_summary) on public.member_prefs to authenticated;

-- Each phone that has turned reminders on. People see and change only their own.
create table if not exists public.push_devices (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members on delete cascade,
  endpoint text not null unique check (endpoint like 'https://%'),
  p256dh text not null,
  auth text not null,
  label text not null default '',
  created_at timestamptz not null default now()
);
alter table public.push_devices enable row level security;
drop policy if exists "own" on public.push_devices;
drop policy if exists "add own" on public.push_devices;
drop policy if exists "remove own" on public.push_devices;
create policy "own" on public.push_devices for select to authenticated using (private.is_self(member_id));
create policy "add own" on public.push_devices for insert to authenticated with check (private.is_self(member_id));
create policy "remove own" on public.push_devices for delete to authenticated using (private.is_self(member_id));
revoke all on public.push_devices from anon, authenticated;
grant select, insert, delete on public.push_devices to authenticated;

-- The app's sending keys (made by the server on first use) and which reminders already went out.
create table if not exists private.push_keys (
  only_one boolean primary key default true check (only_one),
  public_key text not null,
  private_jwk jsonb not null
);
create table if not exists private.sent_reminders (
  key text primary key,
  sent_at timestamptz not null default now()
);
alter table private.push_keys enable row level security;
alter table private.sent_reminders enable row level security;
revoke all on private.push_keys, private.sent_reminders from public, anon, authenticated;

commit;
