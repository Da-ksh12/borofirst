-- ═══════════════════════════════════════════════════════════════════════════
-- 0050 — FIX INFINITE RECURSION IN documents / document_links RLS
-- ═══════════════════════════════════════════════════════════════════════════
-- Reproduced live as rm1@borofirst.test:
--
--   GET /rest/v1/documents?...&limit=200
--   → 42P17: infinite recursion detected in policy for relation "documents"
--
-- `documents_read`'s USING clause queries `document_links` (RLS-protected).
-- `document_links_read`'s USING clause queries `documents` (RLS-protected).
-- Evaluating either policy requires evaluating the other, forever. This
-- predates this sprint and is unrelated to the Lead CRUD work — found only
-- because a real browser session hit the Documents page and produced a real
-- 500, which is exactly the class of bug source-reading cannot catch.
--
-- ── The fix, and why it actually breaks the cycle ───────────────────────────
-- `has_permission()` and `can_access_case()` already read RLS-protected
-- tables (`users`, `role_permissions`, `customers`, …) from inside dozens of
-- policies across this schema without recursing, because SECURITY DEFINER
-- SQL functions are never inlined by the planner — inlining would collapse
-- the privilege boundary the whole feature exists to provide. A raw subquery
-- against an RLS table stays inside the same policy-expansion pass as its
-- caller; a call through a SECURITY DEFINER function is an opaque boundary to
-- that pass. `document_links_read`'s bug was a raw subquery where every other
-- cross-table check in this schema already uses a function. This migration
-- makes it consistent with the rest of the schema, not an exception to it.
--
-- `can_view_document()` below is `documents_read`'s existing visibility logic,
-- moved into a function so both policies can share ONE definition of "can this
-- caller see this document" instead of `document_links_read` re-deriving a
-- weaker one (its old form only checked the row's existence, which the
-- document_links.document_id FK already guarantees — it was not actually
-- checking visibility at all, just failing before it ever got the chance to).
-- ═══════════════════════════════════════════════════════════════════════════

\set ON_ERROR_STOP on
begin;

create or replace function can_view_document(p_document_id uuid)
returns boolean
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $$
  select exists (
    select 1
      from documents doc
     where doc.id = p_document_id
       and has_permission('documents', 'view')
       and (
         (doc.customer_id is not null and exists (
           select 1 from customers c
            where c.id = doc.customer_id
              and can_access_case(c.relationship_manager_id, c.org_unit_id,
                                   c.source_partner_id, c.id)
         ))
         or (doc.partner_id is not null
             and doc.partner_id = any (auth_partner_scope()))
         or (doc.employee_id is not null
             and doc.employee_id = auth_employee_id())
         or exists (
           select 1
             from document_links dl
             join applications a on a.id = dl.application_id
            where dl.document_id = doc.id
              and can_access_case(a.assigned_to_id, a.org_unit_id,
                                   a.partner_id, a.customer_id)
         )
       )
  );
$$;

comment on function can_view_document is
  'documents_read''s visibility logic, callable. SECURITY DEFINER breaks the '
  'documents<->document_links RLS cycle fixed in 0050 — see migration for why '
  'a function call does not recurse where a raw subquery did.';

-- documents_read: same effective logic as before, now expressed through the
-- shared function instead of inline (so there is exactly one place this rule
-- lives, not two that can drift).
drop policy if exists documents_read on documents;
create policy documents_read on documents
  for select
  using (can_view_document(id));

-- document_links_read: was "does the row exist" (vacuously true given the FK
-- constraint already guarantees it). Now genuinely "can the caller see the
-- document this link points to" — the fix and a correctness improvement
-- together, not a behavior change any legitimate caller will notice, since
-- nothing before this could actually execute this policy at all.
drop policy if exists document_links_read on document_links;
create policy document_links_read on document_links
  for select
  using (can_view_document(document_id));

commit;
