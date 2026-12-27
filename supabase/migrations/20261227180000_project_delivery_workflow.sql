-- Complete project delivery workflow and lead-origin-aware commission snapshots.
-- Existing project, payment, payout and audit records are preserved.

alter table public.payouts add column if not exists voided_at timestamptz,
  add column if not exists void_reason text;

alter table public.projects
  alter column salesperson_id drop not null,
  add column if not exists lead_origin text not null default 'salesperson',
  add column if not exists source_salesperson_id uuid references public.profiles(id),
  add column if not exists completion_submitted_at timestamptz,
  add column if not exists completion_reviewed_by uuid references public.profiles(id),
  add column if not exists completion_review_note text;

alter table public.projects drop constraint if exists projects_lead_origin_check;
alter table public.projects add constraint projects_lead_origin_check
  check (lead_origin in ('admin','salesperson'));

alter table public.projects drop constraint if exists projects_status_check;
alter table public.projects add constraint projects_status_check
  check (status in ('awaiting_assignment','assigned','requirements_reviewing','in_progress','awaiting_feedback','revision','completed','cancelled'));

-- Backfill provenance from the original lead creator. Do not rewrite historical salesperson assignments.
update public.projects p
set lead_origin = case when creator.role = 'salesperson' then 'salesperson' else 'admin' end,
    source_salesperson_id = case when creator.role = 'salesperson' then l.created_by else null end
from public.leads l
left join public.profiles creator on creator.id = l.created_by
where p.lead_id = l.id;

create table if not exists public.commission_settings (
  id boolean primary key default true check (id),
  default_artist_pct numeric(5,2) not null default 50 check (default_artist_pct between 0 and 100),
  default_salesperson_pct numeric(5,2) not null default 20 check (default_salesperson_pct between 0 and 100),
  updated_by uuid references public.profiles(id),
  updated_at timestamptz not null default now(),
  constraint commission_settings_total_check check (default_artist_pct + default_salesperson_pct <= 100)
);
insert into public.commission_settings(id,default_artist_pct,default_salesperson_pct)
values(true,50,20) on conflict(id) do nothing;

-- Preserve historical assigned projects by creating a first commission snapshot.
insert into public.commission_versions(project_id,version,artist_pct,salesperson_pct,company_pct,reason,created_by)
select p.id,1,cs.default_artist_pct,
  case when p.lead_origin='salesperson' and p.salesperson_id is not null then cs.default_salesperson_pct else 0 end,
  100-cs.default_artist_pct-case when p.lead_origin='salesperson' and p.salesperson_id is not null then cs.default_salesperson_pct else 0 end,
  'Initial commission snapshot migrated from company defaults',
  (select id from public.profiles where role='admin' and status='active' order by created_at limit 1)
from public.projects p cross join public.commission_settings cs
where p.artist_id is not null and cs.id=true
  and not exists(select 1 from public.commission_versions cv where cv.project_id=p.id)
  and (select id from public.profiles where role='admin' and status='active' order by created_at limit 1) is not null;
alter table public.commission_settings enable row level security;
drop policy if exists "commission settings admin only" on public.commission_settings;
create policy "commission settings admin only" on public.commission_settings
  for all to authenticated using (private.is_admin()) with check (private.is_admin());
revoke all on public.commission_settings from anon, authenticated;
grant select, insert, update on public.commission_settings to authenticated;

create table if not exists public.project_daily_updates (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  author_id uuid not null references public.profiles(id),
  work_date date not null default current_date,
  status text not null,
  progress integer not null check(progress between 0 and 100),
  work_done text not null,
  next_steps text,
  blockers text,
  attachment_path text,
  created_at timestamptz not null default now()
);
create index if not exists project_daily_updates_project_created_idx
  on public.project_daily_updates(project_id,created_at desc);
create index if not exists project_daily_updates_author_date_idx
  on public.project_daily_updates(author_id,work_date desc);
alter table public.project_daily_updates enable row level security;
drop policy if exists "daily project updates visible to involved parties" on public.project_daily_updates;
create policy "daily project updates visible to involved parties" on public.project_daily_updates
  for select to authenticated using (
    private.is_admin() or author_id=(select auth.uid()) or exists(
      select 1 from public.projects p where p.id=project_daily_updates.project_id
      and (p.artist_id=(select auth.uid()) or p.salesperson_id=(select auth.uid()))
    )
  );
revoke all on public.project_daily_updates from anon,authenticated;
grant select on public.project_daily_updates to authenticated;

-- Conversion records who actually sourced the lead. An Admin-created lead never
-- receives a salesperson commission, even if Admin later assigns the work.
create or replace function public.convert_lead_to_project(
  p_lead_id uuid, p_project_name text, p_project_value numeric,
  p_currency text default 'USD', p_salesperson_id uuid default null,
  p_artist_id uuid default null, p_deadline date default null,
  p_requirements text default null
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_role text;
  v_creator_role text;
  v_lead public.leads%rowtype;
  v_client_id uuid;
  v_project_id uuid;
  v_salesperson uuid;
  v_origin text;
  v_admin_id uuid;
begin
  if v_actor is null then raise exception 'Authentication required' using errcode='28000'; end if;
  select role into v_role from public.profiles where id=v_actor and status='active';
  if v_role is null or v_role not in ('admin','salesperson') then raise exception 'Not permitted to convert leads' using errcode='42501'; end if;
  if p_project_name is null or length(btrim(p_project_name))=0 then raise exception 'Project name is required' using errcode='22023'; end if;
  if p_project_value is null or p_project_value<0 then raise exception 'Project value must be zero or greater' using errcode='22023'; end if;

  select * into v_lead from public.leads where id=p_lead_id for update;
  if not found then raise exception 'Lead not found' using errcode='P0002'; end if;
  if v_role<>'admin' and v_lead.assigned_to is distinct from v_actor
    and not (v_lead.assigned_to is null and v_lead.created_by=v_actor) then
    raise exception 'You cannot convert this lead' using errcode='42501';
  end if;
  if v_lead.status='converted' then raise exception 'Lead has already been converted' using errcode='23505'; end if;

  select role into v_creator_role from public.profiles where id=v_lead.created_by;
  v_origin := case when v_creator_role='salesperson' then 'salesperson' else 'admin' end;
  v_salesperson := case when v_origin='salesperson' then v_lead.created_by else null end;

  insert into public.clients(lead_id,company_name,contact_name,contact_email,contact_phone)
  values(v_lead.id,v_lead.company_name,v_lead.contact_name,v_lead.contact_email,v_lead.contact_phone)
  returning id into v_client_id;

  insert into public.projects(
    client_id,lead_id,project_name,requirements,value,currency,salesperson_id,source_salesperson_id,
    lead_origin,artist_id,deadline,status,progress
  )
  values(
    v_client_id,v_lead.id,btrim(p_project_name),coalesce(p_requirements,v_lead.requirements),
    p_project_value,coalesce(nullif(p_currency,''),'USD'),v_salesperson,v_salesperson,
    v_origin,null,p_deadline,'awaiting_assignment',0
  ) returning id into v_project_id;

  update public.leads set status='converted',converted_at=now(),updated_at=now() where id=v_lead.id;

  insert into public.audit_logs(actor_id,action,entity_type,entity_id,detail)
  values(v_actor,'lead.converted','project',v_project_id,jsonb_build_object(
    'lead_id',v_lead.id,'client_id',v_client_id,'project_name',btrim(p_project_name),
    'lead_origin',v_origin,'source_salesperson_id',v_salesperson
  ));

  if v_salesperson is not null then
    insert into public.notifications(user_id,title,body,link)
    values(v_salesperson,'Lead converted to project',v_lead.company_name || ' was converted into ' || btrim(p_project_name),'/projects');
  end if;
  for v_admin_id in select id from public.profiles where role='admin' and status='active' loop
    insert into public.notifications(user_id,title,body,link)
    values(v_admin_id,'Project awaiting assignment',btrim(p_project_name) || ' is ready for an Artist assignment.','/projects');
  end loop;
  return v_project_id;
end;
$$;
revoke all on function public.convert_lead_to_project(uuid,text,numeric,text,uuid,uuid,date,text) from public,anon;
grant execute on function public.convert_lead_to_project(uuid,text,numeric,text,uuid,uuid,date,text) to authenticated;

create or replace function public.admin_assign_project(p_project_id uuid,p_artist_id uuid)
returns void language plpgsql security definer set search_path=''
as $$
declare
  v_project public.projects%rowtype;
  v_artist_pct numeric(5,2);
  v_sales_pct numeric(5,2);
  v_company_pct numeric(5,2);
  v_version integer;
begin
  if not private.is_admin() then raise exception 'Admin access required' using errcode='42501'; end if;
  select * into v_project from public.projects where id=p_project_id for update;
  if not found then raise exception 'Project not found' using errcode='P0002'; end if;
  if p_artist_id is null or not exists(select 1 from public.profiles where id=p_artist_id and role='artist' and status='active') then
    raise exception 'Choose an active Artist to assign this project' using errcode='22023';
  end if;
  if v_project.artist_id is distinct from p_artist_id and v_project.artist_id is not null
    and (v_project.progress>0 or exists(select 1 from public.client_payments where project_id=p_project_id and voided_at is null)
      or exists(select 1 from public.payouts where project_id=p_project_id and status='paid')) then
    raise exception 'This project has started or has financial activity; reassignment is locked. Ask the Owner to review it.' using errcode='55000';
  end if;

  select default_artist_pct,default_salesperson_pct into v_artist_pct,v_sales_pct
  from public.commission_settings where id=true;
  v_artist_pct:=coalesce(v_artist_pct,50);
  v_sales_pct:=case when v_project.lead_origin='salesperson' and v_project.source_salesperson_id is not null
    then coalesce(v_sales_pct,20) else 0 end;
  if v_artist_pct+v_sales_pct>100 then raise exception 'Commission defaults exceed 100%%' using errcode='22023'; end if;
  v_company_pct:=100-v_artist_pct-v_sales_pct;

  update public.projects set artist_id=p_artist_id,
    salesperson_id=case when lead_origin='salesperson' then source_salesperson_id else null end,
    status=case when status='awaiting_assignment' then 'assigned' else status end,
    updated_at=now()
  where id=p_project_id;

  select coalesce(max(version),0)+1 into v_version from public.commission_versions where project_id=p_project_id;
  insert into public.commission_versions(project_id,version,artist_pct,salesperson_pct,company_pct,reason,created_by)
  values(p_project_id,v_version,v_artist_pct,v_sales_pct,v_company_pct,'Default split captured when Admin assigned the Artist',auth.uid());

  insert into public.audit_logs(actor_id,action,entity_type,entity_id,detail)
  values(auth.uid(),'project.assigned','project',p_project_id,jsonb_build_object('artist_id',p_artist_id,'commission_version',v_version));
  insert into public.notifications(user_id,title,body,link)
  values(p_artist_id,'New project assigned',v_project.project_name || ' has been assigned to you. Submit a daily progress update from My Projects.','/projects');
end;
$$;
revoke all on function public.admin_assign_project(uuid,uuid) from public,anon;
grant execute on function public.admin_assign_project(uuid,uuid) to authenticated;

create or replace function public.admin_set_project_commission(
  p_project_id uuid,p_artist_pct numeric,p_salesperson_pct numeric,p_reason text
) returns integer language plpgsql security definer set search_path=''
as $$
declare v_project public.projects%rowtype; v_sales_pct numeric(5,2); v_company_pct numeric(5,2); v_version integer;
begin
  if not private.is_admin() then raise exception 'Admin access required' using errcode='42501'; end if;
  select * into v_project from public.projects where id=p_project_id for update;
  if not found then raise exception 'Project not found' using errcode='P0002'; end if;
  if v_project.artist_id is null then raise exception 'Assign an Artist before setting commission' using errcode='22023'; end if;
  if p_artist_pct<0 or p_artist_pct>100 or p_salesperson_pct<0 or p_salesperson_pct>100 then raise exception 'Percentages must be between 0 and 100' using errcode='22023'; end if;
  v_sales_pct:=case when v_project.lead_origin='salesperson' and v_project.source_salesperson_id is not null then p_salesperson_pct else 0 end;
  if p_artist_pct+v_sales_pct>100 then raise exception 'Artist and Salesperson percentages cannot exceed 100%%' using errcode='22023'; end if;
  if exists(select 1 from public.client_payments where project_id=p_project_id and voided_at is null)
    or exists(select 1 from public.payouts where project_id=p_project_id and status='paid') then
    raise exception 'Commission split is locked after client receipts or employee payouts. Use a reviewed adjustment process.' using errcode='55000';
  end if;
  v_company_pct:=100-p_artist_pct-v_sales_pct;
  select coalesce(max(version),0)+1 into v_version from public.commission_versions where project_id=p_project_id;
  insert into public.commission_versions(project_id,version,artist_pct,salesperson_pct,company_pct,reason,created_by)
  values(p_project_id,v_version,p_artist_pct,v_sales_pct,v_company_pct,coalesce(nullif(btrim(p_reason),''),'Admin commission adjustment'),auth.uid());
  insert into public.audit_logs(actor_id,action,entity_type,entity_id,detail)
  values(auth.uid(),'commission.updated','project',p_project_id,jsonb_build_object('version',v_version,'artist_pct',p_artist_pct,'salesperson_pct',v_sales_pct,'company_pct',v_company_pct,'reason',p_reason));
  return v_version;
end;
$$;
revoke all on function public.admin_set_project_commission(uuid,numeric,numeric,text) from public,anon;
grant execute on function public.admin_set_project_commission(uuid,numeric,numeric,text) to authenticated;

create or replace function public.submit_project_daily_update(
  p_project_id uuid,p_status text,p_progress integer,p_work_done text,
  p_next_steps text default null,p_blockers text default null,p_attachment_path text default null
) returns uuid language plpgsql security definer set search_path=''
as $$
declare v_actor uuid:=auth.uid(); v_project public.projects%rowtype; v_role text; v_update_id uuid; v_admin_id uuid;
begin
  select role into v_role from public.profiles where id=v_actor and status='active';
  if v_role is distinct from 'artist' then raise exception 'Only an active assigned Artist can submit project progress' using errcode='42501'; end if;
  select * into v_project from public.projects where id=p_project_id for update;
  if not found or v_project.artist_id is distinct from v_actor then raise exception 'This project is not assigned to your account' using errcode='42501'; end if;
  if v_project.approved_at is not null or v_project.completion_submitted_at is not null then raise exception 'This project is awaiting Admin review or is already approved; progress is locked.' using errcode='55000'; end if;
  if p_progress is null or p_progress<0 or p_progress>100 then raise exception 'Progress must be between 0 and 100' using errcode='22023'; end if;
  if p_status not in ('requirements_reviewing','in_progress','awaiting_feedback','revision','completed') then raise exception 'Invalid project status' using errcode='22023'; end if;
  if p_status='completed' and p_progress<>100 then raise exception 'Set progress to 100%% before submitting completion' using errcode='22023'; end if;
  if p_status<>'completed' and p_progress=100 then raise exception 'Use Completed status when progress reaches 100%%' using errcode='22023'; end if;
  if nullif(btrim(p_work_done),'') is null then raise exception 'Describe the work completed today' using errcode='22023'; end if;

  perform set_config('app.daily_update_rpc','true',true);
  update public.projects set status=p_status,progress=p_progress,description=p_work_done,
    completion_submitted_at=case when p_status='completed' then now() else null end,
    approved_at=case when p_status='completed' then null else approved_at end,
    completion_reviewed_by=case when p_status='completed' then null else completion_reviewed_by end,
    completion_review_note=case when p_status='completed' then null else completion_review_note end,
    updated_at=now()
  where id=p_project_id;
  perform set_config('app.daily_update_rpc','false',true);

  insert into public.project_daily_updates(project_id,author_id,status,progress,work_done,next_steps,blockers,attachment_path)
  values(p_project_id,v_actor,p_status,p_progress,btrim(p_work_done),nullif(btrim(p_next_steps),''),nullif(btrim(p_blockers),''),nullif(btrim(p_attachment_path),'')) returning id into v_update_id;

  insert into public.audit_logs(actor_id,action,entity_type,entity_id,detail)
  values(v_actor,'project.daily_update','project',p_project_id,jsonb_build_object('progress',p_progress,'status',p_status,'update_id',v_update_id));
  return v_update_id;
end;
$$;
revoke all on function public.submit_project_daily_update(uuid,text,integer,text,text,text,text) from public,anon;
grant execute on function public.submit_project_daily_update(uuid,text,integer,text,text,text,text) to authenticated;

create or replace function public.admin_review_project_completion(
  p_project_id uuid,p_decision text,p_note text default null
) returns void language plpgsql security definer set search_path=''
as $$
declare v_project public.projects%rowtype; v_user_id uuid;
begin
  if not private.is_admin() then raise exception 'Admin access required' using errcode='42501'; end if;
  select * into v_project from public.projects where id=p_project_id for update;
  if not found then raise exception 'Project not found' using errcode='P0002'; end if;
  if v_project.status<>'completed' or v_project.progress<>100 or v_project.completion_submitted_at is null then
    raise exception 'This project has no pending completion submission' using errcode='55000';
  end if;
  if p_decision='approve' then
    update public.projects set approved_at=now(),completion_reviewed_by=auth.uid(),
      completion_review_note=nullif(btrim(p_note),''),updated_at=now() where id=p_project_id;
  elsif p_decision='revision' then
    update public.projects set status='revision',progress=95,completion_submitted_at=null,
      approved_at=null,completion_reviewed_by=auth.uid(),completion_review_note=coalesce(nullif(btrim(p_note),''),'Please address the requested revisions.'),
      updated_at=now() where id=p_project_id;
  else raise exception 'Decision must be approve or revision' using errcode='22023';
  end if;
  insert into public.audit_logs(actor_id,action,entity_type,entity_id,detail)
  values(auth.uid(),case when p_decision='approve' then 'project.completion_approved' else 'project.revision_requested' end,
    'project',p_project_id,jsonb_build_object('decision',p_decision,'note',p_note));
  for v_user_id in select distinct x from unnest(array[v_project.artist_id,v_project.salesperson_id]) x where x is not null loop
    insert into public.notifications(user_id,title,body,link)
    values(v_user_id,case when p_decision='approve' then 'Project completion approved' else 'Project revision requested' end,
      v_project.project_name || case when p_decision='approve' then ' has been approved by Admin.' else ': ' || coalesce(p_note,'Please review the requested changes.') end,'/');
  end loop;
end;
$$;
revoke all on function public.admin_review_project_completion(uuid,text,text) from public,anon;
grant execute on function public.admin_review_project_completion(uuid,text,text) to authenticated;

-- Only Admin can edit project metadata. Artists must use the daily progress RPC.
create or replace function public.update_project_delivery(
 p_project_id uuid,p_project_name text default null,p_requirements text default null,
 p_value numeric default null,p_currency text default null,p_deadline date default null,
 p_salesperson_id uuid default null,p_artist_id uuid default null,p_status text default null,
 p_progress integer default null,p_description text default null
) returns void language plpgsql security definer set search_path=''
as $function$
declare v_project public.projects%rowtype; v_role text;
begin
 select role into v_role from public.profiles where id=auth.uid() and status='active';
 select * into v_project from public.projects where id=p_project_id for update;
 if not found then raise exception 'Project not found' using errcode='P0002'; end if;
 if v_role='artist' and v_project.artist_id=auth.uid() then
   perform public.submit_project_daily_update(p_project_id,coalesce(p_status,v_project.status),coalesce(p_progress,v_project.progress),coalesce(nullif(btrim(p_description),''),'Daily progress update'),null,null,null);
   return;
 end if;
 if v_role is distinct from 'admin' then raise exception 'Admin access required for project configuration' using errcode='42501'; end if;
 if p_project_name is not null and length(btrim(p_project_name))=0 then raise exception 'Project name cannot be empty' using errcode='22023'; end if;
 if p_value is not null and p_value<0 then raise exception 'Project value cannot be negative' using errcode='22023'; end if;
 if p_value is not null and p_value is distinct from v_project.value and (exists(select 1 from public.client_payments where project_id=p_project_id and voided_at is null) or exists(select 1 from public.payouts where project_id=p_project_id and status='paid' and voided_at is null)) then raise exception 'Project value is locked after client receipts or employee payouts.' using errcode='55000'; end if;
 if p_progress is not null and (p_progress<0 or p_progress>100) then raise exception 'Progress must be between 0 and 100' using errcode='22023'; end if;
 if p_status is not null and p_status not in ('awaiting_assignment','assigned','requirements_reviewing','in_progress','awaiting_feedback','revision','cancelled') then raise exception 'Invalid project status' using errcode='22023'; end if;
 if p_salesperson_id is not null and not exists(select 1 from public.profiles where id=p_salesperson_id and status='active' and role='salesperson') then raise exception 'Invalid active salesperson' using errcode='22023'; end if;
 if p_artist_id is not null and not exists(select 1 from public.profiles where id=p_artist_id and status='active' and role='artist') then raise exception 'Invalid active Artist' using errcode='22023'; end if;
 update public.projects set
  project_name=coalesce(nullif(btrim(p_project_name),''),project_name),
  requirements=coalesce(p_requirements,requirements),
  value=coalesce(p_value,value),currency=coalesce(nullif(p_currency,''),currency),
  deadline=coalesce(p_deadline,deadline),salesperson_id=coalesce(p_salesperson_id,salesperson_id),
  status=coalesce(p_status,status),progress=coalesce(p_progress,progress),
  description=coalesce(p_description,description),updated_at=now()
 where id=p_project_id;
 if p_artist_id is not null and p_artist_id is distinct from v_project.artist_id then perform public.admin_assign_project(p_project_id,p_artist_id); end if;
 insert into public.audit_logs(actor_id,action,entity_type,entity_id,detail)
 values(auth.uid(),'project.configuration_updated','project',p_project_id,jsonb_build_object('project_name',p_project_name,'value',p_value,'deadline',p_deadline));
end;
$function$;
revoke all on function public.update_project_delivery(uuid,text,text,numeric,text,date,uuid,uuid,text,integer,text) from public,anon;
grant execute on function public.update_project_delivery(uuid,text,text,numeric,text,date,uuid,uuid,text,integer,text) to authenticated;

create or replace function private.notify_project_daily_update()
returns trigger language plpgsql security definer set search_path=''
as $function$
declare v_user_id uuid; v_project_name text;
begin
  select project_name into v_project_name from public.projects where id=new.project_id;
  for v_user_id in
    select distinct recipient_id from (
      select p.id as recipient_id from public.profiles p where p.role='admin' and p.status='active'
      union select pr.salesperson_id from public.projects pr where pr.id=new.project_id and pr.salesperson_id is not null
    ) recipients
    where recipient_id is not null and recipient_id is distinct from new.author_id
  loop
    perform private.create_user_notification(
      v_user_id,
      case when new.status='completed' then 'Project completion submitted' else 'Daily project progress' end,
      coalesce(v_project_name,'A project') || ' · ' || new.progress::text || '% · ' || new.work_done,
      '/?project=' || new.project_id::text
    );
  end loop;
  return new;
end;
$function$;
drop trigger if exists notify_project_daily_update on public.project_daily_updates;
create trigger notify_project_daily_update after insert on public.project_daily_updates
for each row execute function private.notify_project_daily_update();

-- Commission becomes payable only after Admin approves delivery and client cash is received.
create or replace function private.get_my_commission_summary()
returns table(project_id uuid,project_name text,currency text,earned numeric,payable numeric,paid numeric,due numeric)
language sql stable security definer set search_path=''
as $$
with current_profile as (
  select p.role from public.profiles p where p.id=(select auth.uid()) and p.status='active'
), rows as (
  select p.id,p.project_name,p.currency,p.value,p.approved_at,cp.role,
    case when cp.role='artist' and p.artist_id=(select auth.uid()) then coalesce(cv.artist_pct,0)
         when cp.role='salesperson' and p.lead_origin='salesperson' and p.salesperson_id=(select auth.uid()) then coalesce(cv.salesperson_pct,0)
         else 0 end as commission_pct,
    coalesce(receipts.received_amount,0) as received_amount,
    coalesce(paid_rows.paid_amount,0) as paid_amount
  from public.projects p cross join current_profile cp
  left join lateral (select c.artist_pct,c.salesperson_pct from public.commission_versions c where c.project_id=p.id order by c.version desc,c.created_at desc limit 1) cv on true
  left join lateral (select least(coalesce(sum(pay.amount),0),p.value) as received_amount from public.client_payments pay where pay.project_id=p.id and pay.voided_at is null) receipts on true
  left join lateral (select coalesce(sum(po.amount),0) as paid_amount from public.payouts po where po.project_id=p.id and po.payee_id=(select auth.uid()) and po.status='paid' and po.voided_at is null) paid_rows on true
  where (cp.role='artist' and p.artist_id=(select auth.uid()))
     or (cp.role='salesperson' and p.lead_origin='salesperson' and p.salesperson_id=(select auth.uid()))
  group by p.id,p.project_name,p.currency,p.value,p.approved_at,cp.role,cv.artist_pct,cv.salesperson_pct,receipts.received_amount,paid_rows.paid_amount
)
select r.id,r.project_name,r.currency,
  round((r.value*r.commission_pct/100)::numeric,2),
  case when r.approved_at is not null and r.value>0 then round((r.received_amount*r.commission_pct/100)::numeric,2) else 0::numeric end,
  r.paid_amount,
  greatest((case when r.approved_at is not null and r.value>0 then round((r.received_amount*r.commission_pct/100)::numeric,2) else 0::numeric end)-r.paid_amount,0::numeric)
from rows r;
$$;
revoke all on function private.get_my_commission_summary() from public,anon;
grant usage on schema private to authenticated;
grant execute on function private.get_my_commission_summary() to authenticated;
create or replace function public.my_commission_summary()
returns table(project_id uuid,project_name text,currency text,earned numeric,payable numeric,paid numeric,due numeric)
language sql stable security invoker set search_path=''
as $$ select * from private.get_my_commission_summary(); $$;
revoke all on function public.my_commission_summary() from public,anon;
grant execute on function public.my_commission_summary() to authenticated;

-- New API objects are explicitly exposed to authenticated users; RLS and RPC checks enforce access.
grant select on public.project_daily_updates to authenticated;
grant select,insert,update on public.commission_settings to authenticated;
