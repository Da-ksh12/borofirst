-- The employee_hierarchy_closure / org_unit_closure RLS policies (0021)
-- correctly grant only SELECT to authenticated users — these are
-- system-maintained bookkeeping tables, not something a client should ever
-- write directly. But the triggers that DO maintain them
-- (employee_closure_rebuild, org_unit_closure_rebuild — 0019) were plain
-- SECURITY INVOKER functions, so their own INSERT/DELETE ran as the calling
-- (authenticated) role and hit that same RLS wall.
--
-- Confirmed live: the first real UI write to employees.reporting_manager_id
-- (User Management → Reporting Manager, added in the Stabilization Sprint)
-- failed with "new row violates row-level security policy for table
-- employee_hierarchy_closure" — nothing had ever exercised this column from
-- the client before, so the gap was latent. org_unit_closure_rebuild has the
-- identical shape and would fail the same way the moment anything writes
-- org_units.parent_id from the client.
--
-- Fix: SECURITY DEFINER on both, matching the existing pattern
-- (audit_record_change, 0019). This lets the system-maintained bookkeeping
-- bypass RLS while the actual employees/org_units UPDATE that fires the
-- trigger is still fully gated by its own RLS policy
-- (employees_admin_write requires users.edit or super_admin) — this migration
-- does not change what a caller is allowed to write, only lets the trigger's
-- own derived writes succeed once that check has already passed.

create or replace function org_unit_closure_rebuild()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if tg_op = 'INSERT' or new.parent_id is distinct from old.parent_id then
    -- Remove existing ancestor links for this node and everything below it.
    delete from org_unit_closure
    where descendant_id in (
      select descendant_id from org_unit_closure where ancestor_id = new.id
    )
    and ancestor_id not in (
      select descendant_id from org_unit_closure where ancestor_id = new.id
    );

    -- Self-reference.
    insert into org_unit_closure (ancestor_id, descendant_id, depth)
    values (new.id, new.id, 0)
    on conflict do nothing;

    -- Link every ancestor of the new parent to this node and its descendants.
    if new.parent_id is not null then
      insert into org_unit_closure (ancestor_id, descendant_id, depth)
      select p.ancestor_id, c.descendant_id, p.depth + c.depth + 1
      from org_unit_closure p
      cross join org_unit_closure c
      where p.descendant_id = new.parent_id
        and c.ancestor_id = new.id
      on conflict (ancestor_id, descendant_id) do update
        set depth = excluded.depth;
    end if;
  end if;
  return new;
end;
$$;

create or replace function employee_closure_rebuild()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if tg_op = 'INSERT' or new.reporting_manager_id is distinct from old.reporting_manager_id then
    delete from employee_hierarchy_closure
    where subordinate_id in (
      select subordinate_id from employee_hierarchy_closure where manager_id = new.id
    )
    and manager_id not in (
      select subordinate_id from employee_hierarchy_closure where manager_id = new.id
    );

    insert into employee_hierarchy_closure (manager_id, subordinate_id, depth)
    values (new.id, new.id, 0)
    on conflict do nothing;

    if new.reporting_manager_id is not null then
      insert into employee_hierarchy_closure (manager_id, subordinate_id, depth)
      select m.manager_id, s.subordinate_id, m.depth + s.depth + 1
      from employee_hierarchy_closure m
      cross join employee_hierarchy_closure s
      where m.subordinate_id = new.reporting_manager_id
        and s.manager_id = new.id
      on conflict (manager_id, subordinate_id) do update
        set depth = excluded.depth;
    end if;
  end if;
  return new;
end;
$$;
