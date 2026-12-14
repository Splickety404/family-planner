-- Run once in Supabase's SQL Editor, after both sign-ins exist.
-- Replace the CAPITAL words there, not in this file: this repository is public.
do $$
declare h uuid; a uuid; b uuid;
begin
  select id into a from auth.users where lower(email) = lower('FIRST_EMAIL');
  select id into b from auth.users where lower(email) = lower('SECOND_EMAIL');
  if a is null or b is null then raise exception 'One of those emails has no sign-in yet. Nothing was changed.'; end if;
  if exists (select 1 from public.members where user_id in (a, b)) then raise exception 'A household already exists. Nothing was changed.'; end if;
  insert into public.households (name) values ('HOUSEHOLD_NAME') returning id into h;
  insert into public.members (household_id, user_id, display_name, color, role)
  values (h, a, 'FIRST_NAME', 'sage', 'owner'), (h, b, 'SECOND_NAME', 'blush', 'owner');
end $$;
