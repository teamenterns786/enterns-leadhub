alter table public.payouts add column if not exists invoice_path text;

drop policy if exists "payouts payee read own" on public.payouts;
create policy "payouts payee read own" on public.payouts for select to authenticated using (payee_id = (select auth.uid()));

create or replace function private.get_my_commission_summary()
returns table (project_id uuid, project_name text, currency text, earned numeric, payable numeric, paid numeric, due numeric)
language sql stable security definer set search_path = '' as $$
with current_profile as (select p.role from public.profiles p where p.id=(select auth.uid()) and p.status='active'),
assigned_projects as (
 select p.id,p.project_name,p.currency,p.value,p.approved_at,
 case when cp.role='artist' then coalesce(cv.artist_pct,0) when cp.role='salesperson' then coalesce(cv.salesperson_pct,0) else 0 end as commission_pct,
 coalesce(sum(pay.amount) filter(where pay.status='paid'),0) as paid_amount
 from public.projects p cross join current_profile cp
 left join lateral (select c.artist_pct,c.salesperson_pct from public.commission_versions c where c.project_id=p.id order by c.version desc,c.created_at desc limit 1) cv on true
 left join public.payouts pay on pay.project_id=p.id and pay.payee_id=(select auth.uid())
 where p.salesperson_id=(select auth.uid()) or p.artist_id=(select auth.uid())
 group by p.id,p.project_name,p.currency,p.value,p.approved_at,cp.role,cv.artist_pct,cv.salesperson_pct
)
select a.id,a.project_name,a.currency,round((a.value*a.commission_pct/100)::numeric,2),
 case when a.approved_at is not null then round((a.value*a.commission_pct/100)::numeric,2) else 0::numeric end,
 a.paid_amount,greatest(case when a.approved_at is not null then round((a.value*a.commission_pct/100)::numeric,2) else 0::numeric end-a.paid_amount,0::numeric)
from assigned_projects a;
$$;
revoke all on function private.get_my_commission_summary() from public,anon;
grant usage on schema private to authenticated;
grant execute on function private.get_my_commission_summary() to authenticated;

create or replace function public.my_commission_summary()
returns table (project_id uuid, project_name text, currency text, earned numeric, payable numeric, paid numeric, due numeric)
language sql stable security invoker set search_path = '' as $$ select * from private.get_my_commission_summary(); $$;
revoke all on function public.my_commission_summary() from public,anon;
grant execute on function public.my_commission_summary() to authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('payout-invoices','payout-invoices',false,10485760,array['application/pdf','image/png','image/jpeg'])
on conflict(id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;

drop policy if exists "payout invoices read by payee or admin" on storage.objects;
create policy "payout invoices read by payee or admin" on storage.objects for select to authenticated using(bucket_id='payout-invoices' and (private.is_admin() or (storage.foldername(name))[1]=(select auth.uid())::text));
drop policy if exists "payout invoices upload by admin" on storage.objects;
create policy "payout invoices upload by admin" on storage.objects for insert to authenticated with check(bucket_id='payout-invoices' and private.is_admin());
drop policy if exists "payout invoices update by admin" on storage.objects;
create policy "payout invoices update by admin" on storage.objects for update to authenticated using(bucket_id='payout-invoices' and private.is_admin()) with check(bucket_id='payout-invoices' and private.is_admin());
drop policy if exists "payout invoices delete by admin" on storage.objects;
create policy "payout invoices delete by admin" on storage.objects for delete to authenticated using(bucket_id='payout-invoices' and private.is_admin());
