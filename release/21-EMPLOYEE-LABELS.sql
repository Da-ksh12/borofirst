-- ═══════════════════════════════════════════════════════════════════════════
-- 21 — EMPLOYEE LABELS   (run once in Supabase → SQL Editor. Safe to run twice.)
--
--   • "Reports to" is no longer blank for people whose manager sits at another office.
--     It only hands out a name, designation and branch. Nothing is changed or deleted.
-- (Already run on the live database on 19 Dec 2026.)
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══════════════════════════════════════════════════════════════════════════
-- 0100 — EMPLOYEE LABELS  (so "Reports to" is never blank)
-- ═══════════════════════════════════════════════════════════════════════════
-- Someone at a branch whose manager sits at Head Office could not read the
-- manager's employee record (employees_read, 0021, only opens people in your own
-- branch / team), so "Reports to" came back empty even though a manager was set.
--
-- Who your manager is, and their designation and branch, is org-chart
-- information — the same stance as resolve_sales_hierarchy (0073) and
-- team_member_roles (0097). This returns only that label (name, designation,
-- branch) for the employee ids asked about, to any signed-in user.

create or replace function employee_labels(p_ids uuid[])
returns table (employee_id uuid, full_name text, designation_name text, org_unit_name text)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select e.id, u.full_name, dg.name, ou.name
    from employees e
    join users u on u.id = e.user_id
    left join designations dg on dg.id = e.designation_id
    left join org_units ou on ou.id = e.org_unit_id
   where e.id = any (p_ids)
     and cardinality(p_ids) <= 200
     and e.deleted_at is null
     and u.deleted_at is null
     and (select auth_user_id()) is not null;
$$;

comment on function employee_labels is
  'Name, designation and branch of the given employees (max 200 ids), for signed-in users. '
  'SECURITY DEFINER because employees_read hides people outside your own branch/team, '
  'which made "Reports to" blank for anyone whose manager sits at another office.';

grant execute on function employee_labels(uuid[]) to authenticated;
