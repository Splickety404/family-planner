-- Receipts waiting to be sorted into the budget. Run once in Supabase's SQL Editor.
begin;

create table public.receipts (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households on delete cascade,
  store text not null check (length(store) between 1 and 60),
  ref text not null default '',            -- the store's order or receipt number
  bought_on date,
  total int check (total >= 0),            -- empty until the receipt has been read
  lines jsonb not null default '[]' check (jsonb_typeof(lines) = 'array'),
  question text not null default '',
  added_at timestamptz not null default now(),
  sorted_at timestamptz,
  check (sorted_at is null or (total is not null and bought_on is not null))
);
create unique index on public.receipts (household_id, store, ref) where ref <> '';

-- Pictures of receipts, kept only until they're sorted.
create table public.receipt_files (
  id uuid primary key references public.receipts on delete cascade,
  household_id uuid not null references public.households on delete cascade,
  pages text[] not null check (cardinality(pages) between 1 and 20 and pg_column_size(pages) < 8000000)
);

do $$
declare t text;
begin
  foreach t in array array['receipts','receipt_files'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "view" on public.%I for select to authenticated using (private.can(household_id, ''budget'', ''view''))', t);
    execute format('create policy "add" on public.%I for insert to authenticated with check (private.can(household_id, ''budget'', ''edit''))', t);
    execute format('create policy "change" on public.%I for update to authenticated using (private.can(household_id, ''budget'', ''edit'')) with check (private.can(household_id, ''budget'', ''edit''))', t);
    execute format('create policy "remove" on public.%I for delete to authenticated using (private.can(household_id, ''budget'', ''edit''))', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.receipts;
  end if;
end $$;

create function private.drop_receipt_file() returns trigger language plpgsql security definer set search_path = '' as $$
begin delete from public.receipt_files where id = new.id; return new; end $$;
revoke all on function private.drop_receipt_file() from public, authenticated;
create trigger drop_file after update on public.receipts for each row when (new.sorted_at is not null) execute function private.drop_receipt_file();

-- Lets the sorter read waiting receipts and suggest categories. It opens nothing else.
create table private.sorter_key (
  household_id uuid primary key references public.households on delete cascade,
  key text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
);
alter table private.sorter_key enable row level security;
revoke all on private.sorter_key from public, anon, authenticated;
insert into private.sorter_key (household_id) select id from public.households;

commit;

select key from private.sorter_key;
