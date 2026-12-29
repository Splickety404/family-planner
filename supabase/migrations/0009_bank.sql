-- Bank transactions through SimpleFIN. Run once in Supabase's SQL Editor, before publishing the app that uses it.
begin;

-- Whether banks are connected, and how the last check went.
create table public.bank_links (
  id uuid primary key references public.households on delete cascade,
  household_id uuid not null references public.households on delete cascade check (household_id = id),
  starts_on date not null,                 -- nothing earlier is brought in
  synced_at timestamptz,
  problem text
);

create table public.bank_accounts (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households on delete cascade,
  remote_key text not null,                -- SimpleFIN's own name for the account
  bank text not null default '',
  name text not null,
  balance int,                             -- cents; what's owed on a card is negative
  balance_at timestamptz,
  active boolean not null default false,   -- only chosen accounts are brought in
  unique (household_id, remote_key),
  unique (household_id, id)
);

alter table public.transactions
  add column pending boolean not null default false,  -- the bank hasn't finished it, so the amount can change
  add column bank_text text not null default '',      -- the bank's own words
  add column suggested_id uuid,                       -- a category the sorter suggests; a person files it
  add foreign key (household_id, suggested_id) references public.budget_items (household_id, id) on delete set null (suggested_id);

-- The server writes these. People who can edit the budget choose the accounts and the starting day.
do $$
declare t text;
begin
  foreach t in array array['bank_links','bank_accounts'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "view" on public.%I for select to authenticated using (private.can(household_id, ''budget'', ''view''))', t);
    execute format('create policy "change" on public.%I for update to authenticated using (private.can(household_id, ''budget'', ''edit'')) with check (private.can(household_id, ''budget'', ''edit''))', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
grant update (starts_on) on public.bank_links to authenticated;
grant update (active) on public.bank_accounts to authenticated;

-- The read-only address SimpleFIN gives us. Only the server can see it.
create table private.bank_access (
  household_id uuid primary key references public.households on delete cascade,
  url text not null check (url like 'https://%'),
  asked_at timestamptz                     -- SimpleFIN allows about 24 checks a day
);

-- Every bank transaction already dealt with, so none is added twice and deleted ones stay deleted.
create table private.bank_seen (
  account_id uuid not null references public.bank_accounts on delete cascade,
  remote_id text not null,
  tx_id uuid not null,                     -- the transaction may have been deleted since
  pending boolean not null,
  amount int not null,
  day date not null,
  merchant text not null,
  bank_text text not null,
  missing_since date,                      -- a pending one the bank stopped listing
  primary key (account_id, remote_id)
);
alter table private.bank_access enable row level security;
alter table private.bank_seen enable row level security;
revoke all on private.bank_access, private.bank_seen from public, anon, authenticated;

commit;
