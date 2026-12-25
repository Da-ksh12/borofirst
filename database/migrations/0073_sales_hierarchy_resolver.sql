-- ═══════════════════════════════════════════════════════════════════════════
-- 0073 — SALES HIERARCHY RESOLVER
-- ═══════════════════════════════════════════════════════════════════════════
-- The Application detail view needs "who is the BSM/RSM/ZSM/NSM over the
-- assigned employee" — org structure, not a privileged lookup. But resolving
-- it means reading OTHER people's `user_roles` rows, and `user_roles_read`
-- (0021) only grants that to the row's own user, a super admin, or a holder
-- of `roles.view` — an admin-tier permission most staff viewing an
-- application (a Credit Manager, an RM) do not hold. A plain client query
-- would come back empty for exactly the people who'd use this, not because
-- there's no hierarchy, but because they can't read the ancestor's role row.
--
-- This function does the read as SECURITY DEFINER and returns only what's
-- needed to label the chain: role code, employee id, and name — the same
-- information a company org chart already shows.

create or replace function resolve_sales_hierarchy(p_employee_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce(
    jsonb_object_agg(x.code, jsonb_build_object('employee_id', x.employee_id, 'name', x.name)),
    '{}'::jsonb
  )
  from (
    select distinct on (r.code)
      r.code, e.id as employee_id, u.full_name as name
    from employee_hierarchy_closure h
    join employees e on e.id = h.manager_id and e.deleted_at is null
    join users u on u.id = e.user_id
    join user_roles ur on ur.user_id = e.user_id
    join roles r on r.id = ur.role_id
    where h.subordinate_id = p_employee_id
      and r.code in ('bsm', 'rsm', 'zsm', 'nsm')
    -- Nearest holder of each role wins — the same role could technically
    -- appear twice up an irregular chain, and the closer one is the one
    -- actually accountable for this employee's business.
    order by r.code, h.depth
  ) x;
$$;

comment on function resolve_sales_hierarchy is
  'Given an employee, returns the nearest ancestor (self included, depth 0) '
  'holding each of bsm/rsm/zsm/nsm, as {code: {employee_id, name}}. Runs '
  'SECURITY DEFINER because resolving it otherwise requires reading other '
  'employees'' user_roles rows, which user_roles_read (0021) restricts to '
  'roles.view holders — org-chart position, not privileged data, so this is '
  'granted to every authenticated user rather than gated further.';

grant execute on function resolve_sales_hierarchy(uuid) to authenticated;
