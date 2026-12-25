-- ═══════════════════════════════════════════════════════════════════════════
-- 22 — SHARE BUCKET   (run once in Supabase → SQL Editor. Safe to run twice.)
--
--   • A private place for the ZIP of an application, so WhatsApp / Gmail messages can carry a
--     download link that works for 7 days. Nothing existing is changed or deleted.
-- ═══════════════════════════════════════════════════════════════════════════

-- A private bucket for the ZIP of an application that staff share by WhatsApp or e-mail.
-- Websites cannot attach a file to WhatsApp or Gmail, so the message carries a time-limited download link instead
-- (created with createSignedUrl, valid 7 days). Each person can only write and read inside their own folder
-- (<their user id>/…), and only people who may upload documents can use it.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('shares', 'shares', false, 104857600, array['application/zip'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists shares_insert on storage.objects;
create policy shares_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'shares'
    and (storage.foldername(name))[1] = auth.uid()::text
    and ((select is_super_admin()) or (select has_permission('documents', 'create')))
  );

drop policy if exists shares_read on storage.objects;
create policy shares_read on storage.objects
  for select to authenticated
  using (bucket_id = 'shares' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists shares_delete on storage.objects;
create policy shares_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'shares' and (storage.foldername(name))[1] = auth.uid()::text);
