-- ═══════════════════════════════════════════════════════════════════════════
-- 0052 — FIX documents_read FOR INSERT … RETURNING
-- ═══════════════════════════════════════════════════════════════════════════
-- `can_view_document(p_document_id)` (0050) took a document id and re-queried
-- `documents` internally to fetch its own ownership columns. That is fine for
-- a plain SELECT and fine for `document_links_read` (a different table
-- referencing an already-committed document from a separate, later command) —
-- but `documents_read`'s own policy calling it created a document row
-- re-querying `documents` from within the SAME INSERT that is still creating
-- that very row.
--
-- Proven two ways before writing this:
--   1. `INSERT ... RETURNING id` on `documents` failed RLS even after 0051
--      correctly set employee_id (confirmed by a separate SELECT in the same
--      transaction finding the row — the trigger was never the problem).
--   2. Temporarily swapping `documents_read` for a value-based predicate (no
--      re-query) inside a rolled-back transaction let the identical INSERT …
--      RETURNING succeed immediately.
--
-- The fix: `documents_read` now passes its own row's ownership columns as
-- values, exactly the pattern `can_access_case()` already uses successfully
-- everywhere else in this schema (`leads_read`, `applications_read`,
-- `customers_read`, …) — none of which re-query their own table, which is
-- exactly why none of them hit this. `document_links_read` keeps the
-- document-id lookup, which stays safe: a document_links row is only ever
-- created after its document already exists, in a separate command.
-- ═══════════════════════════════════════════════════════════════════════════

\set ON_ERROR_STOP on
begin;

create or replace function can_view_document(
  p_customer_id uuid,
  p_partner_id  uuid,
  p_employee_id uuid,
  p_document_id uuid
)
returns boolean
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $$
  select has_permission('documents', 'view')
     and (
       (p_customer_id is not null and exists (
         select 1 from customers c
          where c.id = p_customer_id
            and can_access_case(c.relationship_manager_id, c.org_unit_id,
                                 c.source_partner_id, c.id)
       ))
       or (p_partner_id is not null and p_partner_id = any (auth_partner_scope()))
       or (p_employee_id is not null and p_employee_id = auth_employee_id())
       or (p_document_id is not null and exists (
         select 1
           from document_links dl
           join applications a on a.id = dl.application_id
          where dl.document_id = p_document_id
            and can_access_case(a.assigned_to_id, a.org_unit_id,
                                 a.partner_id, a.customer_id)
       ))
     );
$$;

comment on function can_view_document(uuid, uuid, uuid, uuid) is
  'Value-based — takes ownership columns directly rather than re-querying '
  'documents, so documents_read does not reference its own table mid-INSERT. '
  'See 0052.';

drop policy if exists documents_read on documents;
create policy documents_read on documents
  for select
  using (can_view_document(customer_id, partner_id, employee_id, id));

-- document_links has no ownership columns of its own — it looks the
-- document's up. Safe here: this policy is only ever evaluated for a
-- document_links row, which cannot exist before its document does.
create or replace function can_view_document(p_document_id uuid)
returns boolean
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $$
  select exists (
    select 1 from documents d
     where d.id = p_document_id
       and can_view_document(d.customer_id, d.partner_id, d.employee_id, d.id)
  );
$$;

comment on function can_view_document(uuid) is
  'document_id overload for document_links_read — looks up an already-'
  'committed document; safe because a link cannot predate its document. '
  'See 0052.';

drop policy if exists document_links_read on document_links;
create policy document_links_read on document_links
  for select
  using (can_view_document(document_id));

commit;
