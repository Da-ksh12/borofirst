-- ═══════════════════════════════════════════════════════════════════════════
-- 18 — TEAM MEMBER ROLES   (run once in Supabase → SQL Editor. Safe to run twice.)
--
--   • "My Team" can show and filter people by their real role (e.g. Relationship Manager)
--     for ordinary managers too, not only for admins.
-- Nothing is changed or deleted. The website already works without this file
-- (until it is run, My Team filters by designation instead).
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══════════════════════════════════════════════════════════════════════════
-- 0097 — TEAM MEMBER ROLES
-- ═══════════════════════════════════════════════════════════════════════════
-- "My Team" lists the people a manager can see (employees_read, 0021) and now
-- filters them by role. But a person's role lives in `user_roles`, and
-- `user_roles_read` (0021) only lets a super admin, a roles.view holder or the
-- row's own user read it — so an ordinary manager would see every teammate
-- WITHOUT a role.
--
-- Same reasoning as resolve_sales_hierarchy (0073): who holds which role is org
-- chart information, not a privilege grant. This returns role code + full name
-- for exactly the employees the caller is already allowed to see in
-- `employees_read` (same five conditions), nothing more.

create or replace function team_member_roles()
returns table (employee_id uuid, role_code text, role_name text)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select e.id, r.code::text, r.name::text
  from employees e
  join user_roles ur on ur.user_id = e.user_id
  join roles r on r.id = ur.role_id
  where e.deleted_at is null
    and r.is_active and r.deleted_at is null
    and ur.valid_from <= now()
    and (ur.valid_until is null or ur.valid_until > now())
    and (
      (select is_super_admin())
      or (select auth_scope_level()) = 'company'
      or e.id in (select unnest(auth_team_scope()))
      or e.org_unit_id in (select unnest(auth_org_unit_scope()))
      or (select has_permission('users', 'view'))
    );
$$;

comment on function team_member_roles is
  'Role (code + full name) of every employee the caller may already see in '
  'employees_read. SECURITY DEFINER because user_roles_read hides other '
  'people''s roles from anyone without roles.view.';

grant execute on function team_member_roles() to authenticated;
