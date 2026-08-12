-- ═══════════════════════════════════════════════════════════════════════════
-- 0051 — DOCUMENT UPLOAD SELF-OWNERSHIP DEFAULT
-- ═══════════════════════════════════════════════════════════════════════════
-- Reproduced live as rm1@borofirst.test, sending the exact payload
-- `useUploadDocument()` (data/documents.ts) sends:
--
--   POST /rest/v1/documents  {document_type_id, title, bucket, object_path,
--                              file_name, mime_type, file_size_bytes, status}
--   → 42501: new row violates row-level security policy for table "documents"
--
-- Same class of bug as 0048 (leads), in a second table. `useUploadDocument()`
-- is otherwise a complete, correct service — real storage upload, orphan
-- cleanup on a failed metadata write, real signed URLs — it simply never sets
-- `customer_id` / `partner_id` / `employee_id`. `can_view_document()` (0050)
-- requires one of those (or an application link via `document_links`, which
-- is written in a SEPARATE follow-up insert, after this one) to grant
-- visibility. `.insert().select("id").single()` triggers an implicit
-- RETURNING, which re-checks the SELECT policy — so a document with no
-- ownership column set is invisible to its own uploader the instant it is
-- created, before `document_links` is ever reached.
--
-- This was a pre-existing gap in `documents_read` before 0050 touched it —
-- 0050 fixed the recursion and deliberately reproduced the original
-- visibility logic unchanged, since a security-relevant change beyond fixing
-- the crash was out of scope for that migration. This one adds exactly the
-- missing piece: an uploader can always see what they just uploaded.
-- ═══════════════════════════════════════════════════════════════════════════

\set ON_ERROR_STOP on
begin;

create or replace function documents_before_insert()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_employee_id uuid := auth_employee_id();
  v_customer_id uuid := auth_customer_id();
  v_partner_id  uuid := auth_partner_id();
begin
  if new.company_id is null then
    if v_employee_id is not null then
      select company_id into new.company_id from employees where id = v_employee_id;
    elsif v_customer_id is not null then
      select company_id into new.company_id from customers where id = v_customer_id;
    elsif v_partner_id is not null then
      select company_id into new.company_id from partners where id = v_partner_id;
    end if;
  end if;

  -- Only when the caller supplied none of the three: an explicit
  -- `customerId`/`propertyId`/`applicationId` in the upload call means the
  -- caller made a deliberate choice about whose document this is, and that
  -- choice is not second-guessed here.
  if new.customer_id is null and new.partner_id is null and new.employee_id is null then
    if v_employee_id is not null then
      new.employee_id := v_employee_id;
    elsif v_customer_id is not null then
      new.customer_id := v_customer_id;
    elsif v_partner_id is not null then
      new.partner_id := v_partner_id;
    end if;
  end if;

  return new;
end;
$$;

comment on function documents_before_insert is
  'Fills company_id and a self-ownership default so an uploaded document is '
  'visible to its own uploader under can_view_document(). See 0051.';

drop trigger if exists trg_documents_before_insert on documents;
create trigger trg_documents_before_insert
  before insert on documents
  for each row execute function documents_before_insert();

commit;
