-- Tasks that only the people they belong to can see. Run once in Supabase's SQL Editor.
begin;

alter table public.tasks add column if not exists personal boolean;

-- Everyone sees a task unless it says otherwise. Workouts start out private to whoever they're for.
create or replace function private.task_privacy() returns trigger language plpgsql set search_path = '' as $$
begin
  new.personal := coalesce(new.personal, new.workout is not null and cardinality(new.member_ids) > 0);
  return new;
end $$;
revoke all on function private.task_privacy() from public, authenticated;
drop trigger if exists privacy on public.tasks;
create trigger privacy before insert or update on public.tasks for each row execute function private.task_privacy();

-- Puts the tasks there are now at those same starting points. Only ones never set are touched, so running this twice is safe.
update public.tasks set personal = null where personal is null;
alter table public.tasks alter column personal set not null;
alter table public.tasks drop constraint if exists personal_has_someone;
alter table public.tasks add constraint personal_has_someone check (not personal or cardinality(member_ids) > 0);

create or replace function private.sees_task(personal boolean, member_ids uuid[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select not personal or exists (select 1 from public.members m where m.id = any(member_ids) and m.user_id = (select auth.uid()))
$$;
revoke all on function private.sees_task(boolean, uuid[]) from public;
grant execute on function private.sees_task(boolean, uuid[]) to authenticated;

-- These narrow the rules already there; they never let anyone see more.
drop policy if exists "private ones" on public.tasks;
create policy "private ones" on public.tasks as restrictive for all to authenticated
  using (private.sees_task(personal, member_ids)) with check (private.sees_task(personal, member_ids));
-- A step is seen by whoever can see its task.
drop policy if exists "with its task" on public.task_steps;
create policy "with its task" on public.task_steps as restrictive for all to authenticated
  using (exists (select 1 from public.tasks t where t.id = task_id)) with check (exists (select 1 from public.tasks t where t.id = task_id));

commit;
