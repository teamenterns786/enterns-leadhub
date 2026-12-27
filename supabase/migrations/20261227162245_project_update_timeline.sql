create table if not exists public.project_updates (
 id uuid primary key default gen_random_uuid(),
 project_id uuid not null references public.projects(id) on delete cascade,
 author_id uuid references public.profiles(id) on delete set null,
 author_name text not null,
 status text not null,
 progress integer not null check(progress between 0 and 100),
 note text,
 created_at timestamptz not null default now()
);
create index if not exists project_updates_project_created_idx on public.project_updates(project_id,created_at desc);
alter table public.project_updates enable row level security;
create policy "project updates visible to assigned parties or admin" on public.project_updates for select to authenticated
using(private.is_admin() or exists(select 1 from public.projects p where p.id=project_updates.project_id and (p.salesperson_id=(select auth.uid()) or p.artist_id=(select auth.uid()))));
revoke all on public.project_updates from anon,authenticated;
grant select on public.project_updates to authenticated;
create or replace function private.log_project_delivery_update() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_author_name text;
begin
 if old.status is distinct from new.status or old.progress is distinct from new.progress or old.description is distinct from new.description then
  select p.full_name into v_author_name from public.profiles p where p.id=(select auth.uid());
  insert into public.project_updates(project_id,author_id,author_name,status,progress,note)
  values(new.id,(select auth.uid()),coalesce(v_author_name,'System'),new.status,new.progress,new.description);
 end if;
 return new;
end;
$$;
revoke all on function private.log_project_delivery_update() from public,anon,authenticated;
create trigger log_project_delivery_update after update of status,progress,description on public.projects for each row execute function private.log_project_delivery_update();
