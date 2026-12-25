-- ═══════════════════════════════════════════════════════════════════════════
-- 0072 — GRANT customer ROLE leads.edit
-- ═══════════════════════════════════════════════════════════════════════════
-- Reproduced live, walking the actual end-to-end journey for the first time
-- with a real self-signed-up customer (0070/0071 made that possible at all):
-- Step 1 of the onboarding wizard auto-saves via INSERT and succeeds, but
-- every step after that — and the final Submit — calls
-- `.update().eq("id", draftLeadId)` against the SAME row (useSubmitOnboarding,
-- data/leads.ts). `leads_update`'s USING clause (0021) is
-- `can_access_case(...) AND has_permission('leads','edit')`. 0058 granted
-- the customer role `leads.create` and, per its own comment, was reproduced
-- and fixed "live" without ever actually completing the multi-step wizard as
-- a real customer afterward — so this half of the same gap was never caught.
-- The failure is silent for steps 2–5 (saveProgress's auto-save is
-- deliberately fire-and-forget, `.catch(() => {})`, so a dropped connection
-- mid-wizard doesn't block someone from continuing) and only surfaces at the
-- very last step, Submit, as "Cannot coerce the result to a single JSON
-- object" — PostgREST's error for an UPDATE whose RLS-filtered RETURNING
-- matched zero rows, not an outright rejection.
--
-- Safe to grant: `leads_update`'s `with check` is the same
-- `can_access_case(...)` predicate as every other role's edit permission —
-- for the "customer" branch specifically that resolves to
-- `customer_id = auth_customer_id()`, so this can never let a customer edit
-- any lead but their own, regardless of what the grant itself allows.
-- ═══════════════════════════════════════════════════════════════════════════

\set ON_ERROR_STOP on
begin;

insert into role_permissions (role_id, permission_id)
select r.id, p.id
  from roles r, permissions p
 where r.code = 'customer'
   and p.code = 'leads.edit'
on conflict (role_id, permission_id) do nothing;

commit;
