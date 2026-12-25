-- ═══════════════════════════════════════════════════════════════════════════
-- 0076 — resolve_sales_hierarchy(): recognise 'branch_manager' as BSM
-- ═══════════════════════════════════════════════════════════════════════════
-- Found while wiring 0074's hierarchy revenue-share engine to real data:
-- `resolve_sales_hierarchy()` (0073) only matched role code 'bsm' ("Business
-- Sales Manager"), but every actually-seeded branch-level manager in this
-- schema holds 'branch_manager' ("Branch Sales Manager") instead — 'bsm' is
-- a catalog role nobody is assigned. BF-BP-HRSP v1.1 itself calls this level
-- "BSM/Branch Partner", i.e. the two are the same organisational position
-- under two different codes from different design iterations.
--
-- Without this fix, every hierarchy revenue-share distribution's BSM leg
-- would resolve to `on_hold` / `hierarchy_incomplete` for every real branch
-- manager in the system — not because the hierarchy is actually incomplete,
-- but because of a role-code label mismatch. The output key stays 'bsm' (the
-- Applications detail drawer and 0074 both already read that key); only the
-- matching role codes widen.
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function resolve_sales_hierarchy(p_employee_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce(
    jsonb_object_agg(x.out_code, jsonb_build_object('employee_id', x.employee_id, 'name', x.name)),
    '{}'::jsonb
  )
  from (
    select distinct on (out_code)
      case when r.code = 'branch_manager' then 'bsm' else r.code end as out_code,
      e.id as employee_id, u.full_name as name
    from employee_hierarchy_closure h
    join employees e on e.id = h.manager_id and e.deleted_at is null
    join users u on u.id = e.user_id
    join user_roles ur on ur.user_id = e.user_id
    join roles r on r.id = ur.role_id
    where h.subordinate_id = p_employee_id
      and r.code in ('bsm', 'branch_manager', 'rsm', 'zsm', 'nsm')
    -- Nearest holder of each (normalised) role wins.
    order by out_code, h.depth
  ) x;
$$;

comment on function resolve_sales_hierarchy is
  'Given an employee, returns the nearest ancestor (self included, depth 0) '
  'holding each of bsm/rsm/zsm/nsm, as {code: {employee_id, name}}. ''bsm'' '
  'matches EITHER role code bsm or branch_manager (0076) — the same '
  'organisational position under two different catalog codes. Runs '
  'SECURITY DEFINER because resolving it otherwise requires reading other '
  'employees'' user_roles rows, which user_roles_read (0021) restricts to '
  'roles.view holders — org-chart position, not privileged data, so this is '
  'granted to every authenticated user rather than gated further.';
