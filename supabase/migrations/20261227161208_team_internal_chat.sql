create table if not exists public.team_messages (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete restrict,
  sender_name text not null default '',
  body text not null check (char_length(btrim(body)) between 1 and 5000),
  created_at timestamptz not null default now()
);

create index if not exists team_messages_team_created_idx
  on public.team_messages (team_id, created_at desc);

alter table public.team_messages enable row level security;

create policy "team messages read by team members or admin"
  on public.team_messages for select to authenticated
  using (
    private.is_admin()
    or exists (
      select 1 from public.team_members tm
      where tm.team_id = team_messages.team_id
        and tm.user_id = (select auth.uid())
        and tm.left_at is null
    )
  );

create policy "team messages insert by team members or admin"
  on public.team_messages for insert to authenticated
  with check (
    sender_id = (select auth.uid())
    and (
      private.is_admin()
      or exists (
        select 1 from public.team_members tm
        where tm.team_id = team_messages.team_id
          and tm.user_id = (select auth.uid())
          and tm.left_at is null
      )
    )
  );

create or replace function private.fill_team_message_sender_name()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  select p.full_name into new.sender_name
  from public.profiles p
  where p.id = new.sender_id and p.status = 'active';
  if new.sender_name is null or new.sender_name = '' then
    raise exception 'Active sender profile not found';
  end if;
  return new;
end;
$$;

revoke all on function private.fill_team_message_sender_name() from public, anon, authenticated;

create trigger set_team_message_sender_name
  before insert on public.team_messages
  for each row execute function private.fill_team_message_sender_name();

revoke all on public.team_messages from anon;
grant select, insert on public.team_messages to authenticated;
