-- Repeats such as "the 2nd Sunday", and telling the others when someone adds or changes an event. Run once in Supabase's SQL Editor.
begin;

-- 1 to 4 = first to fourth, -1 = last. The weekday is in repeat_days. Empty = the same date each time.
alter table public.events add column if not exists repeat_nth int
  check (repeat_nth is null or (repeat_nth in (1, 2, 3, 4, -1) and repeat_unit in ('month', 'year') and cardinality(repeat_days) = 1));

alter table public.member_prefs add column if not exists event_news boolean not null default true;
grant update (event_news) on public.member_prefs to authenticated;

-- What the reminders program still has to tell people. Only the server can read it.
create table if not exists private.event_news (
  id bigint generated always as identity primary key,
  household_id uuid not null references public.households on delete cascade,
  event_id uuid not null,
  by_id uuid not null references public.members on delete cascade,
  added boolean not null,
  at timestamptz not null default now()
);
alter table private.event_news enable row level security;
revoke all on private.event_news from public, anon, authenticated;

-- Changes made by the server itself (such as copies from Google) have no person behind them, and aren't news.
create or replace function private.note_event() returns trigger language plpgsql security definer set search_path = '' as $$
declare me uuid;
begin
  select m.id into me from public.members m where m.household_id = new.household_id and m.user_id = (select auth.uid());
  if me is not null then
    insert into private.event_news (household_id, event_id, by_id, added) values (new.household_id, new.id, me, tg_op = 'INSERT');
  end if;
  return null;
end $$;
revoke all on function private.note_event() from public, anon, authenticated;
drop trigger if exists news_added on public.events;
drop trigger if exists news_changed on public.events;
create trigger news_added after insert on public.events for each row execute function private.note_event();
-- Only what matters to the others: not colors, symbols, or a reminder time.
create trigger news_changed after update on public.events for each row
  when ((old.title, old.starts_on, old.ends_on, old.start_time, old.end_time, old.location, old.member_ids, old.repeat_unit, old.repeat_every, old.repeat_days, old.repeat_nth)
    is distinct from (new.title, new.starts_on, new.ends_on, new.start_time, new.end_time, new.location, new.member_ids, new.repeat_unit, new.repeat_every, new.repeat_days, new.repeat_nth))
  execute function private.note_event();

commit;
