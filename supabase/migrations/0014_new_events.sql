-- Who added each event, and the newest one each person has been shown, for the calendar's "just added" animation. Run once in Supabase's SQL Editor.
begin;

-- Empty for older events, and for any the server adds itself.
alter table public.events add column if not exists added_by uuid references public.members on delete set null;
-- Starts now, so nothing from before counts as new.
alter table public.member_prefs add column if not exists events_seen_at timestamptz not null default now();
grant update (events_seen_at) on public.member_prefs to authenticated;

-- The database fills this in, whatever the app sends.
create or replace function private.stamp_event() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  select m.id into new.added_by from public.members m where m.household_id = new.household_id and m.user_id = (select auth.uid());
  return new;
end $$;
revoke all on function private.stamp_event() from public, anon, authenticated;
drop trigger if exists stamp on public.events;
create trigger stamp before insert on public.events for each row execute function private.stamp_event();

commit;
