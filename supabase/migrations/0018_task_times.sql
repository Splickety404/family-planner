-- An optional time of day and reminder for tasks. Run once in Supabase's SQL Editor.
begin;

alter table public.tasks add column if not exists due_time time;
-- Minutes before the time it's due. Empty = no reminder.
alter table public.tasks add column if not exists remind_minutes integer check (remind_minutes between 0 and 40320);

commit;
