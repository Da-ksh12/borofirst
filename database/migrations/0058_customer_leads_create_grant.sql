-- ═══════════════════════════════════════════════════════════════════════════
-- 0058 — GRANT customer ROLE leads.create
-- ═══════════════════════════════════════════════════════════════════════════
-- Reproduced live: an authenticated customer submitting the real onboarding
-- wizard (`/onboarding/customer`, `useSubmitOnboarding()` in data/leads.ts,
-- already wired to a real `leads` insert/update — not a stub) got a genuine
-- 403 on the very first draft-save:
--
--   POST /rest/v1/leads → 42501 new row violates row-level security policy
--
-- `leads_insert`'s `with check` (0021) is exactly `has_permission('leads',
-- 'create')`. The `customer` role held 7 permissions
-- (dashboard.view, applications.view, documents.view, documents.create,
-- kyc.view, tickets.view, tickets.create) — `leads.create` was never among
-- them. There is no other lead-creation path for a self-service customer
-- (no public/anon RPC, no Edge Function) — this is the one and only entry
-- point the schema, the route guard (`roles={CUSTOMER}` on
-- `/onboarding/customer`) and the already-built form all agree on. Every
-- piece of the flow was real except this one grant, so it could never
-- have completed for an actual customer account, only for staff/admin
-- testing with broader roles.
-- ═══════════════════════════════════════════════════════════════════════════

\set ON_ERROR_STOP on
begin;

insert into role_permissions (role_id, permission_id)
select r.id, p.id
  from roles r, permissions p
 where r.code = 'customer'
   and p.code = 'leads.create'
on conflict (role_id, permission_id) do nothing;

commit;
