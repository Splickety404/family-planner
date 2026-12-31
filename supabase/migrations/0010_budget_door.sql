-- Lets Claude update the budget from this project's folder, with a key. Run once in Supabase's SQL Editor.
-- It opens the budget tables of one household: read, add and change. It can't delete, and it can't see banks, receipts, calendar or tasks.
begin;

create table private.budget_key (
  household_id uuid primary key references public.households on delete cascade,
  key text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
);
alter table private.budget_key enable row level security;
revoke all on private.budget_key from public, anon, authenticated;
insert into private.budget_key (household_id) select id from public.households;

create function private.budget_door(k text) returns uuid language plpgsql stable security definer set search_path = '' as $$
declare h uuid;
begin
  select household_id into h from private.budget_key where key = k and length(k) = 64;
  if h is null then raise exception 'Not allowed.' using errcode = '42501'; end if;
  return h;
end $$;
revoke all on function private.budget_door(text) from public, anon, authenticated;

create function public.budget_read(k text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare h uuid := private.budget_door(k); out jsonb; t text; part jsonb;
begin
  select jsonb_build_object('id', id, 'budget_start', budget_start) into out from public.households where id = h;
  out := jsonb_build_object('household', out);
  foreach t in array array['budget_groups','budget_items','budget_months','budget_plans','budget_moves','transactions'] loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x) order by x.id), ''[]'') from public.%I x where household_id = $1', t) into part using h;
    out := out || jsonb_build_object(t, part);
  end loop;
  return out;
end $$;

-- Saves a list of { table, kind, id, row }. Either all of it is saved or none.
create function public.budget_save(k text, changes jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare h uuid := private.budget_door(k); c jsonb; r jsonb; t text; cols text; n int; added int := 0; changed int := 0;
begin
  if jsonb_typeof(changes) is distinct from 'array' or jsonb_array_length(changes) > 5000 then raise exception 'Send a list of up to 5000 changes.'; end if;
  for c in select value from jsonb_array_elements(changes) loop
    t := c->>'table';
    if t is null or t not in ('budget_groups','budget_items','budget_months','budget_plans','budget_moves','transactions') then raise exception 'That table isn''t open here.'; end if;
    if c->>'kind' is null or c->>'kind' not in ('insert','update') then raise exception 'Only adding and changing are allowed.'; end if;
    if c->>'id' is null or jsonb_typeof(c->'row') is distinct from 'object' then raise exception 'A change is missing its id or values.'; end if;
    r := (c->'row') - 'id' - 'household_id';
    if c->>'kind' = 'insert' then r := r || jsonb_build_object('id', c->>'id', 'household_id', h); end if;
    if exists (select 1 from jsonb_object_keys(r) x where not exists (select 1 from information_schema.columns i where i.table_schema = 'public' and i.table_name = t and i.column_name = x)) then raise exception 'A change names a column that doesn''t exist.'; end if;
    select string_agg(quote_ident(x), ',') into cols from jsonb_object_keys(r) x;
    if cols is null then raise exception 'A change has no values.'; end if;
    if c->>'kind' = 'insert' then
      execute format('insert into public.%1$I (%2$s) select %2$s from jsonb_populate_record(null::public.%1$I, $1) on conflict (id) do nothing', t, cols) using r;
      get diagnostics n = row_count; added := added + n;
    else
      execute format('update public.%1$I set (%2$s) = (select %2$s from jsonb_populate_record(null::public.%1$I, $1)) where id = $2 and household_id = $3', t, cols) using r, (c->>'id')::uuid, h;
      get diagnostics n = row_count;
      if n = 0 then raise exception 'Something to change isn''t here any more.'; end if;
      changed := changed + n;
    end if;
  end loop;
  return jsonb_build_object('added', added, 'changed', changed);
end $$;

revoke all on function public.budget_read(text), public.budget_save(text, jsonb) from public, anon, authenticated;
grant execute on function public.budget_read(text), public.budget_save(text, jsonb) to anon;

commit;

select key from private.budget_key;
