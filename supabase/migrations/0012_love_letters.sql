-- Love letters between a household's owners. Only the writer and the reader can see one. Run once in Supabase's SQL Editor.
begin;

create table public.love_letters (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households on delete cascade,
  from_id uuid not null references public.members on delete cascade,
  to_id uuid not null references public.members on delete cascade,
  text text not null check (length(text) between 1 and 10000),
  paper text not null default 'blush' check (length(paper) <= 20),
  written_at timestamptz not null default now(),
  opened_at timestamptz,
  check (from_id <> to_id)
);
create index on public.love_letters (to_id);
create index on public.love_letters (from_id);

alter table public.love_letters enable row level security;
create policy "writer and reader see it" on public.love_letters for select to authenticated using (private.is_self(from_id) or private.is_self(to_id));
create policy "owners write to each other" on public.love_letters for insert to authenticated with check (
  private.is_self(from_id) and opened_at is null
  and exists (select 1 from public.members m where m.id = from_id and m.household_id = love_letters.household_id and m.role = 'owner')
  and exists (select 1 from public.members m where m.id = to_id and m.household_id = love_letters.household_id and m.role = 'owner'));
create policy "the reader opens it" on public.love_letters for update to authenticated using (private.is_self(to_id)) with check (private.is_self(to_id));
create policy "the writer can take back a sealed one" on public.love_letters for delete to authenticated using (private.is_self(from_id) and opened_at is null);
-- Nobody can reword a letter: opening it is the only change allowed.
revoke all on public.love_letters from anon, authenticated;
grant select, insert, delete on public.love_letters to authenticated;
grant update (opened_at) on public.love_letters to authenticated;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.love_letters;
  end if;
end $$;

commit;
