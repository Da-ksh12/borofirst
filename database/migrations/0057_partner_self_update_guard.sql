-- ═══════════════════════════════════════════════════════════════════════════
-- 0057 — CLOSE THE partners_self_update PRIVILEGE-ESCALATION GAP
-- ═══════════════════════════════════════════════════════════════════════════
-- Found while wiring the real Partner Onboarding self-service form (RC-2
-- follow-on work). `partners_self_update` (0021) is:
--
--   using (id = auth_partner_id()) with check (id = auth_partner_id())
--
-- with no column restriction — a partner holds unrestricted UPDATE on every
-- column of their own row, including `status`, `tier`, `category_id`,
-- `relationship_manager_id` and `parent_partner_id`. Nothing stopped a
-- partner from setting their own `status` straight to `active`, bypassing
-- the admin review this whole flow's own copy promises ("reviewed by our
-- admin team within 2 business days") — the exact same shape of gap
-- `leads_update` had before migration 0055, just on a different table.
--
-- Fix, same pattern as 0055's `enforce_lead_assignment_permission()`: a
-- BEFORE UPDATE trigger blocking changes to the admin-owned columns unless
-- the caller holds `partners.edit` — reusing `has_permission()`, not a new
-- authorization concept. Every legitimate self-service field (name, contact,
-- business/bank/KYC details) is untouched; only the workflow-state and
-- hierarchy columns are guarded.
-- ═══════════════════════════════════════════════════════════════════════════

\set ON_ERROR_STOP on
begin;

create or replace function enforce_partner_admin_fields()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if (
    new.status is distinct from old.status
    or new.tier is distinct from old.tier
    or new.category_id is distinct from old.category_id
    or new.relationship_manager_id is distinct from old.relationship_manager_id
    or new.parent_partner_id is distinct from old.parent_partner_id
    or new.org_unit_id is distinct from old.org_unit_id
    or new.onboarded_on is distinct from old.onboarded_on
    or new.activated_on is distinct from old.activated_on
    or new.suspended_on is distinct from old.suspended_on
    or new.suspension_reason is distinct from old.suspension_reason
    or new.blacklisted_on is distinct from old.blacklisted_on
    or new.blacklist_reason is distinct from old.blacklist_reason
  )
  and not (select has_permission('partners', 'edit'))
  and not (select is_super_admin())
  then
    raise exception 'Changing partner status, tier or hierarchy requires the partners.edit permission'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

comment on function enforce_partner_admin_fields is
  'Closes the partners_self_update bypass: self-service profile edits must '
  'not be able to change workflow state or hierarchy. See 0057.';

drop trigger if exists trg_partners_enforce_admin_fields on partners;
create trigger trg_partners_enforce_admin_fields
  before update on partners
  for each row execute function enforce_partner_admin_fields();

commit;
