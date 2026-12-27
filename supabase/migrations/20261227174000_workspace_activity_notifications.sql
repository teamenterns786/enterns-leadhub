-- Create actionable in-app notifications for team chat and lead/project activity.
create or replace function private.create_user_notification(
  p_user_id uuid,
  p_title text,
  p_body text,
  p_link text default '/'
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_user_id is null then
    return;
  end if;

  insert into public.notifications (user_id, title, body, link)
  select p_user_id, left(coalesce(p_title, 'Workspace update'), 180),
         left(coalesce(p_body, ''), 2000), p_link
  where exists (
    select 1 from public.profiles p
    where p.id = p_user_id and p.status = 'active'
  );
end;
$$;

revoke all on function private.create_user_notification(uuid, text, text, text) from public, anon, authenticated;

create or replace function private.notify_team_message_recipients()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_team_name text;
begin
  select t.name into v_team_name from public.teams t where t.id = new.team_id;

  for v_user_id in
    select distinct recipients.user_id
    from (
      select tm.user_id
      from public.team_members tm
      where tm.team_id = new.team_id
        and tm.left_at is null
        and tm.user_id <> new.sender_id
      union
      select p.id
      from public.profiles p
      where p.role = 'admin'
        and p.status = 'active'
        and p.id <> new.sender_id
    ) recipients
  loop
    perform private.create_user_notification(
      v_user_id,
      'New team chat message',
      new.sender_name || ' sent a message in ' || coalesce(v_team_name, 'your team') || ': ' || left(new.body, 240),
      '/'
    );
  end loop;
  return new;
end;
$$;

revoke all on function private.notify_team_message_recipients() from public, anon, authenticated;
drop trigger if exists notify_team_message_recipients on public.team_messages;
create trigger notify_team_message_recipients
after insert on public.team_messages
for each row execute function private.notify_team_message_recipients();

create or replace function private.notify_followup_recipients()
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
begin
  select p.role into v_actor_role from public.profiles p where p.id = v_actor;
  select l.company_name into v_lead_name from public.leads l where l.id = new.lead_id;

  for v_user_id in
    select distinct recipients.user_id
    from (
      select new.owner_id as user_id
      where new.owner_id is not null and new.owner_id <> coalesce(v_actor, '00000000-0000-0000-0000-000000000000'::uuid)
      union
      select p.id
      from public.profiles p
      where p.role = 'admin' and p.status = 'active'
        and coalesce(v_actor_role, '') <> 'admin'
        and p.id <> coalesce(v_actor, '00000000-0000-0000-0000-000000000000'::uuid)
    ) recipients
  loop
    perform private.create_user_notification(
      v_user_id,
      'Follow-up created',
      'A follow-up was added for ' || coalesce(v_lead_name, 'a lead') || ': ' || left(coalesce(new.note, 'No note added'), 240),
      '/'
    );
  end loop;
  return new;
end;
$$;

revoke all on function private.notify_followup_recipients() from public, anon, authenticated;
drop trigger if exists notify_followup_recipients on public.follow_ups;
create trigger notify_followup_recipients
after insert on public.follow_ups
for each row execute function private.notify_followup_recipients();

create or replace function private.notify_lead_activity_recipients()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_role text;
  v_lead_name text;
  v_user_id uuid;
begin
  select p.role into v_actor_role from public.profiles p where p.id = new.actor_id;
  select l.company_name into v_lead_name from public.leads l where l.id = new.lead_id;

  for v_user_id in
    select distinct recipients.user_id
    from (
      select l.assigned_to as user_id from public.leads l where l.id = new.lead_id and l.assigned_to is not null
      union
      select l.created_by as user_id from public.leads l where l.id = new.lead_id and l.created_by is not null
      union
      select l.original_creator_id as user_id from public.leads l where l.id = new.lead_id and l.original_creator_id is not null
      union
      select p.id from public.profiles p
      where p.role = 'admin' and p.status = 'active' and coalesce(v_actor_role, '') <> 'admin'
    ) recipients
    where recipients.user_id is not null
      and recipients.user_id is distinct from new.actor_id
      and new.activity_type <> 'assignment'
  loop
    perform private.create_user_notification(
      v_user_id,
      'Lead activity updated',
      coalesce(v_lead_name, 'A lead') || ' · ' || coalesce(new.activity_type, 'activity') || ': ' || left(coalesce(new.body, ''), 240),
      '/'
    );
  end loop;
  return new;
end;
$$;

revoke all on function private.notify_lead_activity_recipients() from public, anon, authenticated;
drop trigger if exists notify_lead_activity_recipients on public.lead_activities;
create trigger notify_lead_activity_recipients
after insert on public.lead_activities
for each row execute function private.notify_lead_activity_recipients();

create or replace function private.notify_project_update_recipients()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_role text;
  v_project_name text;
  v_user_id uuid;
begin
  select p.role into v_actor_role from public.profiles p where p.id = new.author_id;
  select p.project_name into v_project_name from public.projects p where p.id = new.project_id;

  for v_user_id in
    select distinct recipients.user_id
    from (
      select p.salesperson_id as user_id from public.projects p where p.id = new.project_id and p.salesperson_id is not null
      union
      select p.artist_id as user_id from public.projects p where p.id = new.project_id and p.artist_id is not null
      union
      select p.id from public.profiles p
      where p.role = 'admin' and p.status = 'active' and coalesce(v_actor_role, '') <> 'admin'
    ) recipients
    where recipients.user_id is not null
      and recipients.user_id is distinct from new.author_id
  loop
    perform private.create_user_notification(
      v_user_id,
      'Project update',
      coalesce(v_project_name, 'A project') || ' was updated: ' || coalesce(new.status, 'status') || ' · ' || coalesce(new.progress, 0)::text || '% complete.',
      '/'
    );
  end loop;
  return new;
end;
$$;

revoke all on function private.notify_project_update_recipients() from public, anon, authenticated;
drop trigger if exists notify_project_update_recipients on public.project_updates;
create trigger notify_project_update_recipients
after insert on public.project_updates
for each row execute function private.notify_project_update_recipients();

-- Publish notification inserts so signed-in clients can receive live alerts.
alter publication supabase_realtime add table public.notifications;

create or replace function private.notify_lead_changes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_actor_role text;
  v_user_id uuid;
  v_event text;
begin
  select p.role into v_actor_role from public.profiles p where p.id = v_actor;
  if tg_op = 'INSERT' then
    v_event := 'New lead created';
    for v_user_id in
      select distinct recipients.user_id
      from (
        select new.assigned_to as user_id where new.assigned_to is not null
        union
        select p.id from public.profiles p
        where p.role = 'admin' and p.status = 'active' and coalesce(v_actor_role, '') <> 'admin'
      ) recipients
      where recipients.user_id is not null and recipients.user_id is distinct from v_actor
    loop
      perform private.create_user_notification(v_user_id, v_event,
        coalesce(new.company_name, 'A new lead') || ' was added to the lead pipeline.', '/');
    end loop;
  else
    if new.assigned_to is distinct from old.assigned_to and new.assigned_to is not null then
      perform private.create_user_notification(new.assigned_to, 'Lead assigned to you',
        coalesce(new.company_name, 'A lead') || ' has been assigned to you.', '/');
      if coalesce(v_actor_role, '') <> 'admin' then
        for v_user_id in
          select p.id from public.profiles p
          where p.role = 'admin' and p.status = 'active' and p.id is distinct from v_actor
        loop
          perform private.create_user_notification(v_user_id, 'Lead assignment changed',
            coalesce(new.company_name, 'A lead') || ' was reassigned by an employee.', '/');
        end loop;
      end if;
    end if;

    if new.status is distinct from old.status then
      for v_user_id in
        select distinct recipients.user_id
        from (
          select new.assigned_to as user_id where new.assigned_to is not null
          union
          select new.created_by as user_id where new.created_by is not null
          union
          select new.original_creator_id as user_id where new.original_creator_id is not null
          union
          select p.id from public.profiles p
          where p.role = 'admin' and p.status = 'active' and coalesce(v_actor_role, '') <> 'admin'
        ) recipients
        where recipients.user_id is not null and recipients.user_id is distinct from v_actor
      loop
        perform private.create_user_notification(v_user_id, 'Lead status changed',
          coalesce(new.company_name, 'A lead') || ' status changed to ' || coalesce(new.status, 'updated') || '.', '/');
      end loop;
    end if;
  end if;
  return new;
end;
$$;

revoke all on function private.notify_lead_changes() from public, anon, authenticated;
drop trigger if exists notify_lead_changes on public.leads;
create trigger notify_lead_changes
after insert or update of assigned_to, status on public.leads
for each row execute function private.notify_lead_changes();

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
begin
  if new.completed_at is not distinct from old.completed_at then
    return new;
  end if;

  select p.role into v_actor_role from public.profiles p where p.id = v_actor;
  select l.company_name into v_lead_name from public.leads l where l.id = new.lead_id;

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
      '/'
    );
  end loop;
  return new;
end;
$$;

revoke all on function private.notify_followup_completion() from public, anon, authenticated;
drop trigger if exists notify_followup_completion on public.follow_ups;
create trigger notify_followup_completion
after update of completed_at on public.follow_ups
for each row execute function private.notify_followup_completion();

create or replace function private.notify_project_assignment_changes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
begin
  if new.salesperson_id is distinct from old.salesperson_id and new.salesperson_id is not null
     and new.salesperson_id is distinct from v_actor then
    perform private.create_user_notification(
      new.salesperson_id,
      'Project assigned to you',
      coalesce(new.project_name, 'A project') || ' has been assigned to you as salesperson.',
      '/'
    );
  end if;

  if new.artist_id is distinct from old.artist_id and new.artist_id is not null
     and new.artist_id is distinct from v_actor then
    perform private.create_user_notification(
      new.artist_id,
      'New project assignment',
      coalesce(new.project_name, 'A project') || ' has been assigned to you for delivery.',
      '/'
    );
  end if;
  return new;
end;
$$;

revoke all on function private.notify_project_assignment_changes() from public, anon, authenticated;
drop trigger if exists notify_project_assignment_changes on public.projects;
create trigger notify_project_assignment_changes
after update of salesperson_id, artist_id on public.projects
for each row execute function private.notify_project_assignment_changes();

create index if not exists notifications_user_created_idx
  on public.notifications (user_id, created_at desc);

create or replace function private.notify_team_membership()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_team_name text;
  v_actor uuid := (select auth.uid());
begin
  if tg_op = 'UPDATE' and not (old.left_at is not null and new.left_at is null) then
    return new;
  end if;
  select t.name into v_team_name from public.teams t where t.id = new.team_id;
  if new.user_id is distinct from v_actor then
    perform private.create_user_notification(
      new.user_id,
      'You were added to a team',
      'You are now a member of ' || coalesce(v_team_name, 'a team') || '. Team chat is available in LeadHub.',
      '/'
    );
  end if;
  return new;
end;
$$;

revoke all on function private.notify_team_membership() from public, anon, authenticated;
drop trigger if exists notify_team_membership on public.team_members;
create trigger notify_team_membership
after insert or update of left_at on public.team_members
for each row execute function private.notify_team_membership();

create or replace function private.notify_client_payment_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_actor_role text;
  v_project_name text;
  v_user_id uuid;
  v_title text;
begin
  select p.role into v_actor_role from public.profiles p where p.id = v_actor;
  select p.project_name into v_project_name from public.projects p where p.id = new.project_id;

  if tg_op = 'INSERT' then
    v_title := 'Client payment recorded';
  elsif new.voided_at is distinct from old.voided_at then
    v_title := case when new.voided_at is null then 'Client payment restored' else 'Client payment voided' end;
  else
    return new;
  end if;

  for v_user_id in
    select distinct recipients.user_id
    from (
      select p.salesperson_id as user_id from public.projects p where p.id = new.project_id and p.salesperson_id is not null
      union
      select p.id from public.profiles p where p.role = 'admin' and p.status = 'active' and coalesce(v_actor_role, '') <> 'admin'
    ) recipients
    where recipients.user_id is not null and recipients.user_id is distinct from v_actor
  loop
    perform private.create_user_notification(
      v_user_id,
      v_title,
      coalesce(v_project_name, 'A project') || ' payment of ' || new.amount::text || ' was recorded or changed.',
      '/'
    );
  end loop;
  return new;
end;
$$;

revoke all on function private.notify_client_payment_activity() from public, anon, authenticated;
drop trigger if exists notify_client_payment_activity on public.client_payments;
create trigger notify_client_payment_activity
after insert or update of voided_at on public.client_payments
for each row execute function private.notify_client_payment_activity();

create or replace function private.notify_payout_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_actor_role text;
  v_project_name text;
  v_user_id uuid;
  v_title text;
begin
  select p.role into v_actor_role from public.profiles p where p.id = v_actor;
  select p.project_name into v_project_name from public.projects p where p.id = new.project_id;

  if tg_op = 'INSERT' then
    v_title := 'Payment statement updated';
  elsif new.status is distinct from old.status then
    v_title := 'Payout status changed';
  else
    return new;
  end if;

  if new.payee_id is not null and new.payee_id is distinct from v_actor then
    perform private.create_user_notification(
      new.payee_id,
      v_title,
      coalesce(v_project_name, 'A project') || ' payout of ' || new.amount::text || ' is now ' || coalesce(new.status, 'updated') || '.',
      '/'
    );
  end if;

  if coalesce(v_actor_role, '') <> 'admin' then
    for v_user_id in
      select p.id from public.profiles p
      where p.role = 'admin' and p.status = 'active' and p.id is distinct from v_actor
    loop
      perform private.create_user_notification(
        v_user_id,
        v_title,
        coalesce(v_project_name, 'A project') || ' payout activity was updated by an employee.',
        '/'
      );
    end loop;
  end if;
  return new;
end;
$$;

revoke all on function private.notify_payout_activity() from public, anon, authenticated;
drop trigger if exists notify_payout_activity on public.payouts;
create trigger notify_payout_activity
after insert or update of status on public.payouts
for each row execute function private.notify_payout_activity();
