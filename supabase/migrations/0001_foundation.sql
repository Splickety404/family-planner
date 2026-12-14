-- Households, the people in them, and what each person may see.
-- Every later table uses private.can() so access is enforced by the database, not the screens.
begin;

create schema if not exists private;
revoke all on schema private from public;

create type public.section as enum ('calendar', 'tasks', 'shopping', 'budget', 'home');
create type public.access_level as enum ('none', 'view', 'edit'); -- order matters: none < view < edit

create table public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 80),
  created_at timestamptz not null default now()
);

create table public.members (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households on delete cascade,
  user_id uuid references auth.users on delete set null,
  display_name text not null check (length(display_name) between 1 and 40),
  color text not null default 'sage',
  role text not null default 'helper' check (role in ('owner', 'helper')),
  created_at timestamptz not null default now(),
  unique (household_id, user_id)
);
create index on public.members (user_id);

-- Owners have full access. Helpers get only what is listed here.
create table public.member_access (
  member_id uuid not null references public.members on delete cascade,
  section public.section not null,
  level public.access_level not null default 'none',
  primary key (member_id, section)
);

create function private.is_member(h uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members m where m.household_id = h and m.user_id = (select auth.uid()))
$$;

create function private.is_owner(h uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members m where m.household_id = h and m.user_id = (select auth.uid()) and m.role = 'owner')
$$;

create function private.can(h uuid, s public.section, needed public.access_level) returns boolean
language sql stable security definer set search_path = '' as $$
  select needed <> 'none' and exists (
    select 1 from public.members m
    left join public.member_access a on a.member_id = m.id and a.section = s
    where m.household_id = h and m.user_id = (select auth.uid())
      and (m.role = 'owner' or a.level >= needed))
$$;

create function private.owns_member(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members t where t.id = target and private.is_owner(t.household_id))
$$;

create function private.is_self(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members t where t.id = target and t.user_id = (select auth.uid()))
$$;

revoke all on all functions in schema private from public;
grant usage on schema private to authenticated;
grant execute on all functions in schema private to authenticated;

alter table public.households enable row level security;
alter table public.members enable row level security;
alter table public.member_access enable row level security;

create policy "members see their household" on public.households for select to authenticated using (private.is_member(id));
create policy "owners rename their household" on public.households for update to authenticated using (private.is_owner(id)) with check (private.is_owner(id));

create policy "members see each other" on public.members for select to authenticated using (private.is_member(household_id));
create policy "owners add members" on public.members for insert to authenticated with check (private.is_owner(household_id));
create policy "owners edit members" on public.members for update to authenticated using (private.is_owner(household_id)) with check (private.is_owner(household_id));

create policy "see own access, owners see all" on public.member_access for select to authenticated using (private.is_self(member_id) or private.owns_member(member_id));
create policy "owners add access" on public.member_access for insert to authenticated with check (private.owns_member(member_id));
create policy "owners edit access" on public.member_access for update to authenticated using (private.owns_member(member_id)) with check (private.owns_member(member_id));

-- Nothing for signed-out visitors, and only the needed actions for signed-in people.
revoke all on public.households, public.members, public.member_access from anon, authenticated;
grant select on public.households, public.members, public.member_access to authenticated;
grant update (name) on public.households to authenticated;
grant insert on public.members, public.member_access to authenticated;
grant update (display_name, color, role) on public.members to authenticated;
grant update (level) on public.member_access to authenticated;

commit;
