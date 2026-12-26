alter table public.profiles
  alter column employee_id drop not null;

create table public.owner_profiles (
  owner_id smallint primary key default 1 check (owner_id = 1),
  auth_user_id uuid not null unique references auth.users(id) on delete restrict,
  email text not null unique,
  status text not null default 'pending' check (status in ('pending', 'active')),
  email_verified_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.owner_profiles enable row level security;
revoke all on table public.owner_profiles from public, anon, authenticated;
grant all on table public.owner_profiles to service_role;

create or replace function public.register_owner_profile(p_auth_user_id uuid, p_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_auth_email text;
  v_email_verified_at timestamptz;
begin
  select lower(u.email), u.email_confirmed_at
  into v_auth_email, v_email_verified_at
  from auth.users u
  where u.id = p_auth_user_id
  for update;

  if not found then
    raise exception 'Owner Auth identity was not found' using errcode = 'P0002';
  end if;
  if v_auth_email is distinct from lower(btrim(p_email)) then
    raise exception 'Owner email does not match the Auth identity' using errcode = '22023';
  end if;

  insert into public.owner_profiles(owner_id, auth_user_id, email, status, email_verified_at)
  values (
    1,
    p_auth_user_id,
    lower(btrim(p_email)),
    case when v_email_verified_at is null then 'pending' else 'active' end,
    v_email_verified_at
  );

  insert into public.profiles(id, employee_id, full_name, role, status, must_change_password)
  values (p_auth_user_id, null, 'Owner', 'admin', 'active', false);
end;
$$;

revoke all on function public.register_owner_profile(uuid, text) from public, anon, authenticated;
grant execute on function public.register_owner_profile(uuid, text) to service_role;

create or replace function public.is_active_owner()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.owner_profiles op
    where op.auth_user_id = auth.uid()
      and op.status = 'active'
  );
$$;

revoke all on function public.is_active_owner() from public, anon;
grant execute on function public.is_active_owner() to authenticated;

create or replace function public.activate_owner_after_email_verification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.email_confirmed_at is null and new.email_confirmed_at is not null then
    update public.owner_profiles
    set status = 'active',
        email_verified_at = new.email_confirmed_at
    where auth_user_id = new.id
      and status = 'pending';
  end if;
  return new;
end;
$$;

revoke all on function public.activate_owner_after_email_verification() from public, anon, authenticated;

create trigger activate_owner_after_email_verification
after update of email_confirmed_at on auth.users
for each row
execute function public.activate_owner_after_email_verification();

create or replace function public.enforce_single_owner_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if exists (
      select 1
      from public.owner_profiles op
      where op.auth_user_id = old.id
    ) then
      raise exception 'The permanent Owner profile cannot be deleted' using errcode = '42501';
    end if;
    return old;
  end if;

  if tg_op = 'UPDATE' and exists (
    select 1 from public.owner_profiles op
    where op.auth_user_id = old.id
  ) and (
    new.role is distinct from 'admin'
    or new.employee_id is not null
  ) then
    raise exception 'The permanent Owner cannot be changed into an employee' using errcode = '42501';
  end if;

  if new.role = 'admin' then
    if not exists (
      select 1 from public.owner_profiles op
      where op.owner_id = 1 and op.auth_user_id = new.id
    ) then
      raise exception 'Only the permanent Owner may have the Admin role' using errcode = '42501';
    end if;
    if exists (
      select 1 from public.profiles p
      where p.role = 'admin' and p.id <> new.id
    ) then
      raise exception 'An Admin profile already exists' using errcode = '23505';
    end if;
  end if;

  if new.id in (select op.auth_user_id from public.owner_profiles op)
     and new.employee_id is not null then
    raise exception 'The Owner cannot have an Employee ID' using errcode = '23514';
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_single_owner_admin() from public, anon, authenticated;

create trigger enforce_single_owner_admin
before insert or update of role, employee_id or delete on public.profiles
for each row
execute function public.enforce_single_owner_admin();

create or replace function public.protect_permanent_owner_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'The permanent Owner profile cannot be deleted or reassigned' using errcode = '42501';
  end if;

  if (
    new.owner_id is distinct from old.owner_id
    or new.auth_user_id is distinct from old.auth_user_id
    or new.email is distinct from old.email
    or (old.status = 'active' and new.status is distinct from 'active')
    or (old.status = 'pending' and new.status not in ('pending', 'active'))
  ) then
    raise exception 'The permanent Owner profile cannot be deleted or reassigned' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.protect_permanent_owner_profile() from public, anon, authenticated;

create trigger protect_permanent_owner_profile
before delete or update of owner_id, auth_user_id, email, status on public.owner_profiles
for each row
execute function public.protect_permanent_owner_profile();
