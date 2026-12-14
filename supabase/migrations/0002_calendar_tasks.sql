-- Calendar, tasks, and each person's Home layout.
begin;

alter table public.households
  add column both_color text not null default 'gold',
  add column holidays text[] not null default array['newyear','mlk','presidents','easter','mothers','memorial','juneteenth','fathers','july4','labor','halloween','veterans','thanksgiving','christmaseve','christmas','newyearseve'];
grant update (both_color, holidays) on public.households to authenticated;

create table public.event_types (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households on delete cascade,
  name text not null check (length(name) between 1 and 40),
  icon text not null default 'star',
  color text,                       -- empty = use the person's color
  position int not null default 0,
  created_at timestamptz not null default now(),
  unique (household_id, id)
);

create table public.events (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households on delete cascade,
  title text not null check (length(title) between 1 and 200),
  starts_on date not null,
  ends_on date not null,
  start_time time,                  -- empty = all day
  end_time time,
  type_id uuid,
  member_ids uuid[] not null default '{}',
  color text,                       -- empty = use the type's color, then the person's
  icon text,
  location text not null default '',
  notes text not null default '',
  guests text not null default '',
  travel_minutes int check (travel_minutes between 1 and 1440),
  repeat_unit text check (repeat_unit in ('day','week','month','year')),
  repeat_every int not null default 1 check (repeat_every between 1 and 99),
  repeat_days int[] not null default '{}' check (repeat_days <@ array[0,1,2,3,4,5,6]),
  repeat_until date,
  skipped date[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_on >= starts_on),
  check (start_time is not null or end_time is null),
  check (ends_on > starts_on or end_time is null or end_time >= start_time),
  unique (household_id, id),
  foreign key (household_id, type_id) references public.event_types (household_id, id) on delete set null (type_id)
);

create table public.task_lists (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households on delete cascade,
  name text not null check (length(name) between 1 and 60),
  position int not null default 0,
  created_at timestamptz not null default now(),
  unique (household_id, id)
);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households on delete cascade,
  list_id uuid,
  title text not null check (length(title) between 1 and 200),
  notes text not null default '',
  due date,
  member_ids uuid[] not null default '{}',
  priority text not null default 'medium' check (priority in ('low','medium','high')),
  repeat_unit text check (repeat_unit in ('day','week','month','year')),
  repeat_every int not null default 1 check (repeat_every between 1 and 99),
  repeat_days int[] not null default '{}' check (repeat_days <@ array[0,1,2,3,4,5,6]),
  repeat_until date,
  repeat_from text not null default 'due' check (repeat_from in ('due','done')),
  repeat_anchor date,               -- keeps the pattern when one occurrence is moved
  event_id uuid,
  event_date date,
  done_at timestamptz,
  done_by uuid references public.members on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (repeat_unit is null or due is not null),
  unique (household_id, id),
  foreign key (household_id, list_id) references public.task_lists (household_id, id) on delete set null (list_id),
  foreign key (household_id, event_id) references public.events (household_id, id) on delete set null (event_id)
);

create table public.task_steps (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households on delete cascade,
  task_id uuid not null,
  title text not null check (length(title) between 1 and 200),
  done boolean not null default false,
  position int not null default 0,
  foreign key (household_id, task_id) references public.tasks (household_id, id) on delete cascade
);

-- One row per person. Nobody else can read or change it.
create table public.member_prefs (
  id uuid primary key references public.members on delete cascade,
  widgets jsonb not null default '[["next",1],["today",1],["soon",2]]'
);

create index on public.event_types (household_id);
create index on public.events (household_id);
create index on public.task_lists (household_id);
create index on public.tasks (household_id);
create index on public.task_steps (household_id, task_id);

create function private.touch() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end $$;
create trigger touch before update on public.events for each row execute function private.touch();
create trigger touch before update on public.tasks for each row execute function private.touch();

-- Starting lists and event types, for households made before or after this.
create function private.seed_household(h uuid) returns void language plpgsql set search_path = '' as $$
begin
  insert into public.task_lists (household_id, name) values (h, 'Household');
  insert into public.event_types (household_id, name, icon, position) values
    (h,'Family','house',0),(h,'School','school',1),(h,'Health','heart',2),(h,'Work','briefcase',3),
    (h,'Social','gift',4),(h,'Activity','ball',5),(h,'Birthday','cake',6),(h,'Pets','paw',7);
end $$;
create function private.on_new_household() returns trigger language plpgsql security definer set search_path = '' as $$
begin perform private.seed_household(new.id); return new; end $$;
create trigger seed after insert on public.households for each row execute function private.on_new_household();
select private.seed_household(id) from public.households;

create function private.on_new_member() returns trigger language plpgsql security definer set search_path = '' as $$
begin insert into public.member_prefs (id) values (new.id); return new; end $$;
create trigger prefs after insert on public.members for each row execute function private.on_new_member();
insert into public.member_prefs (id) select id from public.members;

revoke all on function private.touch(), private.seed_household(uuid), private.on_new_household(), private.on_new_member() from public, authenticated;

-- Access: the section decides, through private.can().
do $$
declare t text; s text;
begin
  foreach t in array array['event_types','events','task_lists','tasks','task_steps'] loop
    s := case when t in ('event_types','events') then 'calendar' else 'tasks' end;
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "view" on public.%I for select to authenticated using (private.can(household_id, %L, ''view''))', t, s);
    execute format('create policy "add" on public.%I for insert to authenticated with check (private.can(household_id, %L, ''edit''))', t, s);
    execute format('create policy "change" on public.%I for update to authenticated using (private.can(household_id, %L, ''edit'')) with check (private.can(household_id, %L, ''edit''))', t, s, s);
    execute format('create policy "remove" on public.%I for delete to authenticated using (private.can(household_id, %L, ''edit''))', t, s);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

alter table public.member_prefs enable row level security;
create policy "own only" on public.member_prefs for select to authenticated using (private.is_self(id));
create policy "change own" on public.member_prefs for update to authenticated using (private.is_self(id)) with check (private.is_self(id));
revoke all on public.member_prefs from anon, authenticated;
grant select, update (widgets) on public.member_prefs to authenticated;

-- Live updates between phones.
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.households, public.members, public.member_prefs,
      public.event_types, public.events, public.task_lists, public.tasks, public.task_steps;
  end if;
end $$;

commit;
