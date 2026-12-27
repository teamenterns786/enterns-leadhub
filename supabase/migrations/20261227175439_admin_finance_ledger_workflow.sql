-- Admin-only client receipt editing and employee payout ledger actions.
-- Ledger rows are corrected by void-and-replace, never overwritten.

create or replace function public.admin_update_commission_settings(
  p_default_artist_pct numeric,p_default_salesperson_pct numeric
) returns void language plpgsql security definer set search_path=''
as $$
begin
  if not private.is_admin() then raise exception 'Admin access required' using errcode='42501'; end if;
  if p_default_artist_pct<0 or p_default_artist_pct>100 or p_default_salesperson_pct<0 or p_default_salesperson_pct>100
    or p_default_artist_pct+p_default_salesperson_pct>100 then
    raise exception 'Commission percentages must be valid and total no more than 100%%' using errcode='22023';
  end if;
  insert into public.commission_settings(id,default_artist_pct,default_salesperson_pct,updated_by,updated_at)
  values(true,p_default_artist_pct,p_default_salesperson_pct,auth.uid(),now())
  on conflict(id) do update set default_artist_pct=excluded.default_artist_pct,
    default_salesperson_pct=excluded.default_salesperson_pct,updated_by=auth.uid(),updated_at=now();
  insert into public.audit_logs(actor_id,action,entity_type,detail)
  values(auth.uid(),'commission.defaults_updated','settings',jsonb_build_object(
    'default_artist_pct',p_default_artist_pct,'default_salesperson_pct',p_default_salesperson_pct
  ));
end;
$$;
revoke all on function public.admin_update_commission_settings(numeric,numeric) from public,anon;
grant execute on function public.admin_update_commission_settings(numeric,numeric) to authenticated;

create or replace function public.admin_record_client_payment(
  p_project_id uuid,p_amount numeric,p_received_on date,p_method text default null,p_reference text default null
) returns uuid language plpgsql security definer set search_path=''
as $$
declare v_id uuid; v_project public.projects%rowtype;
begin
  if not private.is_admin() then raise exception 'Admin access required' using errcode='42501'; end if;
  select * into v_project from public.projects where id=p_project_id;
  if not found then raise exception 'Project not found' using errcode='P0002'; end if;
  if p_amount is null or p_amount<=0 then raise exception 'Payment amount must be greater than zero' using errcode='22023'; end if;
  if p_received_on is null then raise exception 'Payment date is required' using errcode='22023'; end if;
  insert into public.client_payments(project_id,amount,received_on,method,reference,created_by)
  values(p_project_id,round(p_amount,2),p_received_on,nullif(btrim(p_method),''),nullif(btrim(p_reference),''),auth.uid())
  returning id into v_id;
  insert into public.audit_logs(actor_id,action,entity_type,entity_id,detail)
  values(auth.uid(),'client_payment.recorded','client_payment',v_id,jsonb_build_object(
    'project_id',p_project_id,'amount',round(p_amount,2),'currency',v_project.currency,'received_on',p_received_on
  ));
  return v_id;
end;
$$;
revoke all on function public.admin_record_client_payment(uuid,numeric,date,text,text) from public,anon;
grant execute on function public.admin_record_client_payment(uuid,numeric,date,text,text) to authenticated;

create or replace function public.admin_edit_client_payment(
  p_payment_id uuid,p_amount numeric,p_received_on date,p_method text default null,p_reference text default null,p_reason text default null
) returns uuid language plpgsql security definer set search_path=''
as $$
declare v_old public.client_payments%rowtype; v_new_id uuid;
begin
  if not private.is_admin() then raise exception 'Admin access required' using errcode='42501'; end if;
  if p_amount is null or p_amount<=0 or p_received_on is null then raise exception 'Enter a valid amount and payment date' using errcode='22023'; end if;
  select * into v_old from public.client_payments where id=p_payment_id for update;
  if not found or v_old.voided_at is not null then raise exception 'Payment is missing or already voided' using errcode='P0002'; end if;
  update public.client_payments set voided_at=now(),void_reason=coalesce(nullif(btrim(p_reason),''),'Edited by Admin; replacement record created')
  where id=p_payment_id;
  insert into public.client_payments(project_id,amount,received_on,method,reference,created_by)
  values(v_old.project_id,round(p_amount,2),p_received_on,nullif(btrim(p_method),''),nullif(btrim(p_reference),''),auth.uid())
  returning id into v_new_id;
  insert into public.audit_logs(actor_id,action,entity_type,entity_id,detail)
  values(auth.uid(),'client_payment.corrected','client_payment',p_payment_id,jsonb_build_object(
    'replacement_payment_id',v_new_id,'old_amount',v_old.amount,'new_amount',round(p_amount,2),
    'old_received_on',v_old.received_on,'new_received_on',p_received_on,'reason',p_reason
  ));
  return v_new_id;
end;
$$;
revoke all on function public.admin_edit_client_payment(uuid,numeric,date,text,text,text) from public,anon;
grant execute on function public.admin_edit_client_payment(uuid,numeric,date,text,text,text) to authenticated;

create or replace function public.admin_void_client_payment(p_payment_id uuid,p_reason text)
returns void language plpgsql security definer set search_path=''
as $$
declare v_payment public.client_payments%rowtype;
begin
  if not private.is_admin() then raise exception 'Admin access required' using errcode='42501'; end if;
  if nullif(btrim(p_reason),'') is null then raise exception 'A reason is required to void a payment' using errcode='22023'; end if;
  select * into v_payment from public.client_payments where id=p_payment_id for update;
  if not found or v_payment.voided_at is not null then raise exception 'Payment is missing or already voided' using errcode='P0002'; end if;
  update public.client_payments set voided_at=now(),void_reason=btrim(p_reason) where id=p_payment_id;
  insert into public.audit_logs(actor_id,action,entity_type,entity_id,detail)
  values(auth.uid(),'client_payment.voided','client_payment',p_payment_id,jsonb_build_object(
    'project_id',v_payment.project_id,'amount',v_payment.amount,'reason',btrim(p_reason)
  ));
end;
$$;
revoke all on function public.admin_void_client_payment(uuid,text) from public,anon;
grant execute on function public.admin_void_client_payment(uuid,text) to authenticated;

create or replace function public.admin_record_employee_payout(
  p_project_id uuid,p_payee_id uuid,p_amount numeric,p_paid_on date,p_method text default null,p_reference text default null
) returns uuid language plpgsql security definer set search_path=''
as $$
declare
  v_project public.projects%rowtype;
  v_payee_role text;
  v_pct numeric(5,2);
  v_received numeric;
  v_payable numeric;
  v_paid numeric;
  v_due numeric;
  v_id uuid;
begin
  if not private.is_admin() then raise exception 'Admin access required' using errcode='42501'; end if;
  if p_amount is null or p_amount<=0 or p_paid_on is null then raise exception 'Enter a valid payout amount and date' using errcode='22023'; end if;
  select * into v_project from public.projects where id=p_project_id for update;
  if not found then raise exception 'Project not found' using errcode='P0002'; end if;
  select role into v_payee_role from public.profiles where id=p_payee_id and status='active';
  if v_payee_role is null or v_payee_role not in ('artist','salesperson') then raise exception 'Payee must be an active Artist or Salesperson' using errcode='22023'; end if;
  if v_payee_role='artist' and v_project.artist_id is distinct from p_payee_id then raise exception 'This Artist is not assigned to the project' using errcode='22023'; end if;
  if v_payee_role='salesperson' and (v_project.lead_origin<>'salesperson' or v_project.salesperson_id is distinct from p_payee_id) then
    raise exception 'This project has no commission for the selected Salesperson' using errcode='22023';
  end if;
  if v_project.approved_at is null then raise exception 'Admin must approve project completion before commission can be paid' using errcode='55000'; end if;
  select case when v_payee_role='artist' then c.artist_pct else c.salesperson_pct end into v_pct
  from public.commission_versions c where c.project_id=p_project_id order by c.version desc limit 1;
  v_pct:=coalesce(v_pct,0);
  select least(coalesce(sum(amount),0),v_project.value) into v_received
    from public.client_payments where project_id=p_project_id and voided_at is null;
  v_payable:=case when v_project.value>0 then round(v_received*v_pct/100,2) else 0 end;
  select coalesce(sum(amount),0) into v_paid from public.payouts
    where project_id=p_project_id and payee_id=p_payee_id and status='paid' and voided_at is null;
  v_due:=greatest(v_payable-v_paid,0);
  if round(p_amount,2)>v_due then raise exception 'Payout exceeds available commission. Current payable balance: %',v_due using errcode='22023'; end if;
  insert into public.payouts(project_id,payee_id,amount,paid_on,method,reference,status,created_by)
  values(p_project_id,p_payee_id,round(p_amount,2),p_paid_on,nullif(btrim(p_method),''),nullif(btrim(p_reference),''),'paid',auth.uid())
  returning id into v_id;
  insert into public.audit_logs(actor_id,action,entity_type,entity_id,detail)
  values(auth.uid(),'employee_payout.recorded','payout',v_id,jsonb_build_object(
    'project_id',p_project_id,'payee_id',p_payee_id,'amount',round(p_amount,2),'paid_on',p_paid_on
  ));
  return v_id;
end;
$$;
revoke all on function public.admin_record_employee_payout(uuid,uuid,numeric,date,text,text) from public,anon;
grant execute on function public.admin_record_employee_payout(uuid,uuid,numeric,date,text,text) to authenticated;

create or replace function public.admin_void_employee_payout(p_payout_id uuid,p_reason text)
returns void language plpgsql security definer set search_path=''
as $$
declare v_payout public.payouts%rowtype;
begin
  if not private.is_admin() then raise exception 'Admin access required' using errcode='42501'; end if;
  if nullif(btrim(p_reason),'') is null then raise exception 'A reason is required to void a payout' using errcode='22023'; end if;
  select * into v_payout from public.payouts where id=p_payout_id for update;
  if not found or v_payout.status<>'paid' or v_payout.voided_at is not null then raise exception 'Payout is missing or already voided' using errcode='P0002'; end if;
  update public.payouts set voided_at=now(),void_reason=btrim(p_reason) where id=p_payout_id;
  insert into public.audit_logs(actor_id,action,entity_type,entity_id,detail)
  values(auth.uid(),'employee_payout.voided','payout',p_payout_id,jsonb_build_object(
    'project_id',v_payout.project_id,'payee_id',v_payout.payee_id,'amount',v_payout.amount,'reason',btrim(p_reason)
  ));
end;
$$;
revoke all on function public.admin_void_employee_payout(uuid,text) from public,anon;
grant execute on function public.admin_void_employee_payout(uuid,text) to authenticated;

-- Notify payees when a payout is recorded or voided. Admin-only writes remain private.
create or replace function private.notify_payout_activity()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_project_name text; v_title text;
begin
  select project_name into v_project_name from public.projects where id=new.project_id;
  if tg_op='INSERT' then v_title:='Payment statement updated';
  elsif new.status is distinct from old.status or new.voided_at is distinct from old.voided_at then v_title:='Payout status changed';
  else return new; end if;
  if new.payee_id is not null then
    perform private.create_user_notification(new.payee_id,v_title,
      coalesce(v_project_name,'A project') || ' payout of ' || new.amount::text ||
      case when new.voided_at is not null then ' was voided.' else ' was recorded.' end,'/');
  end if;
  return new;
end;
$$;

-- Protect the financial ledgers from direct client-side writes. Corrections go through RPCs.
drop trigger if exists client_payments_immutable on public.client_payments;
create trigger client_payments_immutable before update or delete on public.client_payments
for each row execute function public.prevent_finance_mutation();
revoke insert,update,delete on public.client_payments from authenticated;
grant select on public.client_payments to authenticated;
revoke insert,update,delete on public.payouts from authenticated;
grant select on public.payouts to authenticated;
revoke insert,update,delete on public.commission_versions from authenticated;
grant select on public.commission_versions to authenticated;
revoke insert,update on public.commission_settings from authenticated;
grant select on public.commission_settings to authenticated;
