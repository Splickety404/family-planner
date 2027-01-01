-- Workouts: the exercises or intervals kept on a task, and the sets each person logs. Run once in Supabase's SQL Editor.
begin;

alter table public.tasks add column if not exists workout jsonb
  check (workout is null or (jsonb_typeof(workout) = 'object' and workout->>'kind' in ('strength', 'timed') and length(workout::text) <= 40000));

-- Beeps and spoken commands during a workout.
alter table public.member_prefs add column if not exists workout_sound boolean not null default true;
grant update (workout_sound) on public.member_prefs to authenticated;

-- One row for each time a person does a workout. It doesn't point at the task, so deleting a task keeps the history.
create table if not exists public.workout_logs (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households on delete cascade,
  member_id uuid not null references public.members on delete cascade,
  plan text not null check (length(plan) between 1 and 60),
  day date not null,
  sets jsonb not null default '{}' check (jsonb_typeof(sets) = 'object' and length(sets::text) <= 20000)
);
create index if not exists workout_logs_member on public.workout_logs (member_id);

-- Only the person who logged it can see or change it.
alter table public.workout_logs enable row level security;
drop policy if exists "own only" on public.workout_logs;
drop policy if exists "add own" on public.workout_logs;
drop policy if exists "change own" on public.workout_logs;
drop policy if exists "remove own" on public.workout_logs;
create policy "own only" on public.workout_logs for select to authenticated using (private.is_self(member_id));
create policy "add own" on public.workout_logs for insert to authenticated with check (private.is_self(member_id) and private.can(household_id, 'tasks', 'edit'));
create policy "change own" on public.workout_logs for update to authenticated using (private.is_self(member_id)) with check (private.is_self(member_id));
create policy "remove own" on public.workout_logs for delete to authenticated using (private.is_self(member_id));
revoke all on public.workout_logs from anon, authenticated;
grant select, insert, delete, update (sets) on public.workout_logs to authenticated;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'workout_logs') then
    alter publication supabase_realtime add table public.workout_logs;
  end if;
end $$;

commit;
