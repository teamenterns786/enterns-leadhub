alter table public.follow_ups
  add column if not exists team_id uuid references public.teams(id) on delete set null;


-- Prevent assigning a follow-up to a team the creator does not belong to.
create or replace function private.validate_followup_team()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.team_id is not null
     and not private.is_admin()
     and not exists (
       select 1 from public.team_members tm
       where tm.team_id = new.team_id
         and tm.user_id = (select auth.uid())
         and tm.left_at is null
     ) then
    raise exception 'You can only share follow-ups with a team you belong to';
  end if;
  return new;
end;
$$;

revoke all on function private.validate_followup_team() from public, anon, authenticated;
create trigger validate_followup_team
before insert or update of team_id on public.follow_ups
for each row execute function private.validate_followup_team();

create index if not exists follow_ups_team_due_idx
  on public.follow_ups (team_id, due_at)
  where team_id is not null;

-- A follow-up is created by its owner. Team sharing is performed by a
-- SECURITY DEFINER trigger so each teammate receives their own RLS-visible row.
drop trigger if exists notify_followup_recipients on public.follow_ups;

create or replace function private.distribute_team_followup()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_lead_name text;
  v_actor_role text;
  v_link text;
begin
  select l.company_name into v_lead_name
  from public.leads l where l.id = new.lead_id;

  v_link := '/?page=leads&lead=' || new.lead_id::text;

  select p.role into v_actor_role
  from public.profiles p where p.id = new.owner_id;

  if new.team_id is not null then
    for v_user_id in
      select tm.user_id
      from public.team_members tm
      join public.profiles p on p.id = tm.user_id and p.status = 'active'
      where tm.team_id = new.team_id
        and tm.left_at is null
        and tm.user_id <> new.owner_id
    loop
      insert into public.follow_ups (lead_id, owner_id, due_at, note, team_id)
      values (new.lead_id, v_user_id, new.due_at, new.note, null);

      perform private.create_user_notification(
        v_user_id,
        'Team follow-up assigned',
        'A follow-up for ' || coalesce(v_lead_name, 'a lead') || ' was shared with your team: ' || left(coalesce(new.note, ''), 240),
        v_link
      );
    end loop;
  end if;

  if coalesce(v_actor_role, '') <> 'admin' then
    for v_user_id in
      select p.id from public.profiles p
      where p.role = 'admin' and p.status = 'active'
        and p.id <> new.owner_id
    loop
      perform private.create_user_notification(
        v_user_id,
        'Follow-up created',
        'A follow-up was created for ' || coalesce(v_lead_name, 'a lead') || ': ' || left(coalesce(new.note, ''), 240),
        v_link
      );
    end loop;
  end if;
  return new;
end;
$$;

revoke all on function private.distribute_team_followup() from public, anon, authenticated;

create trigger distribute_team_followup
after insert on public.follow_ups
for each row execute function private.distribute_team_followup();

-- Keep follow-up completion alerts linked to the lead record.
create or replace function private.notify_followup_completion()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_actor_role text;
  v_lead_name text;
  v_user_id uuid;
  v_link text;
begin
  if new.completed_at is not distinct from old.completed_at then
    return new;
  end if;

  select p.role into v_actor_role from public.profiles p where p.id = v_actor;
  select l.company_name into v_lead_name from public.leads l where l.id = new.lead_id;
  v_link := '/?page=leads&lead=' || new.lead_id::text;

  for v_user_id in
    select distinct recipients.user_id
    from (
      select new.owner_id as user_id where new.owner_id is not null
      union
      select p.id from public.profiles p
      where p.role = 'admin' and p.status = 'active' and coalesce(v_actor_role, '') <> 'admin'
    ) recipients
    where recipients.user_id is not null and recipients.user_id is distinct from v_actor
  loop
    perform private.create_user_notification(
      v_user_id,
      case when new.completed_at is null then 'Follow-up reopened' else 'Follow-up completed' end,
      'Follow-up for ' || coalesce(v_lead_name, 'a lead') || case when new.completed_at is null then ' was reopened.' else ' was marked complete.' end,
      v_link
    );
  end loop;
  return new;
end;
$$;

