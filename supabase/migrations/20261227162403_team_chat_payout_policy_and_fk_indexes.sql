create index if not exists project_updates_author_id_idx on public.project_updates(author_id);
create index if not exists team_messages_sender_id_idx on public.team_messages(sender_id);

drop policy if exists "payouts admin only" on public.payouts;
drop policy if exists "payouts payee read own" on public.payouts;
create policy "payouts admin or payee read" on public.payouts for select to authenticated
using(private.is_admin() or payee_id=(select auth.uid()));
create policy "payouts admin insert" on public.payouts for insert to authenticated with check(private.is_admin());
create policy "payouts admin update" on public.payouts for update to authenticated using(private.is_admin()) with check(private.is_admin());
create policy "payouts admin delete" on public.payouts for delete to authenticated using(private.is_admin());
