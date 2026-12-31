-- App requests: owners type what they'd like changed, and Claude's daily task reads them and answers. Run once in Supabase's SQL Editor.
begin;

create table public.app_requests (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households on delete cascade,
  asked_by uuid references public.members on delete set null,
  text text not null check (length(text) between 1 and 4000),
  status text not null default 'new' check (status in ('new','question','ready','live','declined')),
  reply text not null default '' check (length(reply) <= 2000),   -- what Claude said
  answer text not null default '' check (length(answer) <= 4000), -- what a person said back
  asked_at timestamptz not null default now()
);
create index on public.app_requests (household_id);
alter table public.app_requests enable row level security;
create policy "owners see" on public.app_requests for select to authenticated using (private.is_owner(household_id));
create policy "owners add" on public.app_requests for insert to authenticated with check (private.is_owner(household_id));
create policy "owners change" on public.app_requests for update to authenticated using (private.is_owner(household_id)) with check (private.is_owner(household_id));
create policy "owners remove" on public.app_requests for delete to authenticated using (private.is_owner(household_id));
revoke all on public.app_requests from anon, authenticated;
grant select, insert, update, delete on public.app_requests to authenticated;

-- The daily task's way in uses the sorter's key. It can read requests, and set a request's status and reply. It can't write, reword or delete one.
create function private.requests_door(k text) returns uuid language plpgsql stable security definer set search_path = '' as $$
declare h uuid;
begin
  select household_id into h from private.sorter_key where key = k and length(k) = 64;
  if h is null then raise exception 'Not allowed.' using errcode = '42501'; end if;
  return h;
end $$;
revoke all on function private.requests_door(text) from public, anon, authenticated;

create function public.requests_read(k text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare h uuid := private.requests_door(k);
begin
  return (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'from', m.display_name, 'text', r.text, 'status', r.status, 'reply', r.reply, 'answer', r.answer, 'asked_at', r.asked_at) order by r.asked_at), '[]')
    from public.app_requests r left join public.members m on m.id = r.asked_by where r.household_id = h and r.status in ('new','question','ready'));
end $$;

create function public.requests_reply(k text, request uuid, new_status text, new_reply text) returns boolean language plpgsql security definer set search_path = '' as $$
declare h uuid := private.requests_door(k);
begin
  if new_status is null or new_status not in ('question','ready','live','declined') then raise exception 'Use question, ready, live or declined.'; end if;
  update public.app_requests set status = new_status, reply = left(coalesce(new_reply, ''), 2000) where id = request and household_id = h;
  return found;
end $$;
revoke all on function public.requests_read(text), public.requests_reply(text, uuid, text, text) from public, anon, authenticated;
grant execute on function public.requests_read(text), public.requests_reply(text, uuid, text, text) to anon;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.app_requests;
  end if;
end $$;

commit;
