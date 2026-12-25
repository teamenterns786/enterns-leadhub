alter table public.profiles
  add column if not exists employee_management_state text;

update public.profiles
set employee_management_state = case
  when status = 'active' then 'active'
  else 'inactive'
end
where employee_management_state is null;

alter table public.profiles
  alter column employee_management_state set default 'active',
  alter column employee_management_state set not null;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.profiles'::regclass
      and conname = 'profiles_employee_management_state_check'
  ) then
    alter table public.profiles
      add constraint profiles_employee_management_state_check
      check (employee_management_state in ('active', 'inactive', 'frozen', 'deleted'));
  end if;
end;
$$;
