-- Nightly copy to a Google Sheet. Run once in Supabase's SQL Editor.
begin;

alter table public.households
  add column if not exists google_sheet_id text,
  add column if not exists backup_at timestamptz,
  add column if not exists backup_problem text;

-- A random key that only the database and the backup program know, so only the nightly schedule can start a full backup.
create table if not exists private.backup_key (
  only_one boolean primary key default true check (only_one),
  key text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
);
insert into private.backup_key default values on conflict do nothing;
alter table private.backup_key enable row level security;
revoke all on private.backup_key from public, anon, authenticated;

commit;
