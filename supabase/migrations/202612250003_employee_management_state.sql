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

create or replace function public.enforce_employee_management_state()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.role = 'admin' then
    if new.employee_management_state is distinct from 'active'
       or new.status is distinct from 'active'
       or new.employee_id is not null then
      raise exception 'The Owner/Admin profile must remain active and have no Employee ID' using errcode = '42501';
    end if;
  elsif new.employee_management_state = 'active'
        and new.status is distinct from 'active' then
    raise exception 'An active employee must have profiles.status=active' using errcode = '23514';
  elsif new.employee_management_state in ('inactive', 'frozen', 'deleted')
        and new.status is distinct from 'inactive' then
    raise exception 'An inactive, frozen or deleted employee must have profiles.status=inactive' using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_employee_management_state() from public, anon, authenticated;

drop trigger if exists enforce_employee_management_state on public.profiles;
create trigger enforce_employee_management_state
before insert or update of status, employee_management_state, role, employee_id
on public.profiles
for each row
execute function public.enforce_employee_management_state();
