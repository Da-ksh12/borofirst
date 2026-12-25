-- ═══════════════════════════════════════════════════════════════════════════
-- 0074 — HIERARCHY REVENUE-SHARING ENGINE
-- Ref: "Branch Partnership & Hierarchy Revenue-Sharing Program" (BF-BP-HRSP,
--      v1.1) — a controlled, MD&CEO-approval commercial policy document.
-- ═══════════════════════════════════════════════════════════════════════════
-- This is NOT the commission engine (0043). `commission_rules` decides what
-- Borofirst earns from a lender and pays a partner/employee per disbursement.
-- This migration answers a different question the same document poses: once
-- Borofirst has actually RECEIVED that money, how is it split internally
-- across the sales command chain that sourced it?
--
-- The approved split (BF-BP-HRSP v1.1 §4):
--   MD & CEO   12.5%
--   NSM        12.5%
--   RSM        25%
--   BSM/Branch 50%
--                     ── = 100% ──
--
-- ZSM is explicitly confirmed to hold NO automatic share — it is an
-- organisational designation only (§4.2). That is encoded here by ZSM simply
-- never appearing as a role_code the matrix can carry, not by a zero-percent
-- row — the same "absence means no rule" discipline `commission_rules` uses
-- for undocumented rates.
--
-- "Actually received AND Finance-verified" (§6, Revenue Eligibility) maps
-- onto data that already exists: `commission_earnings.status = 'approved'`
-- IS the Finance-approval gate (`approve_commission()`, 0043) for the
-- `lender_receivable` leg — the leg that represents money Borofirst itself
-- receives. Distribution is keyed off that transition; no new "received"
-- flag is invented.
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══════════════════════════════════════════════════════════════════════════
-- 1. PERMISSIONS
-- ═══════════════════════════════════════════════════════════════════════════

insert into permissions (code, resource, action, module, description)
select 'revenue_shares.' || a, 'revenue_shares', a, 'finance',
       initcap(replace(a, '_', ' ')) || ' revenue shares'
from unnest(array['view','configure','approve']) as a
on conflict (code) do nothing;

-- ═══════════════════════════════════════════════════════════════════════════
-- 2. THE MATRIX  (admin-controlled, versioned, 100%-validated)
-- ═══════════════════════════════════════════════════════════════════════════

create table revenue_share_matrix_versions (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid not null references companies (id) on delete restrict,
  version_no    integer not null,
  status        text not null default 'draft',
  effective_from date not null default current_date,
  notes         text,
  created_by    uuid references users (id) on delete set null,
  created_at    timestamptz not null default now(),
  approved_by   uuid references users (id) on delete set null,
  approved_at   timestamptz,

  constraint revenue_share_matrix_versions_status check (
    status in ('draft','active','superseded')),
  constraint uq_revenue_share_matrix_version unique (company_id, version_no)
);

create table revenue_share_matrix_lines (
  id                  uuid primary key default gen_random_uuid(),
  matrix_version_id   uuid not null references revenue_share_matrix_versions (id) on delete cascade,
  -- ZSM deliberately absent from this list — see header note.
  role_code           text not null,
  share_percent       numeric(5,2) not null check (share_percent > 0 and share_percent <= 100),

  constraint revenue_share_matrix_lines_role check (role_code in ('md_ceo','nsm','rsm','bsm')),
  constraint uq_revenue_share_matrix_line unique (matrix_version_id, role_code)
);

comment on table revenue_share_matrix_versions is
  'Ref: BF-BP-HRSP v1.1 §Sharing Matrix — versioned so a historical '
  'distribution always resolves against the split that was actually in '
  'force, never today''s. Written only via set_revenue_share_matrix().';

-- Only one ACTIVE version at a time, per company.
create unique index uq_revenue_share_matrix_one_active
  on revenue_share_matrix_versions (company_id)
  where status = 'active';

-- ═══════════════════════════════════════════════════════════════════════════
-- 3. DISTRIBUTIONS  (one row per beneficiary leg per distributable earning)
-- ═══════════════════════════════════════════════════════════════════════════

create table revenue_share_distributions (
  id                    uuid primary key default gen_random_uuid(),
  company_id            uuid not null references companies (id) on delete restrict,
  commission_earning_id uuid not null references commission_earnings (id) on delete restrict,
  application_id        uuid not null references applications (id) on delete restrict,
  disbursement_id       uuid references disbursements (id) on delete restrict,
  org_unit_id           uuid references org_units (id) on delete set null,

  role_code             text not null,
  beneficiary_employee_id uuid references employees (id) on delete set null,

  matrix_version_id     uuid not null references revenue_share_matrix_versions (id) on delete restrict,
  share_percent         numeric(5,2) not null,
  base_amount           numeric(18,2) not null check (base_amount >= 0),
  share_amount          numeric(18,2) not null check (share_amount >= 0),

  -- eligible   : computed, beneficiary resolved, awaiting payout
  -- on_hold    : beneficiary could not be resolved, or held manually (§7 Hold Conditions)
  -- paid       : bank transfer confirmed
  -- clawed_back: reversed alongside the originating commission
  status                text not null default 'eligible',
  hold_reason           text,
  notes                 text,

  created_at            timestamptz not null default now(),
  paid_by               uuid references users (id) on delete set null,
  paid_at               timestamptz,

  constraint revenue_share_distributions_role check (role_code in ('md_ceo','nsm','rsm','bsm')),
  constraint revenue_share_distributions_status check (
    status in ('eligible','on_hold','paid','clawed_back')),
  constraint uq_revenue_share_distribution unique (commission_earning_id, role_code)
);

create index idx_revenue_share_distributions_beneficiary
  on revenue_share_distributions (beneficiary_employee_id);
create index idx_revenue_share_distributions_application
  on revenue_share_distributions (application_id);
create index idx_revenue_share_distributions_status
  on revenue_share_distributions (status);

comment on table revenue_share_distributions is
  'Ref: BF-BP-HRSP v1.1 §Revenue Attribution — one row per role per '
  'distributable lender_receivable commission_earning. status=on_hold with '
  'hold_reason=''hierarchy_incomplete'' or ''no_role_holder'' means the '
  'percentage is reserved but nobody could be identified to pay — the row '
  'still records the amount rather than silently dropping it.';

-- ═══════════════════════════════════════════════════════════════════════════
-- 4. MATRIX MANAGEMENT
-- ═══════════════════════════════════════════════════════════════════════════

/**
 * Replace the active revenue-share matrix with a new, fully-specified one.
 *
 * p_lines: jsonb array of {"role_code": "...", "share_percent": ...}.
 * Every one of the four roles must be present and the percentages must sum
 * to exactly 100 — a partial matrix would silently under- or over-pay.
 */
create or replace function set_revenue_share_matrix(
  p_lines          jsonb,
  p_effective_from date default current_date,
  p_notes          text default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_company  uuid;
  v_version  uuid;
  v_version_no integer;
  v_line     jsonb;
  v_sum      numeric(6,2) := 0;
  v_roles    text[] := array[]::text[];
begin
  if not (has_permission('revenue_shares','configure') or is_super_admin()) then
    perform log_authorization_denial('api','missing_permission',null,
      'revenue_shares.configure', null, 'revenue_share_matrix', null);
    perform raise_business_error('PERMISSION_DENIED','revenue_shares.configure is required');
  end if;

  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    perform raise_business_error('VALIDATION','Matrix must be a non-empty array of lines');
  end if;

  for v_line in select * from jsonb_array_elements(p_lines) loop
    if v_line ->> 'role_code' is null or v_line ->> 'share_percent' is null then
      perform raise_business_error('VALIDATION','Each line needs role_code and share_percent');
    end if;
    if (v_line ->> 'role_code') = any (v_roles) then
      perform raise_business_error('VALIDATION',
        format('Duplicate role_code in matrix: %s', v_line ->> 'role_code'));
    end if;
    v_roles := v_roles || (v_line ->> 'role_code');
    v_sum := v_sum + (v_line ->> 'share_percent')::numeric;
  end loop;

  if not (v_roles <@ array['md_ceo','nsm','rsm','bsm'] and array_length(v_roles,1) = 4) then
    perform raise_business_error('VALIDATION',
      'Matrix must specify exactly: md_ceo, nsm, rsm, bsm (ZSM carries no automatic share)');
  end if;

  if round(v_sum, 2) <> 100.00 then
    perform raise_business_error('VALIDATION',
      format('Matrix percentages must total 100, got %s', v_sum));
  end if;

  select id into v_company from companies where deleted_at is null
  order by created_at limit 1;

  select coalesce(max(version_no), 0) + 1 into v_version_no
  from revenue_share_matrix_versions where company_id = v_company;

  update revenue_share_matrix_versions
     set status = 'superseded'
   where company_id = v_company and status = 'active';

  insert into revenue_share_matrix_versions (
    company_id, version_no, status, effective_from, notes, created_by, approved_by, approved_at
  ) values (
    v_company, v_version_no, 'active', p_effective_from, p_notes, auth_user_id(), auth_user_id(), now()
  ) returning id into v_version;

  insert into revenue_share_matrix_lines (matrix_version_id, role_code, share_percent)
  select v_version, v_line ->> 'role_code', (v_line ->> 'share_percent')::numeric
  from jsonb_array_elements(p_lines) as v_line;

  perform emit_event('revenue_share.matrix_updated','performance_target', null,
    jsonb_build_object('matrix_version_id', v_version, 'version_no', v_version_no, 'lines', p_lines));

  return v_version;
end;
$$;

create or replace function get_active_revenue_share_matrix()
returns table (role_code text, share_percent numeric, matrix_version_id uuid, effective_from date)
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
begin
  -- SECURITY DEFINER bypasses revenue_share_matrix_lines_read (§8), so the
  -- same permission is checked by hand rather than every authenticated user
  -- being able to read the split regardless of `revenue_shares.view`.
  --
  -- distribute_hierarchy_revenue() also calls this internally on behalf of
  -- whoever just approved a commission (commissions.approve) — so that path
  -- is admitted too, or the trigger would fail for every finance approver
  -- who lacks the separate revenue_shares.view permission.
  if not (
    has_permission('revenue_shares','view')
    or has_permission('commissions','approve')
    or is_super_admin()
  ) then
    perform log_authorization_denial('api','missing_permission',null,
      'revenue_shares.view', null, 'revenue_share_matrix', null);
    perform raise_business_error('PERMISSION_DENIED','revenue_shares.view is required');
  end if;

  return query
    select l.role_code, l.share_percent, v.id, v.effective_from
    from revenue_share_matrix_versions v
    join revenue_share_matrix_lines l on l.matrix_version_id = v.id
    join companies c on c.id = v.company_id and c.deleted_at is null
    where v.status = 'active'
    order by l.role_code;
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 5. RESOLUTION — who gets paid for a given application's sourcing chain
-- ═══════════════════════════════════════════════════════════════════════════

/**
 * The employee currently holding one of the given company-wide role codes.
 * Used only for MD&CEO, which sits above the branch-rooted sales hierarchy
 * `resolve_sales_hierarchy()` (0073) already resolves — that function stops
 * at NSM by design.
 *
 * Deterministic but not authoritative: if more than one employee holds an
 * eligible role (e.g. both 'md' and 'ceo' are held by different people), the
 * earliest-appointed is picked. There is no "the current MD&CEO" singleton
 * anywhere in the schema to defer to instead.
 */
create or replace function resolve_role_holder_employee(p_role_codes text[])
returns uuid
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select e.id
  from employees e
  join user_roles ur on ur.user_id = e.user_id
  join roles r on r.id = ur.role_id
  where r.code = any (p_role_codes)
    and e.deleted_at is null
    and (ur.valid_until is null or ur.valid_until > now())
  order by e.created_at
  limit 1;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 6. DISTRIBUTION ENGINE
-- ═══════════════════════════════════════════════════════════════════════════

/**
 * Split a Finance-approved lender_receivable earning across the hierarchy
 * matrix. Idempotent via `uq_revenue_share_distribution` — safe to re-run
 * (e.g. as a manual backfill for earnings approved before this feature
 * existed).
 *
 * Gated by the SAME permission that approved the underlying commission
 * (`commissions.approve`) rather than a new one: whoever has authority to
 * finance-approve a commission already has the authority this triggers.
 */
create or replace function distribute_hierarchy_revenue(p_commission_earning_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_earning  commission_earnings%rowtype;
  v_app      applications%rowtype;
  v_matrix   record;
  v_hier     jsonb;
  v_emp      uuid;
  v_status   text;
  v_hold     text;
  v_result   jsonb;
  v_created  jsonb := '[]'::jsonb;
begin
  if not (has_permission('commissions','approve') or is_super_admin()) then
    perform log_authorization_denial('api','missing_permission',null,
      'commissions.approve', null, 'commission_earning', p_commission_earning_id);
    perform raise_business_error('PERMISSION_DENIED','commissions.approve is required');
  end if;

  select * into v_earning from commission_earnings where id = p_commission_earning_id;
  if not found then
    perform raise_business_error('INVALID_ASSIGNMENT','Unknown commission earning');
  end if;
  if v_earning.rule_kind <> 'lender_receivable' then
    perform raise_business_error('VALIDATION',
      'Hierarchy revenue is shared only from the lender_receivable leg');
  end if;
  if v_earning.status <> 'approved' then
    perform raise_business_error('WORKFLOW_BLOCKED',
      'Revenue is distributable only once Finance has approved the earning');
  end if;

  select * into v_app from applications where id = v_earning.application_id;

  v_hier := resolve_sales_hierarchy(v_app.assigned_to_id);

  for v_matrix in select * from get_active_revenue_share_matrix() loop
    v_emp := null; v_status := 'eligible'; v_hold := null;

    if v_matrix.role_code = 'md_ceo' then
      v_emp := resolve_role_holder_employee(array['md','ceo']);
      if v_emp is null then v_status := 'on_hold'; v_hold := 'no_role_holder'; end if;
    else
      v_emp := nullif(v_hier -> v_matrix.role_code ->> 'employee_id', '')::uuid;
      if v_emp is null then v_status := 'on_hold'; v_hold := 'hierarchy_incomplete'; end if;
    end if;

    insert into revenue_share_distributions (
      company_id, commission_earning_id, application_id, disbursement_id, org_unit_id,
      role_code, beneficiary_employee_id, matrix_version_id,
      share_percent, base_amount, share_amount, status, hold_reason
    ) values (
      v_earning.company_id, p_commission_earning_id, v_earning.application_id, v_earning.disbursement_id,
      v_app.org_unit_id, v_matrix.role_code, v_emp, v_matrix.matrix_version_id,
      v_matrix.share_percent, v_earning.net_amount,
      round(v_earning.net_amount * v_matrix.share_percent / 100.0, 2),
      v_status, v_hold
    )
    on conflict (commission_earning_id, role_code) do nothing
    returning jsonb_build_object(
      'role_code', role_code, 'employee_id', beneficiary_employee_id,
      'amount', share_amount, 'status', status) into v_result;

    if v_result is not null then
      v_created := v_created || v_result;
    end if;
  end loop;

  if jsonb_array_length(v_created) > 0 then
    perform emit_event('revenue_share.distributed','application', v_earning.application_id,
      jsonb_build_object('commission_earning_id', p_commission_earning_id, 'legs', v_created));
  end if;

  return jsonb_build_object('commission_earning_id', p_commission_earning_id, 'legs', v_created);
end;
$$;

/** Fires automatically the moment Finance approves a lender_receivable earning. */
create or replace function trg_distribute_hierarchy_revenue()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if new.rule_kind = 'lender_receivable' and new.status = 'approved'
     and (old.status is distinct from 'approved') then
    begin
      perform distribute_hierarchy_revenue(new.id);
    exception when others then
      -- Never let a distribution problem (e.g. no active matrix configured
      -- yet) block the commission approval itself — that is a genuinely
      -- separate authority and a separate failure mode.
      raise warning 'distribute_hierarchy_revenue skipped for earning %: %', new.id, sqlerrm;
    end;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_commission_earnings_hierarchy_share on commission_earnings;
create trigger trg_commission_earnings_hierarchy_share
  after update of status on commission_earnings
  for each row execute function trg_distribute_hierarchy_revenue();

-- ═══════════════════════════════════════════════════════════════════════════
-- 7. PAYOUT DECISIONS  (§7 Payout Status Lifecycle, §7 Hold Conditions)
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function mark_revenue_share_paid(p_distribution_id uuid, p_notes text default null)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_d revenue_share_distributions%rowtype;
begin
  if not (has_permission('revenue_shares','approve') or is_super_admin()) then
    perform log_authorization_denial('api','missing_permission',null,
      'revenue_shares.approve', null, 'revenue_share_distribution', p_distribution_id);
    perform raise_business_error('PERMISSION_DENIED','revenue_shares.approve is required');
  end if;

  select * into v_d from revenue_share_distributions where id = p_distribution_id for update;
  if not found then perform raise_business_error('INVALID_ASSIGNMENT','Unknown distribution'); end if;
  if v_d.status <> 'eligible' then
    perform raise_business_error('WORKFLOW_BLOCKED',
      format('Distribution is %s, not eligible for payout', v_d.status));
  end if;

  update revenue_share_distributions
     set status = 'paid', paid_by = auth_user_id(), paid_at = now(),
         notes = coalesce(p_notes, notes)
   where id = p_distribution_id;

  perform emit_event('revenue_share.paid','application', v_d.application_id,
    jsonb_build_object('distribution_id', p_distribution_id, 'role_code', v_d.role_code,
                       'amount', v_d.share_amount));

  return jsonb_build_object('distribution_id', p_distribution_id, 'status', 'paid');
end;
$$;

create or replace function hold_revenue_share(p_distribution_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_d revenue_share_distributions%rowtype;
begin
  if not (has_permission('revenue_shares','approve') or is_super_admin()) then
    perform raise_business_error('PERMISSION_DENIED','revenue_shares.approve is required');
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    perform raise_business_error('REASON_REQUIRED','A hold requires a reason');
  end if;

  select * into v_d from revenue_share_distributions where id = p_distribution_id for update;
  if not found then perform raise_business_error('INVALID_ASSIGNMENT','Unknown distribution'); end if;
  if v_d.status = 'paid' then
    perform raise_business_error('WORKFLOW_BLOCKED','A paid distribution cannot be held');
  end if;

  update revenue_share_distributions
     set status = 'on_hold', hold_reason = p_reason
   where id = p_distribution_id;

  return jsonb_build_object('distribution_id', p_distribution_id, 'status', 'on_hold');
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 8. RLS
-- ═══════════════════════════════════════════════════════════════════════════

alter table revenue_share_matrix_versions enable row level security;
alter table revenue_share_matrix_lines    enable row level security;
alter table revenue_share_distributions   enable row level security;

-- Reads only via RLS; every write goes through the SECURITY DEFINER
-- functions above, which is where the 100%-sum validation actually lives.
create policy revenue_share_matrix_versions_read on revenue_share_matrix_versions
  for select to authenticated
  using ((select has_permission('revenue_shares','view')) or (select is_super_admin()));

create policy revenue_share_matrix_lines_read on revenue_share_matrix_lines
  for select to authenticated
  using (
    exists (select 1 from revenue_share_matrix_versions v where v.id = matrix_version_id)
    and ((select has_permission('revenue_shares','view')) or (select is_super_admin()))
  );

create policy revenue_share_distributions_read on revenue_share_distributions
  for select to authenticated
  using (
    beneficiary_employee_id = (select auth_employee_id())
    or (org_unit_id is not null and org_unit_id in (select unnest(auth_org_unit_scope())))
    or (select has_permission('revenue_shares','view'))
    or (select has_permission('commissions','view'))
    or (select is_super_admin())
  );

-- ═══════════════════════════════════════════════════════════════════════════
-- 9. EVENT TYPES
-- ═══════════════════════════════════════════════════════════════════════════

insert into event_types (
  code, name, domain, entity_type,
  writes_timeline, timeline_template, timeline_icon, timeline_severity,
  is_broadcast
) values
  ('revenue_share.matrix_updated','Revenue share matrix updated','system','performance_target',
   false, null, null, null, false),
  ('revenue_share.distributed','Revenue share distributed','finance','application',
   true, 'Hierarchy revenue distributed', 'GitBranch', 'info', true),
  ('revenue_share.paid','Revenue share paid','finance','application',
   true, 'Hierarchy revenue share paid', 'BadgeCheck', 'success', true)
on conflict (code) do nothing;

-- ═══════════════════════════════════════════════════════════════════════════
-- 10. GRANTS
-- ═══════════════════════════════════════════════════════════════════════════

grant execute on function set_revenue_share_matrix(jsonb,date,text) to authenticated;
grant execute on function get_active_revenue_share_matrix() to authenticated;
grant execute on function resolve_role_holder_employee(text[]) to authenticated;
grant execute on function distribute_hierarchy_revenue(uuid) to authenticated;
grant execute on function mark_revenue_share_paid(uuid,text) to authenticated;
grant execute on function hold_revenue_share(uuid,text) to authenticated;

do $$
declare
  v_company uuid;
  m record;
begin
  select id into v_company from companies where deleted_at is null order by created_at limit 1;
  if v_company is null then return; end if;

  for m in select * from (values
    ('finance_manager','revenue_shares.*'),
    ('cfo','revenue_shares.*'),
    ('md','revenue_shares.*'),
    ('ceo','revenue_shares.*'),
    ('coo','revenue_shares.view'),
    ('head_sales','revenue_shares.view'),
    ('accounts_manager','revenue_shares.view'),
    ('payout_manager','revenue_shares.view'),
    ('nsm','revenue_shares.view'),
    ('rsm','revenue_shares.view'),
    ('bsm','revenue_shares.view'),
    ('internal_auditor','revenue_shares.view')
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

-- ═══════════════════════════════════════════════════════════════════════════
-- 11. SEED — the MD&CEO-approved matrix (BF-BP-HRSP v1.1 §4)
-- ═══════════════════════════════════════════════════════════════════════════
-- Inserted directly (not via set_revenue_share_matrix, which requires an
-- authenticated session) since this is the one-time bootstrap of the
-- already-approved figure, exactly like commission_earnings' own seed data
-- elsewhere is inserted directly rather than through its RPCs.

do $$
declare
  v_company uuid;
  v_version uuid;
begin
  select id into v_company from companies where deleted_at is null order by created_at limit 1;
  if v_company is null then return; end if;

  if exists (select 1 from revenue_share_matrix_versions where company_id = v_company) then
    return; -- already seeded (or superseded by a real admin edit) — never overwrite
  end if;

  insert into revenue_share_matrix_versions (company_id, version_no, status, effective_from, notes)
  values (v_company, 1, 'active', current_date,
    'Seeded from BF-BP-HRSP v1.1 — Branch Partnership & Hierarchy Revenue-Sharing Program')
  returning id into v_version;

  insert into revenue_share_matrix_lines (matrix_version_id, role_code, share_percent) values
    (v_version, 'md_ceo', 12.5),
    (v_version, 'nsm',    12.5),
    (v_version, 'rsm',    25.0),
    (v_version, 'bsm',    50.0);
end
$$;
