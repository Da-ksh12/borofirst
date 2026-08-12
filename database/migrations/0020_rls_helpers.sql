-- ═══════════════════════════════════════════════════════════════════════════
-- 0020 — ROW LEVEL SECURITY: HELPER FUNCTIONS
-- Ref: Phase 19 §2 RBAC — access by Department, Designation, Branch, Region,
--      Product, Function, Approval Authority
-- ═══════════════════════════════════════════════════════════════════════════
--
-- PERFORMANCE CONTRACT
-- Every helper is STABLE and SECURITY DEFINER. In a policy they MUST be called
-- as a scalar subquery — `(select auth_employee_id())` — not bare. PostgreSQL
-- then evaluates them ONCE per statement (initPlan) instead of once per row.
-- Calling them bare turns a 10 ms query into a 10 s query on a large table.
--
-- SECURITY DEFINER is required because these functions read users/roles, which
-- are themselves RLS-protected; without it the helpers would recurse into the
-- policies that call them.
--
-- Every function pins search_path — an unpinned SECURITY DEFINER function is a
-- privilege-escalation vector.
-- ═══════════════════════════════════════════════════════════════════════════

create schema if not exists rls;
comment on schema rls is 'RLS helper functions. Not directly callable by clients.';

-- ═══════════════════════════════════════════════════════════════════════════
-- IDENTITY RESOLUTION
-- ═══════════════════════════════════════════════════════════════════════════

-- Maps the Supabase auth identity onto the application users row.
create or replace function auth_user_id()
returns uuid
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select u.id
  from users u
  where u.auth_user_id = auth.uid()
    and u.deleted_at is null
    and u.status = 'active'
  limit 1;
$$;

create or replace function auth_employee_id()
returns uuid
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select e.id
  from employees e
  join users u on u.id = e.user_id
  where u.auth_user_id = auth.uid()
    and e.deleted_at is null
    and u.deleted_at is null
    and e.status not in ('exited','terminated','absconded')
  limit 1;
$$;

create or replace function auth_partner_id()
returns uuid
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select p.id
  from partners p
  join users u on u.id = p.user_id
  where u.auth_user_id = auth.uid()
    and p.deleted_at is null
    and p.status = 'active'
  limit 1;
$$;

create or replace function auth_customer_id()
returns uuid
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select c.id
  from customers c
  join users u on u.id = c.user_id
  where u.auth_user_id = auth.uid()
    and c.deleted_at is null
  limit 1;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- PERMISSION & SCOPE
-- ═══════════════════════════════════════════════════════════════════════════

-- Does the caller hold `resource.action` through any currently-valid role?
create or replace function has_permission(p_resource text, p_action text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
    from users u
    join user_roles ur on ur.user_id = u.id
    join roles r on r.id = ur.role_id
    join role_permissions rp on rp.role_id = r.id
    join permissions perm on perm.id = rp.permission_id
    where u.auth_user_id = auth.uid()
      and u.deleted_at is null
      and u.status = 'active'
      and r.is_active and r.deleted_at is null
      and perm.is_active
      and perm.resource = p_resource
      and perm.action = p_action
      and ur.valid_from <= now()
      and (ur.valid_until is null or ur.valid_until > now())
  );
$$;

-- The WIDEST data scope any of the caller's active roles grants.
-- Ordering: company > department > branch > team > self.
create or replace function auth_scope_level()
returns text
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce(
    (select case
       when bool_or(r.scope_level = 'company')    then 'company'
       when bool_or(r.scope_level = 'department') then 'department'
       when bool_or(r.scope_level = 'branch')     then 'branch'
       when bool_or(r.scope_level = 'team')       then 'team'
       else 'self'
     end
     from users u
     join user_roles ur on ur.user_id = u.id
     join roles r on r.id = ur.role_id
     where u.auth_user_id = auth.uid()
       and u.deleted_at is null
       and u.status = 'active'
       and r.is_active and r.deleted_at is null
       and ur.valid_from <= now()
       and (ur.valid_until is null or ur.valid_until > now())),
    'self');
$$;

create or replace function is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
    from users u
    join user_roles ur on ur.user_id = u.id
    join roles r on r.id = ur.role_id
    where u.auth_user_id = auth.uid()
      and u.deleted_at is null
      and u.status = 'active'
      and r.code = 'super_admin'
      and r.is_active and r.deleted_at is null
      and ur.valid_from <= now()
      and (ur.valid_until is null or ur.valid_until > now())
  );
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- SCOPE SETS  (returned as arrays so policies can use `= any(...)`)
-- ═══════════════════════════════════════════════════════════════════════════

-- Org units at or below the caller's own unit.
create or replace function auth_org_unit_scope()
returns uuid[]
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce(array_agg(distinct c.descendant_id), '{}'::uuid[])
  from employees e
  join users u on u.id = e.user_id
  join org_unit_closure c on c.ancestor_id = e.org_unit_id
  where u.auth_user_id = auth.uid()
    and e.deleted_at is null;
$$;

-- The caller plus every employee below them in the reporting tree.
create or replace function auth_team_scope()
returns uuid[]
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce(array_agg(distinct h.subordinate_id), '{}'::uuid[])
  from employees e
  join users u on u.id = e.user_id
  join employee_hierarchy_closure h on h.manager_id = e.id
  where u.auth_user_id = auth.uid()
    and e.deleted_at is null;
$$;

create or replace function auth_department_id()
returns uuid
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select e.department_id
  from employees e
  join users u on u.id = e.user_id
  where u.auth_user_id = auth.uid()
    and e.deleted_at is null
  limit 1;
$$;

-- The caller's partner plus every sub-partner beneath it (Master DSA view).
create or replace function auth_partner_scope()
returns uuid[]
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce(array_agg(distinct c.descendant_id), '{}'::uuid[])
  from partners p
  join users u on u.id = p.user_id
  join partner_hierarchy_closure c on c.ancestor_id = p.id
  where u.auth_user_id = auth.uid()
    and p.deleted_at is null;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- COMPOSITE PREDICATE
-- ═══════════════════════════════════════════════════════════════════════════
-- The single decision used by most operational tables. Encapsulating it here
-- means a change to the scope model is one edit, not 160.

create or replace function can_access_case(
  p_assigned_employee_id uuid,
  p_org_unit_id          uuid,
  p_partner_id           uuid,
  p_customer_id          uuid
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select
    -- Super admin sees everything.
    is_super_admin()
    -- Company-wide roles (MD, CEO, COO, department heads with company scope).
    or auth_scope_level() = 'company'
    -- Branch/region scope: the case sits in the caller's org subtree.
    or (auth_scope_level() in ('branch','department')
        and p_org_unit_id = any (auth_org_unit_scope()))
    -- Team scope: the case is assigned to the caller or one of their reports.
    or (auth_scope_level() in ('team','branch','department')
        and p_assigned_employee_id = any (auth_team_scope()))
    -- Self scope: directly assigned.
    or (p_assigned_employee_id is not null
        and p_assigned_employee_id = auth_employee_id())
    -- The sourcing partner, or a Master DSA above it.
    or (p_partner_id is not null
        and p_partner_id = any (auth_partner_scope()))
    -- The customer themselves.
    or (p_customer_id is not null
        and p_customer_id = auth_customer_id());
$$;

comment on function can_access_case is
  'Central read predicate for operational tables. MUST be invoked as a scalar '
  'subquery in policies — (select can_access_case(...)) — so PostgreSQL '
  'evaluates the constituent helpers once per statement rather than per row.';

-- ═══════════════════════════════════════════════════════════════════════════
-- PRIVILEGES
-- ═══════════════════════════════════════════════════════════════════════════
-- Clients may execute the helpers (policies run as the caller) but must not
-- read the underlying tables directly except through RLS.

grant usage on schema rls to authenticated, anon;
grant execute on function
  auth_user_id(), auth_employee_id(), auth_partner_id(), auth_customer_id(),
  has_permission(text, text), auth_scope_level(), is_super_admin(),
  auth_org_unit_scope(), auth_team_scope(), auth_department_id(),
  auth_partner_scope(),
  can_access_case(uuid, uuid, uuid, uuid)
to authenticated;
