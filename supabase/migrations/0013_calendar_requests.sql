-- Repeats such as "the 2nd Sunday". Run once in Supabase's SQL Editor.
begin;

-- 1 to 4 = first to fourth, -1 = last. The weekday is in repeat_days. Empty = the same date each time.
alter table public.events add column if not exists repeat_nth int
  check (repeat_nth is null or (repeat_nth in (1, 2, 3, 4, -1) and repeat_unit in ('month', 'year') and cardinality(repeat_days) = 1));

commit;
