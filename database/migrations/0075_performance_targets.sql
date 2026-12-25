-- ═══════════════════════════════════════════════════════════════════════════
-- 0075 — TARGET MANAGEMENT & BRANCH PERFORMANCE TARGETS
-- Ref: "Branch Partnership & Hierarchy Revenue-Sharing Program" (BF-BP-HRSP
--      v1.1) §23 — a wholly new module; nothing in the schema modelled this
--      before this migration.
-- ═══════════════════════════════════════════════════════════════════════════
-- §23 specifies target CATEGORIES (Lead, Login, Sanction, Disbursement,
-- Revenue, Active Partner, Product-wise, Quality, TAT), a LEVEL hierarchy
-- (Corporate → NSM → RSM → BSM/Branch), and roll-up from branch actuals up
-- through the chain. It does not specify exact formulas for Quality or TAT —
-- those are implemented here with an explicit, commented interpretation
-- (same discipline as `apply_commission_rule`'s cliff/marginal slab choice
-- in 0043) rather than left unbuilt or hardcoded to an invented number.
--
-- Roll-up is not a separate mechanism or table: a target's org_unit_id or
-- assigned_employee_id defines a SUBTREE via the existing `org_unit_closure`
-- / `employee_hierarchy_closure` tables, and `compute_target_achievement()`
-- aggregates actuals across that whole subtree. A region's target therefore
-- automatically reflects every branch beneath it — there is nothing to
-- separately "roll up".
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══════════════════════════════════════════════════════════════════════════
-- 1. PERMISSIONS
-- ═══════════════════════════════════════════════════════════════════════════

insert into permissions (code, resource, action, module, description)
select 'targets.' || a, 'targets', a, 'performance',
       initcap(replace(a, '_', ' ')) || ' targets'
from unnest(array['view','create','edit','approve','delete']) as a
on conflict (code) do nothing;

-- ═══════════════════════════════════════════════════════════════════════════
-- 2. TABLE
-- ═══════════════════════════════════════════════════════════════════════════

create table performance_targets (
  id                   uuid primary key default gen_random_uuid(),
  company_id           uuid not null references companies (id) on delete restrict,

  category             text not null,
  level                text not null,
  org_unit_id          uuid references org_units (id) on delete cascade,
  assigned_employee_id uuid references employees (id) on delete cascade,
  product_id           uuid references products (id) on delete cascade,

  period_type          text not null,
  period_start         date not null,
  period_end           date not null,

  target_value         numeric(18,2) not null check (target_value > 0),
  unit                 text not null,

  status               text not null default 'draft',
  parent_target_id     uuid references performance_targets (id) on delete set null,
  notes                text,

  created_by           uuid references users (id) on delete set null,
  approved_by          uuid references users (id) on delete set null,
  approved_at          timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  deleted_at           timestamptz,

  constraint performance_targets_category check (category in (
    'leads','logins','sanctions','disbursements','revenue',
    'active_partners','products','quality','tat')),
  constraint performance_targets_level check (level in (
    'corporate','nsm','rsm','bsm','branch')),
  constraint performance_targets_period_type check (period_type in (
    'monthly','quarterly','half_yearly','annual')),
  constraint performance_targets_unit check (unit in ('count','currency','percent','days')),
  constraint performance_targets_status check (status in (
    'draft','active','achieved','missed','cancelled')),
  constraint performance_targets_period_order check (period_end >= period_start),
  -- A target needs SOME way to bound its scope, unless it is genuinely
  -- corporate (company-wide, no subtree at all).
  constraint performance_targets_scope check (
    level = 'corporate' or org_unit_id is not null or assigned_employee_id is not null),
  constraint performance_targets_product_scope check (
    category = 'products' or product_id is null)
);

create index idx_performance_targets_org_unit on performance_targets (org_unit_id) where deleted_at is null;
create index idx_performance_targets_employee on performance_targets (assigned_employee_id) where deleted_at is null;
create index idx_performance_targets_period on performance_targets (period_start, period_end) where deleted_at is null;
create index idx_performance_targets_status on performance_targets (status) where deleted_at is null;

comment on table performance_targets is
  'Ref: BF-BP-HRSP v1.1 §23 Target Management. One row per (category, level, '
  'scope, period). Actuals are never stored here — compute_target_achievement() '
  'derives them live from applications/sanctions/disbursements/commission_earnings '
  'so a target never drifts out of sync with the operational data it measures.';

create trigger trg_performance_targets_updated_at
  before update on performance_targets
  for each row execute function app_set_updated_at();

-- ═══════════════════════════════════════════════════════════════════════════
-- 3. CREATE / UPDATE / LIFECYCLE
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function create_target(
  p_category      text,
  p_level         text,
  p_period_type   text,
  p_period_start  date,
  p_period_end    date,
  p_target_value  numeric,
  p_unit          text,
  p_org_unit_id   uuid default null,
  p_assigned_employee_id uuid default null,
  p_product_id    uuid default null,
  p_parent_target_id uuid default null,
  p_notes         text default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_company uuid; v_id uuid;
begin
  if not (has_permission('targets','create') or is_super_admin()) then
    perform log_authorization_denial('api','missing_permission',null,
      'targets.create', null, 'performance_target', null);
    perform raise_business_error('PERMISSION_DENIED','targets.create is required');
  end if;

  if exists (
    select 1 from performance_targets
    where category = p_category and level = p_level
      and org_unit_id is not distinct from p_org_unit_id
      and assigned_employee_id is not distinct from p_assigned_employee_id
      and product_id is not distinct from p_product_id
      and period_start = p_period_start and period_end = p_period_end
      and status not in ('cancelled')
      and deleted_at is null
  ) then
    perform raise_business_error('DUPLICATE_ACTION',
      'A target already exists for this exact category, scope and period');
  end if;

  select id into v_company from companies where deleted_at is null order by created_at limit 1;

  insert into performance_targets (
    company_id, category, level, org_unit_id, assigned_employee_id, product_id,
    period_type, period_start, period_end, target_value, unit,
    parent_target_id, notes, created_by
  ) values (
    v_company, p_category, p_level, p_org_unit_id, p_assigned_employee_id, p_product_id,
    p_period_type, p_period_start, p_period_end, p_target_value, p_unit,
    p_parent_target_id, p_notes, auth_user_id()
  ) returning id into v_id;

  perform emit_event('target.created','performance_target', v_id,
    jsonb_build_object('category', p_category, 'level', p_level, 'target_value', p_target_value));

  return v_id;
end;
$$;

create or replace function update_target(
  p_target_id     uuid,
  p_target_value  numeric default null,
  p_period_start  date default null,
  p_period_end    date default null,
  p_notes         text default null
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_t performance_targets%rowtype;
begin
  if not (has_permission('targets','edit') or is_super_admin()) then
    perform raise_business_error('PERMISSION_DENIED','targets.edit is required');
  end if;

  select * into v_t from performance_targets where id = p_target_id and deleted_at is null;
  if not found then perform raise_business_error('INVALID_ASSIGNMENT','Unknown target'); end if;
  if v_t.status in ('achieved','missed','cancelled') then
    perform raise_business_error('WORKFLOW_BLOCKED',
      format('A %s target can no longer be edited', v_t.status));
  end if;

  update performance_targets set
    target_value = coalesce(p_target_value, target_value),
    period_start = coalesce(p_period_start, period_start),
    period_end   = coalesce(p_period_end, period_end),
    notes        = coalesce(p_notes, notes)
  where id = p_target_id;
end;
$$;

create or replace function activate_target(p_target_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_t performance_targets%rowtype;
begin
  if not (has_permission('targets','approve') or is_super_admin()) then
    perform log_authorization_denial('api','missing_permission',null,
      'targets.approve', null, 'performance_target', p_target_id);
    perform raise_business_error('PERMISSION_DENIED','targets.approve is required');
  end if;

  select * into v_t from performance_targets where id = p_target_id and deleted_at is null;
  if not found then perform raise_business_error('INVALID_ASSIGNMENT','Unknown target'); end if;
  if v_t.status <> 'draft' then
    perform raise_business_error('WORKFLOW_BLOCKED',
      format('Only a draft target can be activated (this one is %s)', v_t.status));
  end if;

  update performance_targets
     set status = 'active', approved_by = auth_user_id(), approved_at = now()
   where id = p_target_id;

  perform emit_event('target.activated','performance_target', p_target_id, '{}'::jsonb);
end;
$$;

create or replace function cancel_target(p_target_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_t performance_targets%rowtype;
begin
  if not (has_permission('targets','edit') or is_super_admin()) then
    perform raise_business_error('PERMISSION_DENIED','targets.edit is required');
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    perform raise_business_error('REASON_REQUIRED','A reason is required to cancel a target');
  end if;

  select * into v_t from performance_targets where id = p_target_id and deleted_at is null;
  if not found then perform raise_business_error('INVALID_ASSIGNMENT','Unknown target'); end if;
  if v_t.status in ('achieved','missed','cancelled') then
    perform raise_business_error('WORKFLOW_BLOCKED',
      format('A %s target cannot be cancelled', v_t.status));
  end if;

  update performance_targets
     set status = 'cancelled', notes = coalesce(notes || E'\n', '') || 'Cancelled: ' || p_reason
   where id = p_target_id;
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 4. ACHIEVEMENT  (computed live, never stored)
-- ═══════════════════════════════════════════════════════════════════════════

/**
 * Normalise raw achievement into a status band. Percent is ALWAYS oriented
 * so that >=100 means "met or beat the target" — for 'tat' (lower is
 * better), compute_target_achievement() inverts the ratio before calling
 * this, so the same bands apply everywhere.
 */
create or replace function target_status_band(p_achieved_percent numeric)
returns text
language sql
immutable
as $$
  select case
    when p_achieved_percent is null then 'no_data'
    when p_achieved_percent < 50   then 'critical'
    when p_achieved_percent < 75   then 'at_risk'
    when p_achieved_percent < 100  then 'on_track'
    when p_achieved_percent < 120  then 'achieved'
    else 'exceeded'
  end;
$$;

create or replace function compute_target_achievement(p_target_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_t          performance_targets%rowtype;
  v_org_scope  uuid[];
  v_emp_scope  uuid[];
  v_actual     numeric := 0;
  v_percent    numeric;
  v_sanctioned integer;
  v_rejected   integer;
begin
  select * into v_t from performance_targets where id = p_target_id and deleted_at is null;
  if not found then
    perform raise_business_error('INVALID_ASSIGNMENT','Unknown target');
  end if;

  -- SECURITY DEFINER bypasses performance_targets_read (0075 §5) entirely,
  -- so that same predicate is replicated here by hand — otherwise any
  -- authenticated user could compute achievement for a target outside
  -- their scope just by knowing its id.
  if not (
    v_t.assigned_employee_id = auth_employee_id()
    or (v_t.org_unit_id is not null and v_t.org_unit_id in (select unnest(auth_org_unit_scope())))
    or has_permission('targets','view')
    or is_super_admin()
  ) then
    perform log_authorization_denial('api','missing_permission',null,
      'targets.view', null, 'performance_target', p_target_id);
    perform raise_business_error('PERMISSION_DENIED','You cannot view this target');
  end if;

  if v_t.org_unit_id is not null then
    select array_agg(descendant_id) into v_org_scope
    from org_unit_closure where ancestor_id = v_t.org_unit_id;
  end if;
  if v_t.assigned_employee_id is not null then
    select array_agg(subordinate_id) into v_emp_scope
    from employee_hierarchy_closure where manager_id = v_t.assigned_employee_id;
  end if;

  case v_t.category
    when 'leads' then
      select count(*) into v_actual
      from leads l
      where l.deleted_at is null
        and l.created_at::date between v_t.period_start and v_t.period_end
        and (v_org_scope is null or l.org_unit_id = any (v_org_scope))
        and (v_emp_scope is null or l.assigned_to_id = any (v_emp_scope));

    when 'logins' then
      select count(*) into v_actual
      from bank_logins bl
      join applications a on a.id = bl.application_id
      where bl.logged_in_at is not null
        and bl.logged_in_at::date between v_t.period_start and v_t.period_end
        and (v_org_scope is null or a.org_unit_id = any (v_org_scope))
        and (v_emp_scope is null or a.assigned_to_id = any (v_emp_scope));

    when 'sanctions' then
      select case when v_t.unit = 'currency' then coalesce(sum(s.sanctioned_amount),0)
                  else count(*) end
        into v_actual
      from sanctions s
      join applications a on a.id = s.application_id
      where s.sanctioned_on between v_t.period_start and v_t.period_end
        and (v_org_scope is null or a.org_unit_id = any (v_org_scope))
        and (v_emp_scope is null or a.assigned_to_id = any (v_emp_scope));

    when 'disbursements' then
      select case when v_t.unit = 'currency' then coalesce(sum(d.amount),0)
                  else count(*) end
        into v_actual
      from disbursements d
      join applications a on a.id = d.application_id
      where d.deleted_at is null
        and d.disbursed_on between v_t.period_start and v_t.period_end
        and (v_org_scope is null or a.org_unit_id = any (v_org_scope))
        and (v_emp_scope is null or a.assigned_to_id = any (v_emp_scope))
        and (v_t.product_id is null or a.product_id = v_t.product_id);

    when 'revenue' then
      select coalesce(sum(ce.net_amount), 0) into v_actual
      from commission_earnings ce
      join disbursements d on d.id = ce.disbursement_id
      join applications a on a.id = ce.application_id
      where ce.rule_kind = 'lender_receivable'
        and ce.status not in ('clawed_back')
        and d.disbursed_on between v_t.period_start and v_t.period_end
        and (v_org_scope is null or a.org_unit_id = any (v_org_scope))
        and (v_emp_scope is null or a.assigned_to_id = any (v_emp_scope));

    when 'active_partners' then
      select count(distinct a.partner_id) into v_actual
      from applications a
      where a.partner_id is not null
        and a.created_at::date between v_t.period_start and v_t.period_end
        and (v_org_scope is null or a.org_unit_id = any (v_org_scope))
        and (v_emp_scope is null or a.assigned_to_id = any (v_emp_scope));

    when 'products' then
      select case when v_t.unit = 'currency' then coalesce(sum(d.amount),0)
                  else count(*) end
        into v_actual
      from disbursements d
      join applications a on a.id = d.application_id
      where d.deleted_at is null
        and d.disbursed_on between v_t.period_start and v_t.period_end
        and a.product_id = v_t.product_id
        and (v_org_scope is null or a.org_unit_id = any (v_org_scope))
        and (v_emp_scope is null or a.assigned_to_id = any (v_emp_scope));

    -- Interpretation (not formula-specified in §23): approval quality as
    -- sanctioned share of all sanction-or-reject decisions reached in the
    -- period. A file still pending is neither a pass nor a fail and is
    -- excluded rather than counted against the branch.
    when 'quality' then
      select
        count(*) filter (where h.to_stage = 'sanctioned'),
        count(*) filter (where h.to_stage = 'rejected')
      into v_sanctioned, v_rejected
      from application_stage_history h
      join applications a on a.id = h.application_id
      where h.to_stage in ('sanctioned','rejected')
        and h.entered_at::date between v_t.period_start and v_t.period_end
        and (v_org_scope is null or a.org_unit_id = any (v_org_scope))
        and (v_emp_scope is null or a.assigned_to_id = any (v_emp_scope));
      v_actual := case when coalesce(v_sanctioned,0) + coalesce(v_rejected,0) = 0 then null
                       else round(100.0 * v_sanctioned / (v_sanctioned + v_rejected), 2) end;

    -- Interpretation: average calendar days from application creation to
    -- disbursement, for disbursements landing inside the period.
    when 'tat' then
      select round(avg(d.disbursed_on - a.created_at::date), 1)
        into v_actual
      from disbursements d
      join applications a on a.id = d.application_id
      where d.deleted_at is null
        and d.disbursed_on between v_t.period_start and v_t.period_end
        and (v_org_scope is null or a.org_unit_id = any (v_org_scope))
        and (v_emp_scope is null or a.assigned_to_id = any (v_emp_scope));
  end case;

  v_percent := case
    when v_actual is null then null
    when v_t.category = 'tat' then
      -- Lower actual than target is GOOD for TAT — invert so the shared
      -- banding function still reads ">=100 = met or beat the target".
      case when v_actual = 0 then 100 else round(100.0 * v_t.target_value / v_actual, 1) end
    else round(100.0 * v_actual / v_t.target_value, 1)
  end;

  return jsonb_build_object(
    'target_id', p_target_id,
    'category', v_t.category,
    'target_value', v_t.target_value,
    'unit', v_t.unit,
    'actual_value', v_actual,
    'achieved_percent', v_percent,
    'status_band', target_status_band(v_percent),
    'period_start', v_t.period_start,
    'period_end', v_t.period_end
  );
end;
$$;

/** List targets in scope with achievement pre-computed — the drawer/list view's one call. */
create or replace function list_targets_with_achievement(
  p_level        text default null,
  p_org_unit_id  uuid default null,
  p_category     text default null,
  p_status       text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_out jsonb := '[]'::jsonb; v_t record;
  v_view_all boolean := has_permission('targets','view') or is_super_admin();
begin
  -- Same reasoning as compute_target_achievement(): SECURITY DEFINER
  -- bypasses performance_targets_read, so its predicate is replicated here
  -- rather than every caller seeing every branch's targets.
  for v_t in
    select t.* from performance_targets t
    where t.deleted_at is null
      and (p_level is null or t.level = p_level)
      and (p_org_unit_id is null or t.org_unit_id = p_org_unit_id)
      and (p_category is null or t.category = p_category)
      and (p_status is null or t.status = p_status)
      and (
        v_view_all
        or t.assigned_employee_id = auth_employee_id()
        or (t.org_unit_id is not null and t.org_unit_id in (select unnest(auth_org_unit_scope())))
      )
    order by t.period_start desc, t.category
    limit 300
  loop
    v_out := v_out || jsonb_build_object(
      'target', to_jsonb(v_t) - 'company_id',
      'achievement', compute_target_achievement(v_t.id));
  end loop;
  return v_out;
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 5. RLS
-- ═══════════════════════════════════════════════════════════════════════════

alter table performance_targets enable row level security;

create policy performance_targets_read on performance_targets
  for select to authenticated
  using (
    deleted_at is null and (
      assigned_employee_id = (select auth_employee_id())
      or (org_unit_id is not null and org_unit_id in (select unnest(auth_org_unit_scope())))
      or (select has_permission('targets','view'))
      or (select is_super_admin())
    )
  );

-- Writes go through the SECURITY DEFINER functions above only.

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public'
        and tablename = 'performance_targets'
    ) then
      execute 'alter publication supabase_realtime add table public.performance_targets';
    end if;
  end if;
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 6. EVENT TYPES
-- ═══════════════════════════════════════════════════════════════════════════

insert into event_types (
  code, name, domain, entity_type,
  writes_timeline, timeline_template, timeline_icon, timeline_severity,
  is_broadcast
) values
  ('target.created','Target created','system','performance_target',
   true, 'Target set: {category}', 'Target', 'info', true),
  ('target.activated','Target activated','system','performance_target',
   true, 'Target activated', 'CheckCircle', 'success', true)
on conflict (code) do nothing;

-- ═══════════════════════════════════════════════════════════════════════════
-- 7. GRANTS
-- ═══════════════════════════════════════════════════════════════════════════

grant execute on function create_target(text,text,text,date,date,numeric,text,uuid,uuid,uuid,uuid,text) to authenticated;
grant execute on function update_target(uuid,numeric,date,date,text) to authenticated;
grant execute on function activate_target(uuid) to authenticated;
grant execute on function cancel_target(uuid,text) to authenticated;
grant execute on function target_status_band(numeric) to authenticated;
grant execute on function compute_target_achievement(uuid) to authenticated;
grant execute on function list_targets_with_achievement(text,uuid,text,text) to authenticated;

do $$
declare v_company uuid; m record;
begin
  select id into v_company from companies where deleted_at is null order by created_at limit 1;
  if v_company is null then return; end if;

  for m in select * from (values
    ('md','targets.*'), ('ceo','targets.*'), ('coo','targets.*'),
    ('head_sales','targets.*'),
    ('nsm','targets.view'), ('nsm','targets.create'),
    ('rsm','targets.view'), ('rsm','targets.create'),
    ('bsm','targets.view'),
    ('branch_manager','targets.view'),
    ('finance_manager','targets.view'),
    ('internal_auditor','targets.view')
  ) as x(role_code, pattern)
  loop
    insert into role_permissions (role_id, permission_id)
    select r.id, p.id
    from roles r
    join permissions p on (
      (m.pattern like '%.*' and p.resource = split_part(m.pattern, '.', 1))
      or p.code = m.pattern
    )
    where r.company_id = v_company and r.code = m.role_code and r.deleted_at is null
    on conflict do nothing;
  end loop;
end
$$;
