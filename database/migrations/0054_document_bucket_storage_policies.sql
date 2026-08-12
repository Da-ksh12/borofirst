-- ═══════════════════════════════════════════════════════════════════════════
-- 0054 — STORAGE POLICIES FOR THE SEVEN DOCUMENT BUCKETS
-- ═══════════════════════════════════════════════════════════════════════════
-- `storage.objects` had exactly three policies, all scoped to `profile-images`
-- (own-folder read/write). `customer-documents`, `partner-documents`,
-- `employee-documents`, `kyc`, `property`, `loan` and `reports` had none.
--
-- Reproduced live: a real authenticated upload (`rm1`, holding
-- `documents.create`) to the `kyc` bucket returned 403 from Storage itself —
-- `new row violates row-level security policy`, `AccessDenied` — before the
-- request ever reached `useUploadDocument()`'s second step, the metadata
-- insert into `public.documents`. That metadata insert works correctly now
-- (0051–0053); the file it is supposed to describe could never have been
-- written in the first place. This is not a variant of the documents-table
-- bug — it is a separate, total gap: no non-superadmin, non-service-role
-- caller has ever been able to upload a real document to this application.
--
-- ── The rule, and why it is not a new one ───────────────────────────────────
-- Write access mirrors `documents_insert` exactly: `has_permission('documents',
-- 'create')`. Read access mirrors `documents_read` exactly: a caller may
-- download an object if they may see the `documents` row that describes it
-- (joined on `bucket` + `object_path`, the same pair `useUploadDocument()`
-- writes together in the same transaction pair). Neither rule is invented —
-- both already exist and are already tested; this migration extends them to
-- the layer where the actual bytes live, rather than defining a second,
-- independent authorization concept for storage.
-- ═══════════════════════════════════════════════════════════════════════════

\set ON_ERROR_STOP on
begin;

-- The seven document-carrying buckets, everything except `profile-images`
-- (which keeps its own dedicated own-folder policies, untouched here).
create policy document_buckets_insert on storage.objects
  for insert
  with check (
    bucket_id in (
      'customer-documents', 'partner-documents', 'employee-documents',
      'kyc', 'property', 'loan', 'reports'
    )
    and has_permission('documents', 'create')
  );

create policy document_buckets_read on storage.objects
  for select
  using (
    bucket_id in (
      'customer-documents', 'partner-documents', 'employee-documents',
      'kyc', 'property', 'loan', 'reports'
    )
    and exists (
      select 1 from documents d
       where d.bucket = storage.objects.bucket_id
         and d.object_path = storage.objects.name
         and can_view_document(d.customer_id, d.partner_id, d.employee_id, d.id)
    )
  );

commit;
