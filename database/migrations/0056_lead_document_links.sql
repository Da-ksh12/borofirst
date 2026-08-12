-- ═══════════════════════════════════════════════════════════════════════════
-- 0056 — document_links.lead_id  (the Lead Documents schema gap)
-- ═══════════════════════════════════════════════════════════════════════════
-- `document_links` (0012) has a column for every downstream workflow stage a
-- document can attach to — application, query, legal_review,
-- technical_review, sanction, disbursement — but none for the stage that
-- comes BEFORE all of them. A document collected while a case is still a
-- lead (a PAN card at first contact, before an application even exists) has
-- nowhere to attach except `documents.customer_id`, which does not exist yet
-- either — a lead only becomes a `customers` row on conversion (0007/0008).
-- Confirmed structurally: zero rows in `document_links` reference a lead by
-- any existing column, because there is no column capable of it.
--
-- This is additive, not a redesign. Every existing target column, its
-- indexes, its unique constraint and `documents_read`'s visibility logic
-- follow one repeated shape — this migration reproduces that exact shape for
-- `lead_id` and changes nothing about how application/query/review/sanction/
-- disbursement links already work:
--
--   column          uuid references <target>(id) on delete cascade
--   index           idx_document_links_<target> (<target>_id) where not null
--   uniqueness      uq_document_link_<target> (document_id, <target>_id)
--   visibility      documents_read / can_view_document() OR's in one more
--                   "linked to a <target> the caller can see via
--                   can_access_case()" branch
--
-- `can_view_document()`'s 4-argument, value-based form (0052) is extended,
-- not the 1-argument form — the 1-arg overload already calls the 4-arg one
-- internally, so it inherits this change for free; touching it directly
-- would reintroduce the self-reference-under-RETURNING bug 0052 exists to
-- avoid.
-- ═══════════════════════════════════════════════════════════════════════════

\set ON_ERROR_STOP on
begin;

-- ── The column ──────────────────────────────────────────────────────────────
alter table document_links
  add column lead_id uuid references leads (id) on delete cascade;

create index idx_document_links_lead on document_links (lead_id)
  where lead_id is not null;

create unique index uq_document_link_lead on document_links (document_id, lead_id)
  where lead_id is not null;

-- ── Widen the "at least one target" constraint ─────────────────────────────
alter table document_links drop constraint document_links_target_present;
alter table document_links add constraint document_links_target_present check (
  num_nonnulls(lead_id, application_id, query_id, legal_review_id,
               technical_review_id, sanction_id, disbursement_id) >= 1);

-- ── Visibility: one more OR branch, same shape as the application one ──────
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
       or (p_document_id is not null and exists (
         select 1
           from document_links dl
           join leads l on l.id = dl.lead_id
          where dl.document_id = p_document_id
            and l.deleted_at is null
            and can_access_case(l.assigned_to_id, l.org_unit_id,
                                 l.partner_id, l.customer_id)
       ))
     );
$$;

comment on function can_view_document(uuid, uuid, uuid, uuid) is
  'Value-based visibility for documents_read. Extended in 0056 with a lead '
  'branch alongside the pre-existing application branch — same shape, same '
  'can_access_case() primitive, no new authorization concept.';

commit;
