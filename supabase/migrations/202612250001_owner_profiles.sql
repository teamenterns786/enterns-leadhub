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
revoke all on table public.owner_profiles from anon, authenticated;
grant all on table public.owner_profiles to service_role;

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

create or replace function public.prevent_owner_profile_deletion()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  raise exception 'The permanent Owner profile cannot be deleted' using errcode = '42501';
end;
$$;

revoke all on function public.prevent_owner_profile_deletion() from public, anon, authenticated;

create trigger prevent_owner_profile_deletion
before delete on public.owner_profiles
for each row
execute function public.prevent_owner_profile_deletion();
