-- ═══════════════════════════════════════════════════════════════════════════
-- 0022 — IAM SEED: PERMISSIONS, ROLES, ROLE→PERMISSION MAPPING, DEPARTMENTS
-- Phase 05 · Steps 2, 3, 4, 5
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Roles and permissions are DATA, never constants in code. The application
-- reads them at login; adding a role or re-mapping a permission is an INSERT,
-- not a release. This file seeds the catalogue the documentation describes.
--
-- Idempotent: safe to re-run. Uses ON CONFLICT throughout.
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══════════════════════════════════════════════════════════════════════════
-- 0. COMPANY BOOTSTRAP
-- ═══════════════════════════════════════════════════════════════════════════
-- Departments, roles and org units all hang off a company row. Creating it
-- here makes the whole migration directory apply correctly in ONE pass.
-- Safe in production: the name can be edited afterwards; only one row is made.

insert into companies (legal_name, trade_name, financial_year_start_month)
select 'Borofirst Services Private Limited', 'Borofirst', 4
where not exists (select 1 from companies where deleted_at is null);

do $$
declare
  v_company uuid;
  v_ho uuid; v_zone uuid; v_region uuid;
begin
  select id into v_company from companies where deleted_at is null order by created_at limit 1;

  insert into org_units (company_id, unit_type, code, name)
  select v_company, 'company', 'HO', 'Head Office'
  where not exists (select 1 from org_units where company_id = v_company and code = 'HO');
  select id into v_ho from org_units where company_id = v_company and code = 'HO';

  insert into org_units (company_id, parent_id, unit_type, code, name)
  select v_company, v_ho, 'zone', 'Z-CENTRAL', 'Central Zone'
  where not exists (select 1 from org_units where company_id = v_company and code = 'Z-CENTRAL');
  select id into v_zone from org_units where company_id = v_company and code = 'Z-CENTRAL';

  insert into org_units (company_id, parent_id, unit_type, code, name)
  select v_company, v_zone, 'region', 'R-MP', 'Madhya Pradesh Region'
  where not exists (select 1 from org_units where company_id = v_company and code = 'R-MP');
  select id into v_region from org_units where company_id = v_company and code = 'R-MP';

  insert into org_units (company_id, parent_id, unit_type, code, name)
  select v_company, v_region, 'branch', 'BR-IND', 'Indore Branch'
  where not exists (select 1 from org_units where company_id = v_company and code = 'BR-IND');

  -- A second branch so branch-scope isolation is actually testable.
  insert into org_units (company_id, parent_id, unit_type, code, name)
  select v_company, v_region, 'branch', 'BR-BPL', 'Bhopal Branch'
  where not exists (select 1 from org_units where company_id = v_company and code = 'BR-BPL');
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 1. PERMISSION CATALOGUE
-- ═══════════════════════════════════════════════════════════════════════════
-- Format: <resource>.<action>. Generated from a (module, resource, actions[])
-- matrix so the catalogue stays consistent and gap-free.

insert into permissions (code, resource, action, module, description)
select
  r.resource || '.' || a                                as code,
  r.resource,
  a                                                     as action,
  r.module,
  initcap(replace(a, '_', ' ')) || ' ' || replace(r.resource, '_', ' ')
from (values
  -- ── Identity & Access ──────────────────────────────────────────────────
  ('iam',        'users',        array['view','create','edit','delete','approve']),
  ('iam',        'roles',        array['view','create','edit','delete','assign']),
  ('iam',        'permissions',  array['view','configure']),
  ('iam',        'departments',  array['view','create','edit','delete']),
  ('iam',        'org_units',    array['view','create','edit','delete']),
  ('iam',        'employees',    array['view','create','edit','delete']),

  -- ── CRM ────────────────────────────────────────────────────────────────
  ('crm',        'leads',        array['view','create','edit','delete','assign','export']),
  ('crm',        'customers',    array['view','create','edit','delete','export']),
  ('crm',        'activities',   array['view','create']),
  ('crm',        'followups',    array['view','create','edit']),

  -- ── Loan Origination ───────────────────────────────────────────────────
  ('los',        'applications', array['view','create','edit','delete','assign','approve','reject','export']),
  ('los',        'queries',      array['view','create','edit','assign']),
  -- 'approve' governs the risk controls on a property — blacklisting it and
  -- clearing that blacklist. Without it the control would be reachable only by
  -- super_admin, which is not a control at all. Added in Phase 09.
  ('los',        'properties',   array['view','create','edit','delete','approve']),

  -- ── Departmental review ────────────────────────────────────────────────
  ('credit',     'credit',       array['view','edit','approve','reject']),
  ('operations', 'operations',   array['view','edit']),
  ('banking',    'banking',      array['view','edit','approve']),
  ('legal',      'legal',        array['view','edit','approve','reject']),
  ('technical',  'technical',    array['view','edit','approve','reject']),

  -- ── Documents & KYC ────────────────────────────────────────────────────
  ('dms',        'documents',    array['view','create','edit','delete','approve','reject','download','print']),
  ('dms',        'kyc',          array['view','edit','approve','reject']),

  -- ── Partner ────────────────────────────────────────────────────────────
  ('partner',    'partners',     array['view','create','edit','delete','approve']),

  -- ── Finance ────────────────────────────────────────────────────────────
  ('finance',    'commissions',  array['view','create','edit','approve','export']),
  ('finance',    'payouts',      array['view','create','edit','approve','export']),
  ('finance',    'invoices',     array['view','create','edit','approve']),
  ('finance',    'financials',   array['view','edit','export']),

  -- ── HR ─────────────────────────────────────────────────────────────────
  ('hr',         'hr',           array['view','create','edit','approve']),
  ('hr',         'payroll',      array['view','edit','approve']),
  ('hr',         'attendance',   array['view','edit']),
  ('hr',         'leave',        array['view','approve']),

  -- ── Reporting ──────────────────────────────────────────────────────────
  ('reports',    'reports',      array['view','export']),
  ('reports',    'dashboard',    array['view']),
  ('reports',    'analytics',    array['view','export']),

  -- ── Support & comms ────────────────────────────────────────────────────
  ('support',    'tickets',      array['view','create','edit','assign']),
  ('support',    'notifications',array['view','create']),

  -- ── System & governance ────────────────────────────────────────────────
  ('system',     'settings',     array['view','configure']),
  ('system',     'integrations', array['view','configure']),
  ('system',     'workflow',     array['view','configure']),
  ('system',     'masters',      array['view','configure']),
  ('compliance', 'compliance',   array['view','edit']),
  ('compliance', 'audit_logs',   array['view','audit_view','export'])
) as r(module, resource, actions)
cross join lateral unnest(r.actions) as a
on conflict (code) do update
  set resource = excluded.resource,
      action   = excluded.action,
      module   = excluded.module;

-- ═══════════════════════════════════════════════════════════════════════════
-- 2. DEPARTMENTS
-- Ref: Department Structure Manual — 12 core departments
-- ═══════════════════════════════════════════════════════════════════════════
-- Note: IT and Compliance are marked "(Recommended Addition)" in the source
-- document, i.e. proposed rather than existing. They are seeded but flagged —
-- see MB-16 in the missing-information register.

do $$
declare
  v_company uuid;
begin
  select id into v_company from companies order by created_at limit 1;
  if v_company is null then
    raise notice 'No company row found — skipping department/role seed. '
                 'Run 0024_seed_test_data.sql first, or create a company.';
    return;
  end if;

  insert into departments (company_id, code, name, description, sort_order)
  values
    (v_company, 'SALES',      'Sales',            'Business development, customer acquisition, channel partnerships', 10),
    (v_company, 'PARTNER',    'Partner',          'DSA, referral and strategic partner network', 20),
    (v_company, 'CREDIT',     'Credit',           'Eligibility assessment, risk evaluation, lender recommendation', 30),
    (v_company, 'OPERATIONS', 'Operations',       'Document verification, file preparation, login readiness', 40),
    (v_company, 'BANKING',    'Banking',          'Lender relationships and application processing', 50),
    (v_company, 'LEGAL',      'Legal',            'Property title verification and legal clearance', 60),
    (v_company, 'TECHNICAL',  'Technical',        'Property inspection and valuation', 70),
    (v_company, 'FINANCE',    'Finance',          'Payouts, commissions, accounting, taxation', 80),
    (v_company, 'HR',         'Human Resources',  'Employee lifecycle management', 90),
    (v_company, 'CS',         'Customer Success', 'Post-sales service, retention, cross-sell', 100),
    (v_company, 'IT',         'Information Technology', 'Platform administration and security (proposed — see MB-16)', 110),
    (v_company, 'COMPLIANCE', 'Compliance & Audit',    'Regulatory compliance and governance (proposed — see MB-16)', 120)
  on conflict do nothing;
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 3. ROLES
-- ═══════════════════════════════════════════════════════════════════════════
-- scope_level is the HORIZONTAL data scope (which rows); permissions are the
-- VERTICAL capability (which actions). Both are required for an access
-- decision — see docs/19-rls-strategy.md §2.

do $$
declare
  v_company uuid;
begin
  select id into v_company from companies order by created_at limit 1;
  if v_company is null then return; end if;

  insert into roles (company_id, code, name, description, principal_type, scope_level, is_system)
  values
    -- ── Platform ───────────────────────────────────────────────────────────
    (v_company, 'super_admin',    'Super Admin',              'Unrestricted platform access',                 'employee', 'company',    true),
    (v_company, 'system_admin',   'System Administrator',     'Configuration and user administration',        'employee', 'company',    true),

    -- ── Executive (Ref: Executive Management Organization Structure) ───────
    (v_company, 'md',             'Managing Director',        'Overall management and profitability',         'employee', 'company',    false),
    (v_company, 'ceo',            'Chief Executive Officer',  'Executes business strategy',                   'employee', 'company',    false),
    (v_company, 'coo',            'Chief Operating Officer',  'Day-to-day operational execution',             'employee', 'company',    false),
    (v_company, 'cfo',            'Chief Financial Officer',  'Finance, accounting, payout authority',        'employee', 'company',    false),
    (v_company, 'cto',            'Chief Technology Officer', 'Platform, integrations, security',             'employee', 'company',    false),

    -- ── Department heads ──────────────────────────────────────────────────
    (v_company, 'head_sales',     'Head — Sales',             'National sales strategy and targets',          'employee', 'company',    false),
    (v_company, 'head_credit',    'Head — Credit & Risk',     'Credit policy and high-value approvals',       'employee', 'company',    false),
    (v_company, 'head_operations','Head — Operations',        'National operations and SLA compliance',       'employee', 'company',    false),
    (v_company, 'head_banking',   'Head — Banking Relations', 'Lender partnerships and escalations',          'employee', 'company',    false),
    (v_company, 'head_legal',     'Head — Legal',             'Legal policy and clearance authority',         'employee', 'company',    false),
    (v_company, 'head_technical', 'Head — Technical',         'Valuation policy and clearance authority',     'employee', 'company',    false),
    (v_company, 'head_hr',        'Head — Human Resources',   'HR strategy and approvals',                    'employee', 'company',    false),
    (v_company, 'head_compliance','Head — Compliance',        'Regulatory compliance and audit',              'employee', 'company',    false),
    (v_company, 'head_cs',        'Head — Customer Success',  'Customer experience and retention',            'employee', 'company',    false),
    (v_company, 'head_partner',   'National Partner Head',    'Partner network strategy',                     'employee', 'company',    false),

    -- ── Sales hierarchy (Ref: National Sales & Partner Org Structure) ─────
    (v_company, 'nsm',            'National Sales Manager',   'National sales execution',                     'employee', 'company',    false),
    (v_company, 'zsm',            'Zonal Sales Manager',      'Zone-level sales management',                  'employee', 'branch',     false),
    (v_company, 'rsm',            'Regional Sales Manager',   'Region-level sales management',                'employee', 'branch',     false),
    (v_company, 'bsm',            'Business Sales Manager',   'Business cluster management',                  'employee', 'branch',     false),
    (v_company, 'asm',            'Area Sales Manager',       'Area-level sales management',                  'employee', 'branch',     false),
    (v_company, 'branch_manager', 'Branch Sales Manager',     'Branch sales and team management',             'employee', 'branch',     false),
    (v_company, 'team_leader',    'Team Leader',              'Leads a team of sales executives',             'employee', 'team',       false),
    (v_company, 'srm',            'Senior Relationship Manager','Premium and corporate accounts',             'employee', 'team',       false),
    (v_company, 'rm',             'Relationship Manager',     'Customer counselling through disbursement',    'employee', 'self',       false),
    (v_company, 'sales_executive','Sales Executive',          'Field sales and lead conversion',              'employee', 'self',       false),
    (v_company, 'telecaller',     'Telecaller',               'Lead qualification and appointment setting',   'employee', 'self',       false),

    -- ── Credit ────────────────────────────────────────────────────────────
    (v_company, 'senior_credit_manager','Senior Credit Manager','Credit approval within delegated authority', 'employee', 'department', false),
    (v_company, 'credit_manager', 'Credit Manager',           'Credit assessment and approval',               'employee', 'department', false),
    (v_company, 'credit_analyst', 'Credit Analyst',           'Income and risk assessment',                   'employee', 'team',       false),
    (v_company, 'credit_executive','Credit Executive',        'Credit file preparation',                      'employee', 'self',       false),

    -- ── Operations ────────────────────────────────────────────────────────
    (v_company, 'operations_manager','Operations Manager',    'File allocation and quality control',          'employee', 'department', false),
    (v_company, 'operations_executive','Operations Executive','Document verification and login prep',         'employee', 'self',       false),
    (v_company, 'login_executive','Login Executive',          'Lender portal submission',                     'employee', 'self',       false),

    -- ── Banking ───────────────────────────────────────────────────────────
    (v_company, 'banking_manager','Banking Manager',          'Lender coordination and sanction follow-up',   'employee', 'department', false),
    (v_company, 'banking_executive','Banking Executive',      'Login, query resolution, status tracking',     'employee', 'self',       false),

    -- ── Legal & Technical ─────────────────────────────────────────────────
    (v_company, 'legal_manager',  'Legal Manager',            'Legal review and routine clearance',           'employee', 'department', false),
    (v_company, 'legal_officer',  'Legal Officer',            'Property document scrutiny',                   'employee', 'self',       false),
    (v_company, 'technical_manager','Technical Manager',      'Valuation review and technical clearance',     'employee', 'department', false),
    (v_company, 'technical_officer','Technical Officer',      'Inspection coordination and verification',     'employee', 'self',       false),

    -- ── Finance ───────────────────────────────────────────────────────────
    (v_company, 'finance_manager','Finance Manager',          'Daily finance, reconciliation, payout prep',   'employee', 'company',    false),
    (v_company, 'accounts_manager','Accounts Manager',        'Ledger, GST, vendor accounting',               'employee', 'company',    false),
    (v_company, 'payout_manager', 'Payout Manager',           'Partner commission calculation and payment',   'employee', 'company',    false),
    (v_company, 'accounts_executive','Accounts Executive',    'Accounting entries and receipts',              'employee', 'department', false),

    -- ── HR ────────────────────────────────────────────────────────────────
    (v_company, 'hr_manager',     'HR Manager',               'Recruitment, payroll, performance',            'employee', 'company',    false),
    (v_company, 'hr_executive',   'HR Executive',             'HR operations',                                'employee', 'department', false),

    -- ── Customer Success & Support ────────────────────────────────────────
    (v_company, 'cs_manager',     'Customer Success Manager', 'Service quality and escalations',              'employee', 'department', false),
    (v_company, 'support_executive','Support Executive',      'Ticket handling and customer queries',         'employee', 'self',       false),

    -- ── Compliance ────────────────────────────────────────────────────────
    (v_company, 'compliance_officer','Compliance Officer',    'KYC/AML monitoring and policy adherence',      'employee', 'company',    false),
    (v_company, 'internal_auditor','Internal Auditor',        'Read-only audit access across the platform',   'employee', 'company',    false),

    -- ── External principals ───────────────────────────────────────────────
    (v_company, 'partner',        'Partner',                  'DSA/channel partner portal access',            'partner',  'self',       false),
    (v_company, 'customer',       'Customer',                 'Customer portal access',                       'customer', 'self',       false)
  on conflict (company_id, code) where deleted_at is null do nothing;

  -- ── Roles requested in the Phase 05 brief but NOT present in the business
  -- documentation. Seeded INACTIVE so they exist without implying Borofirst
  -- performs the function. See PHASE_05_COMPLETION_REPORT.md §Deviations.
  insert into roles (company_id, code, name, description, principal_type, scope_level, is_active)
  values
    (v_company, 'collections', 'Collections',
     'INACTIVE — Borofirst is a Corporate DSA and does not service or collect on loans; '
     'the lender does. Seeded for completeness only.',
     'employee', 'department', false)
  on conflict (company_id, code) where deleted_at is null do nothing;
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 4. ROLE → PERMISSION MAPPING
-- ═══════════════════════════════════════════════════════════════════════════
-- Declared as (role_code, permission_pattern) pairs. A pattern may be:
--   'resource.action'  exact
--   'resource.*'       all actions on a resource
--   '*'                everything (super_admin only)

do $$
declare
  v_company uuid;
  m         record;
  n_mapped  integer := 0;
begin
  select id into v_company from companies order by created_at limit 1;
  if v_company is null then return; end if;

  for m in
    select role_code, pattern from (values
      -- ── Platform ─────────────────────────────────────────────────────────
      ('super_admin',  '*'),

      ('system_admin', 'users.*'), ('system_admin','roles.*'), ('system_admin','permissions.*'),
      ('system_admin', 'departments.*'), ('system_admin','org_units.*'), ('system_admin','employees.*'),
      ('system_admin', 'settings.*'), ('system_admin','integrations.*'), ('system_admin','workflow.*'),
      ('system_admin', 'masters.*'), ('system_admin','audit_logs.*'), ('system_admin','dashboard.view'),

      -- ── Executive ────────────────────────────────────────────────────────
      ('md',  'dashboard.view'), ('md','analytics.*'), ('md','reports.*'),
      ('md',  'applications.view'), ('md','leads.view'), ('md','customers.view'),
      ('md',  'partners.view'), ('md','financials.*'), ('md','commissions.view'),
      ('md',  'payouts.view'), ('md','payouts.approve'), ('md','employees.view'),
      ('md',  'audit_logs.view'), ('md','compliance.view'),

      ('ceo', 'dashboard.view'), ('ceo','analytics.*'), ('ceo','reports.*'),
      ('ceo', 'applications.view'), ('ceo','leads.view'), ('ceo','customers.view'),
      ('ceo', 'partners.view'), ('ceo','financials.view'), ('ceo','employees.view'),

      ('coo', 'dashboard.view'), ('coo','analytics.view'), ('coo','reports.*'),
      ('coo', 'applications.view'), ('coo','applications.assign'), ('coo','leads.*'),
      ('coo', 'customers.view'), ('coo','operations.*'), ('coo','credit.view'),
      ('coo', 'banking.view'), ('coo','legal.view'), ('coo','technical.view'),
      ('coo', 'documents.view'), ('coo','employees.view'), ('coo','workflow.*'),

      ('cfo', 'dashboard.view'), ('cfo','analytics.view'), ('cfo','reports.*'),
      ('cfo', 'financials.*'), ('cfo','commissions.*'), ('cfo','payouts.*'),
      ('cfo', 'invoices.*'), ('cfo','audit_logs.view'),

      ('cto', 'dashboard.view'), ('cto','settings.*'), ('cto','integrations.*'),
      ('cto', 'users.view'), ('cto','audit_logs.*'), ('cto','workflow.*'),

      -- ── Department heads ─────────────────────────────────────────────────
      ('head_sales', 'dashboard.view'), ('head_sales','analytics.view'), ('head_sales','reports.*'),
      ('head_sales', 'leads.*'), ('head_sales','customers.*'), ('head_sales','applications.view'),
      ('head_sales', 'applications.assign'), ('head_sales','employees.view'), ('head_sales','partners.view'),

      ('head_credit', 'dashboard.view'), ('head_credit','reports.*'), ('head_credit','analytics.view'),
      ('head_credit', 'credit.*'), ('head_credit','applications.view'), ('head_credit','applications.approve'),
      ('head_credit', 'applications.reject'), ('head_credit','customers.view'), ('head_credit','documents.view'),
      ('head_credit', 'kyc.view'), ('head_credit','properties.view'),

      ('head_operations','dashboard.view'), ('head_operations','reports.*'),
      ('head_operations','operations.*'), ('head_operations','applications.view'),
      ('head_operations','applications.edit'), ('head_operations','applications.assign'),
      ('head_operations','documents.*'), ('head_operations','queries.*'), ('head_operations','kyc.view'),

      ('head_banking','dashboard.view'), ('head_banking','reports.*'),
      ('head_banking','banking.*'), ('head_banking','applications.view'), ('head_banking','applications.edit'),
      ('head_banking','documents.view'), ('head_banking','queries.*'),

      ('head_legal','dashboard.view'), ('head_legal','reports.view'),
      ('head_legal','legal.*'), ('head_legal','properties.*'), ('head_legal','applications.view'),
      ('head_legal','documents.view'), ('head_legal','documents.create'),

      ('head_technical','dashboard.view'), ('head_technical','reports.view'),
      ('head_technical','technical.*'), ('head_technical','properties.*'), ('head_technical','applications.view'),
      ('head_technical','documents.view'), ('head_technical','documents.create'),

      ('head_hr','dashboard.view'), ('head_hr','reports.view'), ('head_hr','hr.*'),
      ('head_hr','payroll.*'), ('head_hr','attendance.*'), ('head_hr','leave.*'),
      ('head_hr','employees.*'), ('head_hr','users.view'), ('head_hr','users.create'),

      ('head_compliance','dashboard.view'), ('head_compliance','compliance.*'),
      ('head_compliance','audit_logs.*'), ('head_compliance','reports.*'),
      ('head_compliance','kyc.view'), ('head_compliance','documents.view'), ('head_compliance','applications.view'),

      ('head_cs','dashboard.view'), ('head_cs','reports.view'), ('head_cs','tickets.*'),
      ('head_cs','customers.view'), ('head_cs','customers.edit'), ('head_cs','applications.view'),
      ('head_cs','notifications.*'),

      ('head_partner','dashboard.view'), ('head_partner','reports.*'), ('head_partner','analytics.view'),
      ('head_partner','partners.*'), ('head_partner','leads.view'), ('head_partner','commissions.view'),

      -- ── Sales hierarchy ──────────────────────────────────────────────────
      ('nsm','dashboard.view'), ('nsm','analytics.view'), ('nsm','reports.*'),
      ('nsm','leads.*'), ('nsm','customers.view'), ('nsm','customers.create'),
      ('nsm','applications.view'), ('nsm','applications.assign'), ('nsm','employees.view'),

      ('zsm','dashboard.view'), ('zsm','reports.view'), ('zsm','reports.export'),
      ('zsm','leads.view'), ('zsm','leads.create'), ('zsm','leads.edit'), ('zsm','leads.assign'),
      ('zsm','customers.view'), ('zsm','customers.create'), ('zsm','applications.view'),
      ('zsm','applications.assign'), ('zsm','employees.view'),

      ('rsm','dashboard.view'), ('rsm','reports.view'),
      ('rsm','leads.view'), ('rsm','leads.create'), ('rsm','leads.edit'), ('rsm','leads.assign'),
      ('rsm','customers.view'), ('rsm','customers.create'), ('rsm','applications.view'),
      ('rsm','applications.assign'), ('rsm','employees.view'),

      ('bsm','dashboard.view'), ('bsm','reports.view'),
      ('bsm','leads.view'), ('bsm','leads.create'), ('bsm','leads.edit'), ('bsm','leads.assign'),
      ('bsm','customers.view'), ('bsm','customers.create'), ('bsm','applications.view'),

      ('asm','dashboard.view'), ('asm','reports.view'),
      ('asm','leads.view'), ('asm','leads.create'), ('asm','leads.edit'), ('asm','leads.assign'),
      ('asm','customers.view'), ('asm','customers.create'), ('asm','applications.view'),

      ('branch_manager','dashboard.view'), ('branch_manager','reports.view'),
      ('branch_manager','leads.view'), ('branch_manager','leads.create'), ('branch_manager','leads.edit'),
      ('branch_manager','leads.assign'), ('branch_manager','customers.view'), ('branch_manager','customers.create'),
      ('branch_manager','customers.edit'), ('branch_manager','applications.view'), ('branch_manager','applications.assign'),
      ('branch_manager','documents.view'), ('branch_manager','employees.view'), ('branch_manager','leave.approve'),

      ('team_leader','dashboard.view'), ('team_leader','leads.view'), ('team_leader','leads.create'),
      ('team_leader','leads.edit'), ('team_leader','leads.assign'), ('team_leader','customers.view'),
      ('team_leader','customers.create'), ('team_leader','applications.view'), ('team_leader','documents.view'),

      ('srm','dashboard.view'), ('srm','leads.view'), ('srm','leads.create'), ('srm','leads.edit'),
      ('srm','customers.view'), ('srm','customers.create'), ('srm','customers.edit'),
      ('srm','applications.view'), ('srm','applications.create'), ('srm','documents.view'),
      ('srm','documents.create'), ('srm','activities.*'), ('srm','followups.*'),

      ('rm','dashboard.view'), ('rm','leads.view'), ('rm','leads.create'), ('rm','leads.edit'),
      ('rm','customers.view'), ('rm','customers.create'), ('rm','customers.edit'),
      ('rm','applications.view'), ('rm','applications.create'), ('rm','documents.view'),
      ('rm','documents.create'), ('rm','activities.*'), ('rm','followups.*'),

      ('sales_executive','dashboard.view'), ('sales_executive','leads.view'), ('sales_executive','leads.create'),
      ('sales_executive','leads.edit'), ('sales_executive','customers.view'), ('sales_executive','customers.create'),
      ('sales_executive','applications.view'), ('sales_executive','documents.view'),
      ('sales_executive','documents.create'), ('sales_executive','activities.*'), ('sales_executive','followups.*'),

      ('telecaller','dashboard.view'), ('telecaller','leads.view'), ('telecaller','leads.edit'),
      ('telecaller','activities.*'), ('telecaller','followups.*'),

      -- ── Credit ───────────────────────────────────────────────────────────
      ('senior_credit_manager','dashboard.view'), ('senior_credit_manager','reports.view'),
      ('senior_credit_manager','credit.*'), ('senior_credit_manager','applications.view'),
      ('senior_credit_manager','applications.edit'), ('senior_credit_manager','applications.approve'),
      ('senior_credit_manager','applications.reject'), ('senior_credit_manager','customers.view'),
      ('senior_credit_manager','documents.view'), ('senior_credit_manager','kyc.view'),
      ('senior_credit_manager','properties.view'),

      ('credit_manager','dashboard.view'), ('credit_manager','reports.view'),
      -- credit.reject belongs with credit.approve: a manager trusted to
      -- sanction a file must also be able to decline one. Granting approve
      -- without reject forces every decline up to the Head of Credit.
      ('credit_manager','credit.view'), ('credit_manager','credit.edit'),
      ('credit_manager','credit.approve'), ('credit_manager','credit.reject'),
      ('credit_manager','applications.view'), ('credit_manager','applications.edit'),
      ('credit_manager','customers.view'), ('credit_manager','documents.view'),
      ('credit_manager','kyc.view'), ('credit_manager','properties.view'),

      ('credit_analyst','dashboard.view'), ('credit_analyst','credit.view'), ('credit_analyst','credit.edit'),
      ('credit_analyst','applications.view'), ('credit_analyst','customers.view'),
      ('credit_analyst','documents.view'), ('credit_analyst','kyc.view'),

      ('credit_executive','dashboard.view'), ('credit_executive','credit.view'), ('credit_executive','credit.edit'),
      ('credit_executive','applications.view'), ('credit_executive','documents.view'),

      -- ── Operations ───────────────────────────────────────────────────────
      ('operations_manager','dashboard.view'), ('operations_manager','reports.view'),
      ('operations_manager','operations.*'), ('operations_manager','applications.view'),
      ('operations_manager','applications.edit'), ('operations_manager','applications.assign'),
      ('operations_manager','documents.*'), ('operations_manager','kyc.*'), ('operations_manager','queries.*'),

      ('operations_executive','dashboard.view'), ('operations_executive','operations.view'),
      ('operations_executive','operations.edit'), ('operations_executive','applications.view'),
      ('operations_executive','applications.edit'), ('operations_executive','documents.view'),
      ('operations_executive','documents.create'), ('operations_executive','documents.edit'),
      ('operations_executive','documents.approve'), ('operations_executive','kyc.view'),
      ('operations_executive','kyc.edit'), ('operations_executive','queries.*'),

      ('login_executive','dashboard.view'), ('login_executive','applications.view'),
      ('login_executive','applications.edit'), ('login_executive','banking.view'),
      ('login_executive','banking.edit'), ('login_executive','documents.view'),

      -- ── Banking ──────────────────────────────────────────────────────────
      ('banking_manager','dashboard.view'), ('banking_manager','reports.view'),
      ('banking_manager','banking.*'), ('banking_manager','applications.view'),
      ('banking_manager','applications.edit'), ('banking_manager','documents.view'), ('banking_manager','queries.*'),

      ('banking_executive','dashboard.view'), ('banking_executive','banking.view'),
      ('banking_executive','banking.edit'), ('banking_executive','applications.view'),
      ('banking_executive','applications.edit'), ('banking_executive','documents.view'), ('banking_executive','queries.*'),

      -- ── Legal & Technical ────────────────────────────────────────────────
      ('legal_manager','dashboard.view'), ('legal_manager','legal.*'), ('legal_manager','properties.view'),
      ('legal_manager','properties.edit'), ('legal_manager','applications.view'),
      ('legal_manager','documents.view'), ('legal_manager','documents.create'), ('legal_manager','reports.view'),

      ('legal_officer','dashboard.view'), ('legal_officer','legal.view'), ('legal_officer','legal.edit'),
      ('legal_officer','properties.view'), ('legal_officer','applications.view'),
      ('legal_officer','documents.view'), ('legal_officer','documents.create'),

      ('technical_manager','dashboard.view'), ('technical_manager','technical.*'),
      ('technical_manager','properties.view'), ('technical_manager','properties.edit'),
      ('technical_manager','applications.view'), ('technical_manager','documents.view'),
      ('technical_manager','documents.create'), ('technical_manager','reports.view'),

      ('technical_officer','dashboard.view'), ('technical_officer','technical.view'),
      ('technical_officer','technical.edit'), ('technical_officer','properties.view'),
      ('technical_officer','applications.view'), ('technical_officer','documents.view'),
      ('technical_officer','documents.create'),

      -- ── Finance ──────────────────────────────────────────────────────────
      ('finance_manager','dashboard.view'), ('finance_manager','reports.*'), ('finance_manager','analytics.view'),
      ('finance_manager','financials.*'), ('finance_manager','commissions.*'),
      ('finance_manager','payouts.view'), ('finance_manager','payouts.create'), ('finance_manager','payouts.edit'),
      ('finance_manager','payouts.approve'), ('finance_manager','invoices.*'), ('finance_manager','applications.view'),

      ('accounts_manager','dashboard.view'), ('accounts_manager','reports.*'),
      ('accounts_manager','financials.*'), ('accounts_manager','invoices.*'),
      ('accounts_manager','commissions.view'), ('accounts_manager','payouts.view'),

      ('payout_manager','dashboard.view'), ('payout_manager','reports.view'),
      ('payout_manager','commissions.view'), ('payout_manager','commissions.create'),
      ('payout_manager','commissions.edit'), ('payout_manager','payouts.view'),
      ('payout_manager','payouts.create'), ('payout_manager','payouts.edit'),
      ('payout_manager','partners.view'), ('payout_manager','financials.view'),

      ('accounts_executive','dashboard.view'), ('accounts_executive','financials.view'),
      ('accounts_executive','invoices.view'), ('accounts_executive','invoices.create'),
      ('accounts_executive','commissions.view'), ('accounts_executive','reports.view'),

      -- ── HR ───────────────────────────────────────────────────────────────
      ('hr_manager','dashboard.view'), ('hr_manager','hr.*'), ('hr_manager','payroll.*'),
      ('hr_manager','attendance.*'), ('hr_manager','leave.*'), ('hr_manager','employees.*'),
      ('hr_manager','users.view'), ('hr_manager','users.create'), ('hr_manager','users.edit'),
      ('hr_manager','reports.view'),

      ('hr_executive','dashboard.view'), ('hr_executive','hr.view'), ('hr_executive','hr.edit'),
      ('hr_executive','attendance.*'), ('hr_executive','leave.view'), ('hr_executive','employees.view'),

      -- ── Customer Success ─────────────────────────────────────────────────
      ('cs_manager','dashboard.view'), ('cs_manager','tickets.*'), ('cs_manager','customers.view'),
      ('cs_manager','customers.edit'), ('cs_manager','applications.view'),
      ('cs_manager','notifications.*'), ('cs_manager','reports.view'),

      ('support_executive','dashboard.view'), ('support_executive','tickets.view'),
      ('support_executive','tickets.create'), ('support_executive','tickets.edit'),
      ('support_executive','customers.view'), ('support_executive','applications.view'),

      -- ── Compliance ───────────────────────────────────────────────────────
      ('compliance_officer','dashboard.view'), ('compliance_officer','compliance.*'),
      ('compliance_officer','audit_logs.view'), ('compliance_officer','audit_logs.audit_view'),
      ('compliance_officer','kyc.view'), ('compliance_officer','documents.view'),
      ('compliance_officer','applications.view'), ('compliance_officer','reports.*'),

      -- Read-only by design: the auditor may see everything and change nothing.
      ('internal_auditor','dashboard.view'), ('internal_auditor','audit_logs.view'),
      ('internal_auditor','audit_logs.audit_view'), ('internal_auditor','audit_logs.export'),
      ('internal_auditor','compliance.view'), ('internal_auditor','applications.view'),
      ('internal_auditor','customers.view'), ('internal_auditor','partners.view'),
      ('internal_auditor','financials.view'), ('internal_auditor','commissions.view'),
      ('internal_auditor','payouts.view'), ('internal_auditor','documents.view'),
      ('internal_auditor','reports.*'),

      -- ── External principals ──────────────────────────────────────────────
      -- Scope (`self`) restricts these to their own rows via RLS; the
      -- permissions merely enable the actions within that scope.
      ('partner','dashboard.view'), ('partner','leads.view'), ('partner','leads.create'),
      ('partner','customers.view'), ('partner','customers.create'),
      ('partner','applications.view'), ('partner','documents.view'), ('partner','documents.create'),
      ('partner','commissions.view'), ('partner','payouts.view'),
      ('partner','tickets.view'), ('partner','tickets.create'), ('partner','reports.view'),

      ('customer','dashboard.view'), ('customer','applications.view'),
      ('customer','documents.view'), ('customer','documents.create'),
      ('customer','kyc.view'), ('customer','tickets.view'), ('customer','tickets.create')
    ) as x(role_code, pattern)
  loop
    insert into role_permissions (role_id, permission_id)
    select r.id, p.id
    from roles r
    join permissions p on (
      m.pattern = '*'
      or (m.pattern like '%.*' and p.resource = split_part(m.pattern, '.', 1))
      or p.code = m.pattern
    )
    where r.company_id = v_company
      and r.code = m.role_code
      and r.deleted_at is null
    on conflict (role_id, permission_id) do nothing;

    get diagnostics n_mapped = row_count;
  end loop;

  raise notice 'Role-permission mapping complete.';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 5. INTEGRITY CHECK
-- ═══════════════════════════════════════════════════════════════════════════
-- Every permission code referenced by an RLS policy MUST exist, or the policy
-- silently denies access forever. This asserts the contract at migration time.

do $$
declare
  v_missing text[];
  v_required text[] := array[
    'settings.configure','settings.view','users.view','users.edit',
    'roles.view','roles.edit','customers.view','customers.create','customers.edit',
    'kyc.view','kyc.edit','partners.view','partners.edit',
    'leads.view','leads.create','leads.edit','leads.delete','leads.assign',
    'applications.create','applications.edit',
    'credit.view','credit.approve','legal.approve','technical.approve','technical.edit',
    'properties.view','properties.edit',
    'documents.view','documents.create','documents.edit',
    'hr.view','hr.edit','compliance.view','compliance.edit',
    'commissions.view','commissions.edit','commissions.approve',
    'payouts.view','payouts.edit','payouts.approve',
    'financials.view','financials.edit',
    'tickets.view','tickets.edit','audit_logs.audit_view','reports.view'
  ];
begin
  select array_agg(c) into v_missing
  from unnest(v_required) as c
  where not exists (select 1 from permissions p where p.code = c);

  if v_missing is not null then
    raise exception
      'RLS policies reference permission codes that do not exist: %', v_missing
      using errcode = 'P0001';
  end if;

  raise notice 'Integrity check passed: all % RLS-referenced permissions exist.',
    array_length(v_required, 1);
end
$$;
