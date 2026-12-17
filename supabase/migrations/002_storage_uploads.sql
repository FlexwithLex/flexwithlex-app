-- Private bucket for uploads: coach library at <coach_uid>/library/..., client files at clients/<client_id>/...
insert into storage.buckets (id, name, public, file_size_limit)
values ('uploads','uploads', false, 52428800)
on conflict (id) do nothing;

create policy "coach uploads all" on storage.objects for all to authenticated
using (bucket_id = 'uploads' and (select private.is_coach()) and (
  (storage.foldername(name))[1] = (select auth.uid())::text
  or ((storage.foldername(name))[1] = 'clients' and exists(select 1 from public.clients c where c.id = (storage.foldername(name))[2] and c.coach_id = (select auth.uid())))
))
with check (bucket_id = 'uploads' and (select private.is_coach()) and (
  (storage.foldername(name))[1] = (select auth.uid())::text
  or ((storage.foldername(name))[1] = 'clients' and exists(select 1 from public.clients c where c.id = (storage.foldername(name))[2] and c.coach_id = (select auth.uid())))
));

create policy "client reads coach library" on storage.objects for select to authenticated
using (bucket_id = 'uploads' and (storage.foldername(name))[1] = (select private.my_coach_id())::text and (storage.foldername(name))[2] = 'library');

create policy "client manages own files" on storage.objects for all to authenticated
using (bucket_id = 'uploads' and (storage.foldername(name))[1] = 'clients' and (storage.foldername(name))[2] = (select private.my_client_id()))
with check (bucket_id = 'uploads' and (storage.foldername(name))[1] = 'clients' and (storage.foldername(name))[2] = (select private.my_client_id()));
