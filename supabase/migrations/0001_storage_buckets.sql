-- ═══════════════════════════════════════════════════════════════════════════
-- Phase 03 — Storage buckets
--
-- Creates the eight buckets required by the Borofirst platform.
-- CONFIGURATION ONLY: no objects are uploaded and no business tables are
-- created here.
--
-- Access policies are deliberately restrictive: every private bucket denies
-- all client access by default, so nothing is world-readable before the
-- business roles exist (Phase 03b). Policies are widened per-bucket once the
-- `users` table and role model land.
-- ═══════════════════════════════════════════════════════════════════════════

-- ── Buckets ────────────────────────────────────────────────────────────────
-- id, name, public, file_size_limit (bytes), allowed_mime_types

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('customer-documents', 'customer-documents', false, 26214400,
   array['application/pdf','image/jpeg','image/png','image/webp']),

  ('partner-documents',  'partner-documents',  false, 26214400,
   array['application/pdf','image/jpeg','image/png','image/webp']),

  ('employee-documents', 'employee-documents', false, 26214400,
   array['application/pdf','image/jpeg','image/png','image/webp']),

  ('kyc',                'kyc',                false, 15728640,
   array['application/pdf','image/jpeg','image/png','image/webp']),

  ('property',           'property',           false, 52428800,
   array['application/pdf','image/jpeg','image/png','image/webp']),

  ('loan',               'loan',               false, 52428800,
   array['application/pdf','image/jpeg','image/png','image/webp']),

  ('profile-images',     'profile-images',     true,   2097152,
   array['image/jpeg','image/png','image/webp']),

  ('reports',            'reports',            false, 104857600,
   array['application/pdf','image/jpeg','image/png','image/webp',
         'application/vnd.ms-excel',
         'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
         'text/csv'])
on conflict (id) do update
  set public            = excluded.public,
      file_size_limit   = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- ── Policies ───────────────────────────────────────────────────────────────
-- RLS is already enabled on storage.objects by Supabase.

-- profile-images: public read (avatars are rendered by <img> without a signed URL).
drop policy if exists "profile_images_public_read" on storage.objects;
create policy "profile_images_public_read"
  on storage.objects for select
  using (bucket_id = 'profile-images');

-- profile-images: a signed-in user may write only inside their own uid/ prefix.
drop policy if exists "profile_images_owner_write" on storage.objects;
create policy "profile_images_owner_write"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'profile-images'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "profile_images_owner_update" on storage.objects;
create policy "profile_images_owner_update"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'profile-images'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- NOTE: the seven private buckets intentionally have NO client-facing policies
-- yet. With RLS enabled and no permissive policy, all anon/authenticated access
-- is denied. Reads and writes must go through the service_role (Edge Functions)
-- or signed URLs until the role model exists in Phase 03b.
