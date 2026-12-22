-- The budget. Run once in Supabase's SQL Editor. All amounts are whole cents.
begin;

-- The first month planned here. Earlier months are history only.
alter table public.households add column budget_start date check (extract(day from budget_start) = 1);
grant update (budget_start) on public.households to authenticated;

create table public.budget_groups (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households on delete cascade,
  name text not null check (length(name) between 1 and 60),
  income boolean not null default false,
  position int not null default 0,
  unique (household_id, id)
);

create table public.budget_items (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households on delete cascade,
  group_id uuid not null,
  name text not null check (length(name) between 1 and 80),
  carries boolean not null default false,  -- what's left stays in the category next month
  opening int not null default 0,          -- balance when budget_start began
  hidden boolean not null default false,
  position int not null default 0,
  unique (household_id, id),
  foreign key (household_id, group_id) references public.budget_groups (household_id, id)
);

-- A row here means the month's plan is set and stays put.
create table public.budget_months (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households on delete cascade,
  month date not null check (extract(day from month) = 1),
  unique (household_id, month)
);

create table public.budget_plans (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households on delete cascade,
  item_id uuid not null,
  month date not null check (extract(day from month) = 1),
  amount int not null default 0 check (amount >= 0),
  unique (item_id, month),
  foreign key (household_id, item_id) references public.budget_items (household_id, id) on delete cascade
);

-- Overflow given to a category. Negative means the category gave some back.
create table public.budget_moves (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households on delete cascade,
  item_id uuid not null,
  month date not null check (extract(day from month) = 1),
  amount int not null check (amount <> 0),
  made_at timestamptz not null default now(),
  foreign key (household_id, item_id) references public.budget_items (household_id, id) on delete cascade
);

create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households on delete cascade,
  item_id uuid,                            -- empty = still needs a category
  month date not null check (extract(day from month) = 1), -- the budget month, which can differ from the date
  date date not null,
  merchant text not null check (length(merchant) between 1 and 200),
  amount int not null,                     -- negative = money out
  account text not null default '',
  note text not null default '',
  transfer boolean not null default false, -- between own accounts: not income or spending
  split_id uuid,                           -- parts of one purchase share this
  source text not null default 'app',
  check (not transfer or item_id is null),
  foreign key (household_id, item_id) references public.budget_items (household_id, id) on delete set null (item_id)
);

create index on public.budget_groups (household_id);
create index on public.budget_items (household_id, group_id);
create index on public.budget_plans (household_id);
create index on public.budget_moves (household_id, item_id);
create index on public.transactions (household_id, month);
create index on public.transactions (household_id, item_id);

-- Only people allowed into the budget section can read or change any of this.
do $$
declare t text;
begin
  foreach t in array array['budget_groups','budget_items','budget_months','budget_plans','budget_moves','transactions'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "view" on public.%I for select to authenticated using (private.can(household_id, ''budget'', ''view''))', t);
    execute format('create policy "add" on public.%I for insert to authenticated with check (private.can(household_id, ''budget'', ''edit''))', t);
    execute format('create policy "change" on public.%I for update to authenticated using (private.can(household_id, ''budget'', ''edit'')) with check (private.can(household_id, ''budget'', ''edit''))', t);
    execute format('create policy "remove" on public.%I for delete to authenticated using (private.can(household_id, ''budget'', ''edit''))', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

commit;
