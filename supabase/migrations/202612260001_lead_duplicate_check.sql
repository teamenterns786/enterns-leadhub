-- Run only on an isolated staging database after schema review.
-- SECURITY INVOKER preserves the caller's existing lead visibility.
create or replace function public.find_duplicate_leads(
  p_company_name text, p_website text, p_contact_email text
) returns table(id uuid, company_name text)
language sql stable security invoker set search_path = ''
as $$
  select l.id, l.company_name::text
  from public.leads l
  where (nullif(btrim(p_company_name), '') is not null
         and lower(btrim(l.company_name)) = lower(btrim(p_company_name)))
     or (nullif(btrim(p_website), '') is not null
         and lower(btrim(l.website)) = lower(btrim(p_website)))
     or (nullif(btrim(p_contact_email), '') is not null
         and lower(btrim(l.contact_email)) = lower(btrim(p_contact_email)))
  limit 10;
$$;
revoke all on function public.find_duplicate_leads(text,text,text) from public, anon;
grant execute on function public.find_duplicate_leads(text,text,text) to authenticated;
