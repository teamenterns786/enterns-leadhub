create or replace function public.convert_lead_to_project(
  p_lead_id uuid, p_project_name text, p_project_value numeric,
  p_currency text default 'USD', p_salesperson_id uuid default null,
  p_artist_id uuid default null, p_deadline date default null,
  p_requirements text default null
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := auth.uid(); v_role text; v_lead public.leads%rowtype;
  v_client_id uuid; v_project_id uuid; v_salesperson uuid;
begin
  if v_actor is null then raise exception 'Authentication required' using errcode='28000'; end if;
  select role into v_role from public.profiles where id=v_actor and status='active';
  if v_role is null or v_role not in ('admin','salesperson') then raise exception 'Not permitted to convert leads' using errcode='42501'; end if;
  if p_project_name is null or length(btrim(p_project_name))=0 then raise exception 'Project name is required' using errcode='22023'; end if;
  if p_project_value is null or p_project_value<0 then raise exception 'Project value must be zero or greater' using errcode='22023'; end if;
  select * into v_lead from public.leads where id=p_lead_id for update;
  if not found then raise exception 'Lead not found' using errcode='P0002'; end if;
  if v_role<>'admin' and v_lead.created_by<>v_actor and v_lead.assigned_to<>v_actor then raise exception 'You cannot convert this lead' using errcode='42501'; end if;
  if v_lead.status='converted' then raise exception 'Lead has already been converted' using errcode='23505'; end if;
  v_salesperson:=coalesce(p_salesperson_id,v_lead.assigned_to,v_lead.created_by);
  if not exists(select 1 from public.profiles where id=v_salesperson and status='active' and role in ('admin','salesperson')) then raise exception 'Selected salesperson is not active' using errcode='22023'; end if;
  if p_artist_id is not null and not exists(select 1 from public.profiles where id=p_artist_id and status='active' and role='artist') then raise exception 'Selected artist is not active' using errcode='22023'; end if;
  insert into public.clients(lead_id,company_name,contact_name,contact_email,contact_phone)
  values(v_lead.id,v_lead.company_name,v_lead.contact_name,v_lead.contact_email,v_lead.contact_phone) returning id into v_client_id;
  insert into public.projects(client_id,lead_id,project_name,requirements,value,currency,salesperson_id,artist_id,deadline,status,progress)
  values(v_client_id,v_lead.id,btrim(p_project_name),coalesce(p_requirements,v_lead.requirements),p_project_value,coalesce(nullif(p_currency,''),'USD'),v_salesperson,p_artist_id,p_deadline,'planning',0)
  returning id into v_project_id;
  update public.leads set status='converted',converted_at=now(),updated_at=now() where id=v_lead.id;
  insert into public.audit_logs(actor_id,action,entity_type,entity_id,detail)
  values(v_actor,'lead.converted','project',v_project_id,jsonb_build_object('lead_id',v_lead.id,'client_id',v_client_id,'project_name',btrim(p_project_name)));
  insert into public.notifications(user_id,title,body,link)
  values(v_salesperson,'Lead converted to project',v_lead.company_name || ' was converted into ' || btrim(p_project_name),'/projects');
  if p_artist_id is not null then
    insert into public.notifications(user_id,title,body,link)
    values(p_artist_id,'New project assigned',btrim(p_project_name) || ' has been assigned to you.','/projects');
  end if;
  return v_project_id;
end; $$;
revoke all on function public.convert_lead_to_project(uuid,text,numeric,text,uuid,uuid,date,text) from public,anon;
grant execute on function public.convert_lead_to_project(uuid,text,numeric,text,uuid,uuid,date,text) to authenticated;