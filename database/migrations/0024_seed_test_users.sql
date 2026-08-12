-- ═══════════════════════════════════════════════════════════════════════════
-- 0024 — TEST USERS & ORGANISATION FIXTURE
-- Phase 05 · Step 14
-- ═══════════════════════════════════════════════════════════════════════════
--
-- ███ NON-PRODUCTION ███
--
-- This file creates sample users for every major role so RBAC can be exercised
-- end to end. It is guarded: it refuses to run when app.environment is set to
-- 'production'.
--
--   Local / staging:  psql -f 0024_seed_test_users.sql
--   Production:       set app.environment = 'production' first, and this file
--                     becomes a no-op.
--
-- IMPORTANT — credentials
-- This migration creates rows in `public.users` and links them to `auth.users`.
-- It does NOT set passwords: on Supabase, passwords are managed by GoTrue and
-- must be created through the Auth Admin API, not by INSERT. The companion
-- script `database/seed/create_test_auth_users.ts` does that half.
--
-- Where a test user has no matching auth identity yet, `auth_user_id` is left
-- NULL — which is exactly the pre-provisioning path the schema is designed for
-- (see 0002, users.auth_user_id).
-- ═══════════════════════════════════════════════════════════════════════════

do $$
declare
  v_env text := coalesce(current_setting('app.environment', true), 'development');
begin
  if v_env = 'production' then
    raise notice '0024_seed_test_users: SKIPPED (app.environment = production)';
    return;
  end if;
  raise notice '0024_seed_test_users: running in "%" environment', v_env;
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 1. COMPANY & ORGANISATION FIXTURE
-- ═══════════════════════════════════════════════════════════════════════════

do $$
declare
  v_company uuid;
  v_ho      uuid;
  v_zone    uuid;
  v_region  uuid;
  v_branch  uuid;
begin
  if coalesce(current_setting('app.environment', true), 'development') = 'production' then
    return;
  end if;

  insert into companies (legal_name, trade_name, financial_year_start_month)
  values ('Borofirst Services Private Limited', 'Borofirst', 4)
  on conflict do nothing;

  select id into v_company from companies order by created_at limit 1;

  insert into org_units (company_id, unit_type, code, name)
  values (v_company, 'company', 'HO', 'Head Office')
  on conflict do nothing;
  select id into v_ho from org_units where company_id = v_company and code = 'HO';

  insert into org_units (company_id, parent_id, unit_type, code, name)
  values (v_company, v_ho, 'zone', 'Z-CENTRAL', 'Central Zone')
  on conflict do nothing;
  select id into v_zone from org_units where company_id = v_company and code = 'Z-CENTRAL';

  insert into org_units (company_id, parent_id, unit_type, code, name)
  values (v_company, v_zone, 'region', 'R-MP', 'Madhya Pradesh Region')
  on conflict do nothing;
  select id into v_region from org_units where company_id = v_company and code = 'R-MP';

  insert into org_units (company_id, parent_id, unit_type, code, name)
  values (v_company, v_region, 'branch', 'BR-IND', 'Indore Branch')
  on conflict do nothing;

  -- A second branch, so branch-scope isolation can actually be tested.
  insert into org_units (company_id, parent_id, unit_type, code, name)
  values (v_company, v_region, 'branch', 'BR-BPL', 'Bhopal Branch')
  on conflict do nothing;
end
$$;

-- NOTE ON ORDERING
-- 0022 seeds departments, roles and role→permission mappings, but it needs a
-- `companies` row to exist first — which this file creates above. Both files
-- are idempotent, so the correct sequence is:
--     0022  (no-ops: no company yet)
--     0024  (creates company + org units)
--     0022  (re-run: now seeds departments, roles, mappings)
--     0024  (re-run: now seeds employees and role grants)
-- The runner in `database/apply.ps1` does exactly this. Running the migration
-- directory twice end-to-end achieves the same result.

-- ═══════════════════════════════════════════════════════════════════════════
-- 2. DESIGNATIONS
-- ═══════════════════════════════════════════════════════════════════════════

do $$
declare
  v_company uuid;
begin
  if coalesce(current_setting('app.environment', true), 'development') = 'production' then
    return;
  end if;
  select id into v_company from companies order by created_at limit 1;
  if v_company is null then return; end if;

  insert into designations (company_id, department_id, code, name, grade_level)
  select v_company, d.id, x.code, x.name, x.grade
  from (values
    ('MD',      'Managing Director',          1,  'SALES'),
    ('CEO',     'Chief Executive Officer',    2,  'SALES'),
    ('COO',     'Chief Operating Officer',    3,  'OPERATIONS'),
    ('CFO',     'Chief Financial Officer',    3,  'FINANCE'),
    ('CTO',     'Chief Technology Officer',   3,  'IT'),
    ('HD-SALES','Head — Sales',               4,  'SALES'),
    ('HD-CRED', 'Head — Credit & Risk',       4,  'CREDIT'),
    ('HD-OPS',  'Head — Operations',          4,  'OPERATIONS'),
    ('HD-BANK', 'Head — Banking Relations',   4,  'BANKING'),
    ('HD-LEGAL','Head — Legal',               4,  'LEGAL'),
    ('HD-TECH', 'Head — Technical',           4,  'TECHNICAL'),
    ('HD-HR',   'Head — Human Resources',     4,  'HR'),
    ('NSM',     'National Sales Manager',     5,  'SALES'),
    ('ZSM',     'Zonal Sales Manager',        6,  'SALES'),
    ('RSM',     'Regional Sales Manager',     7,  'SALES'),
    ('BRM',     'Branch Sales Manager',       9,  'SALES'),
    ('TL',      'Team Leader',                10, 'SALES'),
    ('RM',      'Relationship Manager',       12, 'SALES'),
    ('TC',      'Telecaller',                 14, 'SALES'),
    ('CM',      'Credit Manager',             8,  'CREDIT'),
    ('CA',      'Credit Analyst',             11, 'CREDIT'),
    ('OPS-EXEC','Operations Executive',       12, 'OPERATIONS'),
    ('BNK-EXEC','Banking Executive',          12, 'BANKING'),
    ('LGL-OFF', 'Legal Officer',              11, 'LEGAL'),
    ('TCH-OFF', 'Technical Officer',          11, 'TECHNICAL'),
    ('FIN-MGR', 'Finance Manager',            6,  'FINANCE'),
    ('ACC-EXEC','Accounts Executive',         12, 'FINANCE'),
    ('HR-MGR',  'HR Manager',                 6,  'HR'),
    ('CS-EXEC', 'Support Executive',          12, 'CS'),
    ('AUD',     'Internal Auditor',           7,  'COMPLIANCE')
  ) as x(code, name, grade, dept_code)
  join departments d on d.company_id = v_company and d.code = x.dept_code
  on conflict do nothing;
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 3. TEST USERS
-- ═══════════════════════════════════════════════════════════════════════════
-- Reporting chain is deliberately real so hierarchy scope can be tested:
--
--   MD ─ Head Sales ─ NSM ─ ZSM ─ RSM ─ Branch Manager ─ Team Leader ─ RM
--
-- Domain: @borofirst.test  (RFC 2606 reserved TLD — cannot receive mail)

do $$
declare
  v_company uuid;
  v_branch_ind uuid;
  v_branch_bpl uuid;
  v_region uuid;
  v_zone   uuid;
  v_ho     uuid;
  r        record;
  v_user   uuid;
  v_emp    uuid;
  v_mgr    uuid;
  v_count  integer := 0;
begin
  if coalesce(current_setting('app.environment', true), 'development') = 'production' then
    return;
  end if;

  select id into v_company from companies order by created_at limit 1;
  if v_company is null then
    raise notice 'No company — skipping test users.';
    return;
  end if;

  select id into v_ho         from org_units where company_id = v_company and code = 'HO';
  select id into v_zone       from org_units where company_id = v_company and code = 'Z-CENTRAL';
  select id into v_region     from org_units where company_id = v_company and code = 'R-MP';
  select id into v_branch_ind from org_units where company_id = v_company and code = 'BR-IND';
  select id into v_branch_bpl from org_units where company_id = v_company and code = 'BR-BPL';

  for r in
    select * from (values
      -- email_local,   full_name,            role_code,        dept,        desig,      org, manager_email
      ('superadmin',    'Platform Super Admin','super_admin',   'IT',        'CTO',      'HO',     null),
      ('md',            'Atul Rathor',         'md',            'SALES',     'MD',       'HO',     null),
      ('ceo',           'Test CEO',            'ceo',           'SALES',     'CEO',      'HO',     'md'),
      ('coo',           'Test COO',            'coo',           'OPERATIONS','COO',      'HO',     'ceo'),
      ('cfo',           'Test CFO',            'cfo',           'FINANCE',   'CFO',      'HO',     'ceo'),
      ('head.sales',    'Head of Sales',       'head_sales',    'SALES',     'HD-SALES', 'HO',     'coo'),
      ('head.credit',   'Head of Credit',      'head_credit',   'CREDIT',    'HD-CRED',  'HO',     'coo'),
      ('head.ops',      'Head of Operations',  'head_operations','OPERATIONS','HD-OPS',  'HO',     'coo'),
      ('head.banking',  'Head of Banking',     'head_banking',  'BANKING',   'HD-BANK',  'HO',     'coo'),
      ('head.legal',    'Head of Legal',       'head_legal',    'LEGAL',     'HD-LEGAL', 'HO',     'coo'),
      ('head.technical','Head of Technical',   'head_technical','TECHNICAL', 'HD-TECH',  'HO',     'coo'),
      ('head.hr',       'Head of HR',          'head_hr',       'HR',        'HD-HR',    'HO',     'ceo'),
      ('nsm',           'National Sales Mgr',  'nsm',           'SALES',     'NSM',      'HO',     'head.sales'),
      ('zsm',           'Central Zone Mgr',    'zsm',           'SALES',     'ZSM',      'Z-CENTRAL','nsm'),
      ('rsm',           'MP Regional Mgr',     'rsm',           'SALES',     'RSM',      'R-MP',   'zsm'),
      ('branch.indore', 'Indore Branch Mgr',   'branch_manager','SALES',     'BRM',      'BR-IND', 'rsm'),
      ('branch.bhopal', 'Bhopal Branch Mgr',   'branch_manager','SALES',     'BRM',      'BR-BPL', 'rsm'),
      ('teamlead',      'Indore Team Leader',  'team_leader',   'SALES',     'TL',       'BR-IND', 'branch.indore'),
      ('rm1',           'Relationship Mgr 1',  'rm',            'SALES',     'RM',       'BR-IND', 'teamlead'),
      ('rm2',           'Relationship Mgr 2',  'rm',            'SALES',     'RM',       'BR-BPL', 'branch.bhopal'),
      ('telecaller',    'Test Telecaller',     'telecaller',    'SALES',     'TC',       'BR-IND', 'teamlead'),
      ('credit.mgr',    'Credit Manager',      'credit_manager','CREDIT',    'CM',       'HO',     'head.credit'),
      ('credit.analyst','Credit Analyst',      'credit_analyst','CREDIT',    'CA',       'HO',     'credit.mgr'),
      ('ops.exec',      'Operations Exec',     'operations_executive','OPERATIONS','OPS-EXEC','HO','head.ops'),
      ('banking.exec',  'Banking Executive',   'banking_executive','BANKING','BNK-EXEC', 'HO',     'head.banking'),
      ('legal.officer', 'Legal Officer',       'legal_officer', 'LEGAL',     'LGL-OFF',  'HO',     'head.legal'),
      ('tech.officer',  'Technical Officer',   'technical_officer','TECHNICAL','TCH-OFF','HO',     'head.technical'),
      ('finance.mgr',   'Finance Manager',     'finance_manager','FINANCE',  'FIN-MGR',  'HO',     'cfo'),
      ('accounts',      'Accounts Executive',  'accounts_executive','FINANCE','ACC-EXEC','HO',     'finance.mgr'),
      ('hr.mgr',        'HR Manager',          'hr_manager',    'HR',        'HR-MGR',   'HO',     'head.hr'),
      ('support',       'Support Executive',   'support_executive','CS',     'CS-EXEC',  'HO',     'coo'),
      ('auditor',       'Internal Auditor',    'internal_auditor','COMPLIANCE','AUD',    'HO',     null)
    ) as t(email_local, full_name, role_code, dept_code, desig_code, org_code, manager_email)
  loop
    -- User
    insert into users (principal_type, full_name, email, status, created_at)
    values ('employee', r.full_name, r.email_local || '@borofirst.test', 'active', now())
    on conflict do nothing;

    select id into v_user from users
     where email = r.email_local || '@borofirst.test' and deleted_at is null;

    -- Manager (already created earlier in the ordered list)
    v_mgr := null;
    if r.manager_email is not null then
      select e.id into v_mgr
      from employees e join users mu on mu.id = e.user_id
      where mu.email = r.manager_email || '@borofirst.test' and e.deleted_at is null;
    end if;

    -- Employee
    insert into employees (
      user_id, company_id, employee_code, department_id, designation_id,
      org_unit_id, reporting_manager_id, joined_on, status
    )
    select
      v_user, v_company,
      'EMP-' || upper(replace(r.email_local, '.', '')),
      d.id, dg.id,
      ou.id, v_mgr, current_date - 90, 'confirmed'
    from departments d
    join designations dg on dg.company_id = v_company and dg.code = r.desig_code
    join org_units ou    on ou.company_id = v_company and ou.code = r.org_code
    where d.company_id = v_company and d.code = r.dept_code
    on conflict do nothing;

    -- Role grant
    insert into user_roles (user_id, role_id, valid_from)
    select v_user, ro.id, now()
    from roles ro
    where ro.company_id = v_company and ro.code = r.role_code and ro.deleted_at is null
    on conflict do nothing;

    v_count := v_count + 1;
  end loop;

  raise notice 'Seeded % internal test users.', v_count;
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 4. EXTERNAL PRINCIPALS: PARTNER & CUSTOMER
-- ═══════════════════════════════════════════════════════════════════════════

do $$
declare
  v_company uuid;
  v_branch  uuid;
  v_cat     uuid;
  v_rm      uuid;
  v_user    uuid;
  v_master  uuid;
  v_sub     uuid;
begin
  if coalesce(current_setting('app.environment', true), 'development') = 'production' then
    return;
  end if;

  select id into v_company from companies order by created_at limit 1;
  if v_company is null then return; end if;
  select id into v_branch from org_units where company_id = v_company and code = 'BR-IND';
  select e.id into v_rm from employees e join users u on u.id = e.user_id
   where u.email = 'rm1@borofirst.test';

  -- Partner categories (Ref: Phase 12)
  insert into partner_categories (code, name, category_group, allows_sub_partners, requires_gst)
  values
    ('MASTER_DSA', 'Master DSA',        'dsa',           true,  true),
    ('BRANCH_DSA', 'Branch DSA',        'dsa',           false, false),
    ('CONNECTOR',  'Connector',         'referral',      false, false),
    ('BUILDER',    'Builder Partner',   'real_estate',   false, true),
    ('CA_PARTNER', 'CA / CS / CMA',     'professional',  false, true),
    ('CORPORATE',  'Corporate Partner', 'corporate',     false, true),
    ('CHANNEL',    'Channel Partner',   'channel',       false, false),
    ('REFERRAL',   'Referral Partner',  'referral',      false, false)
  on conflict (code) do nothing;

  -- Master DSA
  select id into v_cat from partner_categories where code = 'MASTER_DSA';

  insert into users (principal_type, full_name, email, phone, status)
  values ('partner', 'Master DSA Partner', 'partner.master@borofirst.test', '9000000001', 'active')
  on conflict do nothing;
  select id into v_user from users where email = 'partner.master@borofirst.test';

  insert into partners (user_id, company_id, category_id, partner_code, full_name,
                        business_name, phone, email, status, tier,
                        relationship_manager_id, org_unit_id, onboarded_on, activated_on)
  values (v_user, v_company, v_cat, 'PTR-MASTER-001', 'Master DSA Partner',
          'Master Finance Associates', '9000000001', 'partner.master@borofirst.test',
          'active', 'gold', v_rm, v_branch, current_date - 200, current_date - 190)
  on conflict do nothing;
  select id into v_master from partners where partner_code = 'PTR-MASTER-001';

  insert into user_roles (user_id, role_id)
  select v_user, id from roles where company_id = v_company and code = 'partner'
  on conflict do nothing;

  -- Sub-partner beneath the Master DSA, so hierarchy scope is testable.
  select id into v_cat from partner_categories where code = 'BRANCH_DSA';

  insert into users (principal_type, full_name, email, phone, status)
  values ('partner', 'Branch DSA Partner', 'partner.sub@borofirst.test', '9000000002', 'active')
  on conflict do nothing;
  select id into v_user from users where email = 'partner.sub@borofirst.test';

  insert into partners (user_id, company_id, category_id, partner_code, parent_partner_id,
                        full_name, phone, email, status, tier,
                        relationship_manager_id, org_unit_id, onboarded_on, activated_on)
  values (v_user, v_company, v_cat, 'PTR-SUB-001', v_master,
          'Branch DSA Partner', '9000000002', 'partner.sub@borofirst.test',
          'active', 'bronze', v_rm, v_branch, current_date - 100, current_date - 95)
  on conflict do nothing;

  insert into user_roles (user_id, role_id)
  select v_user, id from roles where company_id = v_company and code = 'partner'
  on conflict do nothing;

  -- Customer
  insert into users (principal_type, full_name, email, phone, status)
  values ('customer', 'Test Customer', 'customer@borofirst.test', '9000000003', 'active')
  on conflict do nothing;
  select id into v_user from users where email = 'customer@borofirst.test';

  insert into customers (company_id, user_id, customer_code, first_name, last_name,
                         phone, email, relationship_manager_id, org_unit_id, kyc_status)
  values (v_company, v_user, 'CUST-000001', 'Test', 'Customer',
          '9000000003', 'customer@borofirst.test', v_rm, v_branch, 'approved')
  on conflict do nothing;

  insert into user_roles (user_id, role_id)
  select v_user, id from roles where company_id = v_company and code = 'customer'
  on conflict do nothing;

  raise notice 'Seeded partner and customer test principals.';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 5. NUMBER SERIES
-- ═══════════════════════════════════════════════════════════════════════════
-- Formats are provisional — MB-17 in the missing-information register.

do $$
declare v_company uuid;
begin
  if coalesce(current_setting('app.environment', true), 'development') = 'production' then
    return;
  end if;
  select id into v_company from companies order by created_at limit 1;
  if v_company is null then return; end if;

  insert into number_series (company_id, series_type, prefix, padding)
  values
    (v_company, 'lead',         'BF/LD/',  6),
    (v_company, 'application',  'BF/APP/', 6),
    (v_company, 'customer',     'BF/CUS/', 6),
    (v_company, 'partner',      'BF/PTR/', 5),
    (v_company, 'invoice',      'BF/INV/', 5),
    (v_company, 'payout',       'BF/PO/',  5),
    (v_company, 'ticket',       'BF/TKT/', 6),
    (v_company, 'query',        'BF/QRY/', 6),
    (v_company, 'property',     'BF/PRP/', 6),
    (v_company, 'disbursement', 'BF/DSB/', 6)
  on conflict do nothing;
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 6. SUMMARY
-- ═══════════════════════════════════════════════════════════════════════════

do $$
declare
  v_users integer; v_roles integer; v_perms integer; v_maps integer; v_emp integer;
begin
  if coalesce(current_setting('app.environment', true), 'development') = 'production' then
    return;
  end if;

  select count(*) into v_users from users where deleted_at is null;
  select count(*) into v_emp   from employees where deleted_at is null;
  select count(*) into v_roles from roles where deleted_at is null;
  select count(*) into v_perms from permissions;
  select count(*) into v_maps  from role_permissions;

  raise notice '─────────────────────────────────────────────';
  raise notice ' IAM SEED SUMMARY';
  raise notice '   users:            %', v_users;
  raise notice '   employees:        %', v_emp;
  raise notice '   roles:            %', v_roles;
  raise notice '   permissions:      %', v_perms;
  raise notice '   role→permission:  %', v_maps;
  raise notice '─────────────────────────────────────────────';
  raise notice ' Passwords are NOT set here. Run:';
  raise notice '   database/seed/create_test_auth_users.ts';
  raise notice '─────────────────────────────────────────────';
end
$$;
