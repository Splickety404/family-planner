-- World Builder: one person's private writing. Run once in Supabase's SQL Editor.
-- Unlike the rest of the planner, nobody else in the household can read or change any of it.
begin;

create table public.worlds (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null unique references public.members on delete cascade,  -- one world each
  name text not null default '' check (length(name) <= 200),
  description text not null default '' check (length(description) <= 20000),
  types text[] not null default array['character','location'] check (cardinality(types) between 1 and 100),
  rev int not null default 1,
  updated_at timestamptz not null default clock_timestamp(),
  unique (id, member_id)
);

create table public.world_entries (
  id uuid primary key default gen_random_uuid(),
  world_id uuid not null,
  member_id uuid not null,
  type text not null default '' check (length(type) <= 60),
  name text not null check (length(name) between 1 and 300),
  tags text not null default '' check (length(tags) <= 2000),
  content text not null default '' check (length(content) <= 5000000),
  image text not null default '' check (length(image) <= 3000000 and (image = '' or image ~ '^(https?:|data:image/)')),
  skip_links uuid[] not null default '{}',   -- link suggestions turned down here
  deleted_at timestamptz,                    -- set = in the trash
  rev int not null default 1,                -- goes up with every save, so two devices can't silently overwrite each other
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default clock_timestamp(),
  unique (id, member_id),
  foreign key (world_id, member_id) references public.worlds (id, member_id) on delete cascade
);
create index on public.world_entries (world_id, updated_at);

-- Earlier versions of each article.
create table public.world_versions (
  id uuid primary key default gen_random_uuid(),
  entry_id uuid not null,
  member_id uuid not null,
  name text not null,
  content text not null check (length(content) <= 5000000),
  reason text not null default 'edit' check (reason in ('edit','conflict')),
  saved_at timestamptz not null default clock_timestamp(),
  foreign key (entry_id, member_id) references public.world_entries (id, member_id) on delete cascade
);
create index on public.world_versions (entry_id, saved_at desc);

create function private.world_rev() returns trigger language plpgsql set search_path = '' as $$
begin new.rev = old.rev + 1; new.updated_at = clock_timestamp(); return new; end $$;
create trigger rev before update on public.worlds for each row execute function private.world_rev();
create trigger rev before update on public.world_entries for each row execute function private.world_rev();

-- Autosave runs every few seconds, so keep what an article was at most once every ten minutes, and the newest 60.
create function private.keep_world_version() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.content <> '' and not exists (select 1 from public.world_versions v where v.entry_id = old.id and v.reason = 'edit' and v.saved_at > now() - interval '10 minutes') then
    insert into public.world_versions (entry_id, member_id, name, content) values (old.id, old.member_id, old.name, old.content);
    delete from public.world_versions where id in (select v.id from public.world_versions v where v.entry_id = old.id order by v.saved_at desc offset 60);
  end if;
  return new;
end $$;
create trigger keep after update on public.world_entries for each row when (old.content is distinct from new.content) execute function private.keep_world_version();
revoke all on function private.world_rev(), private.keep_world_version() from public, authenticated;

do $$
declare t text;
begin
  foreach t in array array['worlds','world_entries','world_versions'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "own only" on public.%I for all to authenticated using (private.is_self(member_id)) with check (private.is_self(member_id))', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
grant select, insert, update on public.worlds to authenticated;
grant select, insert, update, delete on public.world_entries to authenticated;
grant select, insert on public.world_versions to authenticated;

commit;
