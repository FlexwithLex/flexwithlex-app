-- 008: clients only receive their own workouts from shared data (applied 22 Dec 2026).
create or replace function public.client_shared() returns jsonb language sql stable security definer set search_path to '' as $f$
  select s.data || jsonb_build_object('wo', coalesce((
    select jsonb_object_agg(e.key, e.value) from jsonb_each(coalesce(s.data->'wo','{}'::jsonb)) e
    where left(e.key,2) <> 'p_' or starts_with(e.key, 'p_'||c.id||'_') or position('"'||e.key||'"' in c.data::text) > 0), '{}'::jsonb))
  from public.profiles p join public.clients c on c.id = p.client_id join public.shared s on s.coach_id = c.coach_id
  where p.id = (select auth.uid()) and p.role = 'client';
$f$;
revoke all on function public.client_shared() from public, anon;
grant execute on function public.client_shared() to authenticated;
-- STILL TO DO (needs Lex to approve): drop policy "clients read coach shared" on public.shared
