-- ═══════════════════════════════════════════════════════════════════════════
-- RLS & TRIGGER SMOKE TEST
-- Run against a freshly migrated database:
--   psql -d borofirst -v ON_ERROR_STOP=1 -f database/tests/rls_smoke_test.sql
-- Any FAIL raises an exception and aborts.
-- ═══════════════════════════════════════════════════════════════════════════

\set QUIET on
set client_min_messages = warning;

do $$
declare
  v_company    uuid;
  v_hq         uuid;
  v_branch     uuid;
  v_dept       uuid;
  v_desig      uuid;
  v_auth_admin uuid := gen_random_uuid();
  v_auth_emp   uuid := gen_random_uuid();
  v_user_admin uuid;
  v_user_emp   uuid;
  v_emp_mgr    uuid;
  v_emp_sub    uuid;
  v_role_admin uuid;
  v_perm       uuid;
  v_customer   uuid;
  v_product    uuid;
  v_cat        uuid;
  v_app        uuid;
  n            integer;
begin
  -- ── Fixtures ─────────────────────────────────────────────────────────────
  insert into companies (legal_name) values ('Borofirst Services Private Limited')
    returning id into v_company;

  insert into org_units (company_id, unit_type, code, name)
    values (v_company, 'company', 'HO', 'Head Office') returning id into v_hq;
  insert into org_units (company_id, parent_id, unit_type, code, name)
    values (v_company, v_hq, 'branch', 'BR01', 'Indore Branch') returning id into v_branch;

  insert into departments (company_id, code, name) values (v_company, 'SALES', 'Sales')
    returning id into v_dept;
  insert into designations (company_id, department_id, code, name, grade_level)
    values (v_company, v_dept, 'RM', 'Relationship Manager', 8) returning id into v_desig;

  insert into auth.users (id, email) values (v_auth_admin, 'admin@borofirst.test');
  insert into auth.users (id, email) values (v_auth_emp,   'rm@borofirst.test');

  insert into users (auth_user_id, principal_type, full_name, email, status)
    values (v_auth_admin, 'employee', 'Admin User', 'admin@borofirst.test', 'active')
    returning id into v_user_admin;
  insert into users (auth_user_id, principal_type, full_name, email, status)
    values (v_auth_emp, 'employee', 'RM User', 'rm@borofirst.test', 'active')
    returning id into v_user_emp;

  insert into employees (user_id, company_id, employee_code, department_id, designation_id,
                         org_unit_id, joined_on)
    values (v_user_admin, v_company, 'E001', v_dept, v_desig, v_hq, current_date)
    returning id into v_emp_mgr;
  insert into employees (user_id, company_id, employee_code, department_id, designation_id,
                         org_unit_id, reporting_manager_id, joined_on)
    values (v_user_emp, v_company, 'E002', v_dept, v_desig, v_branch, v_emp_mgr, current_date)
    returning id into v_emp_sub;

  insert into roles (company_id, code, name, scope_level, is_system)
    values (v_company, 'super_admin', 'Super Admin', 'company', true)
    returning id into v_role_admin;
  -- Phase 05 (migration 0022) seeds the full permission catalogue, so this code
  -- already exists. Upsert rather than insert so the test is order-independent.
  insert into permissions (code, resource, action, module)
    values ('customers.view', 'customers', 'view', 'crm')
    on conflict (code) do update set module = excluded.module
    returning id into v_perm;
  insert into role_permissions (role_id, permission_id) values (v_role_admin, v_perm);
  insert into user_roles (user_id, role_id) values (v_user_admin, v_role_admin);

  insert into product_categories (code, name, is_secured, requires_property)
    values ('HL', 'Home Loan', true, true) returning id into v_cat;
  insert into products (category_id, code, name, requires_property)
    values (v_cat, 'HL-01', 'Home Purchase Loan', true) returning id into v_product;

  insert into customers (company_id, customer_code, first_name, last_name, phone,
                         relationship_manager_id, org_unit_id)
    values (v_company, 'C0001', 'Ravi', 'Sharma', '9876543210', v_emp_sub, v_branch)
    returning id into v_customer;

  -- ═══ TEST 1 — org_unit closure was built by trigger ═════════════════════
  select count(*) into n from org_unit_closure where ancestor_id = v_hq;
  if n <> 2 then
    raise exception 'FAIL org closure: expected 2 rows under HQ (self + branch), got %', n;
  end if;
  raise notice 'PASS  org_unit_closure built by trigger (% rows)', n;

  -- ═══ TEST 2 — employee hierarchy closure ════════════════════════════════
  select count(*) into n from employee_hierarchy_closure where manager_id = v_emp_mgr;
  if n <> 2 then
    raise exception 'FAIL employee closure: expected 2 (self + report), got %', n;
  end if;
  raise notice 'PASS  employee_hierarchy_closure built by trigger (% rows)', n;

  -- ═══ TEST 3 — reporting cycle rejected ══════════════════════════════════
  begin
    update employees set reporting_manager_id = v_emp_sub where id = v_emp_mgr;
    raise exception 'FAIL cycle guard: a reporting loop was accepted';
  exception when check_violation then
    raise notice 'PASS  reporting cycle rejected by trigger';
  end;

  -- ═══ TEST 4 — application stage history + status_group ══════════════════
  insert into applications (company_id, application_number, customer_id, product_id,
                            requested_amount, org_unit_id, assigned_to_id, stage)
    values (v_company, 'APP0001', v_customer, v_product, 5000000, v_branch, v_emp_sub, 'draft')
    returning id into v_app;

  update applications set stage = 'credit_review' where id = v_app;

  select count(*) into n from application_stage_history where application_id = v_app;
  if n < 2 then
    raise exception 'FAIL stage history: expected >=2 rows, got %', n;
  end if;

  perform 1 from applications
   where id = v_app and status_group = 'processing';
  if not found then
    raise exception 'FAIL status_group was not derived from stage';
  end if;
  raise notice 'PASS  application stage history + status_group derivation';

  -- ═══ TEST 5 — disbursement roll-up is derived, not written ══════════════
  declare
    v_login uuid; v_sanction uuid; v_lender uuid; v_total numeric;
  begin
    insert into lenders (code, name, lender_type, is_empanelled, empanelled_on)
      values ('HDFC', 'HDFC Bank', 'bank', true, current_date) returning id into v_lender;
    insert into bank_logins (application_id, lender_id, status)
      values (v_app, v_lender, 'sanctioned') returning id into v_login;
    insert into sanctions (application_id, bank_login_id, lender_id, sanctioned_amount,
                           sanctioned_tenure_months, interest_rate, sanctioned_on)
      values (v_app, v_login, v_lender, 4000000, 240, 8.5, current_date)
      returning id into v_sanction;

    insert into disbursements (application_id, sanction_id, lender_id, disbursement_type,
                               tranche_number, amount, disbursed_on)
      values (v_app, v_sanction, v_lender, 'tranche', 1, 1500000, current_date);
    insert into disbursements (application_id, sanction_id, lender_id, disbursement_type,
                               tranche_number, amount, disbursed_on)
      values (v_app, v_sanction, v_lender, 'tranche', 2, 2500000, current_date);

    select disbursed_amount into v_total from applications where id = v_app;
    if v_total <> 4000000 then
      raise exception 'FAIL disbursement rollup: expected 4000000, got %', v_total;
    end if;
    raise notice 'PASS  disbursement roll-up = % (two tranches summed by trigger)', v_total;
  end;

  -- ═══ TEST 6 — field-level audit captured the change ═════════════════════
  select count(*) into n from audit.record_changes
   where table_name = 'applications' and record_id = v_app;
  if n < 2 then
    raise exception 'FAIL audit trail: expected >=2 change rows, got %', n;
  end if;
  raise notice 'PASS  audit.record_changes captured % changes', n;

  -- ═══ TEST 7 — journal must balance ══════════════════════════════════════
  declare
    v_acc_dr uuid; v_acc_cr uuid; v_je uuid;
  begin
    insert into ledger_accounts (company_id, code, name, account_type)
      values (v_company, '1000', 'Bank', 'asset') returning id into v_acc_dr;
    insert into ledger_accounts (company_id, code, name, account_type)
      values (v_company, '4000', 'Commission Income', 'income') returning id into v_acc_cr;

    -- The balance trigger is DEFERRABLE INITIALLY DEFERRED, so it normally
    -- fires at COMMIT. SET CONSTRAINTS ... IMMEDIATE forces it to run now so
    -- the assertion can observe it inside this block.
    begin
      insert into journal_entries (company_id, entry_number, entry_date, is_posted)
        values (v_company, 'JE0001', current_date, true) returning id into v_je;
      insert into journal_lines (journal_entry_id, ledger_account_id, entry_type, amount)
        values (v_je, v_acc_dr, 'debit', 1000);
      -- Deliberately unbalanced: no matching credit.
      set constraints all immediate;
      raise exception 'FAIL journal balance: unbalanced journal was accepted';
    exception when check_violation then
      raise notice 'PASS  unbalanced journal rejected by deferred constraint trigger';
    end;

    -- And the balanced case must be accepted.
    begin
      set constraints all deferred;
      insert into journal_entries (company_id, entry_number, entry_date, is_posted)
        values (v_company, 'JE0002', current_date, true) returning id into v_je;
      insert into journal_lines (journal_entry_id, ledger_account_id, entry_type, amount)
        values (v_je, v_acc_dr, 'debit', 1000);
      insert into journal_lines (journal_entry_id, ledger_account_id, entry_type, amount)
        values (v_je, v_acc_cr, 'credit', 1000);
      set constraints all immediate;
      raise notice 'PASS  balanced journal accepted';
    end;
  end;

  -- ═══ TEST 8 — number series allocation ══════════════════════════════════
  declare v_num1 text; v_num2 text;
  begin
    insert into number_series (company_id, series_type, prefix, padding)
      values (v_company, 'application', 'BF/APP/', 6);
    v_num1 := next_business_number(v_company, 'application');
    v_num2 := next_business_number(v_company, 'application');
    if v_num1 = v_num2 or v_num2 <> 'BF/APP/000002' then
      raise exception 'FAIL number series: got % then %', v_num1, v_num2;
    end if;
    raise notice 'PASS  number series allocation: % then %', v_num1, v_num2;
  end;

  -- ═══ TEST 9 — soft-delete guard on customer with open application ═══════
  begin
    update customers set deleted_at = now() where id = v_customer;
    raise exception 'FAIL soft-delete guard: customer with open application was deleted';
  exception when foreign_key_violation then
    raise notice 'PASS  soft-delete blocked while applications are open';
  end;

  raise notice '───────────────────────────────────────────────';
  raise notice 'ALL TRIGGER / CONSTRAINT TESTS PASSED';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- RLS BEHAVIOUR — run as the `authenticated` role with no JWT.
-- Deny-by-default means zero rows, not an error.
-- ═══════════════════════════════════════════════════════════════════════════

do $$
declare n integer;
begin
  set local role authenticated;
  -- No request.jwt.claim.sub is set, so auth.uid() is null.
  select count(*) into n from customers;
  if n <> 0 then
    raise exception 'FAIL RLS: anonymous authenticated session saw % customer rows', n;
  end if;
  raise notice 'PASS  RLS deny-by-default: 0 customer rows without a valid JWT';

  select count(*) into n from applications;
  if n <> 0 then
    raise exception 'FAIL RLS: anonymous authenticated session saw % application rows', n;
  end if;
  raise notice 'PASS  RLS deny-by-default: 0 application rows without a valid JWT';

  reset role;
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- RLS BEHAVIOUR — impersonate the super admin.
-- ═══════════════════════════════════════════════════════════════════════════

do $$
declare
  v_auth uuid;
  n integer;
begin
  select auth_user_id into v_auth
  from users where email = 'admin@borofirst.test';

  perform set_config('request.jwt.claim.sub', v_auth::text, true);
  set local role authenticated;

  select count(*) into n from customers;
  if n < 1 then
    raise exception 'FAIL RLS: super admin saw % customer rows (expected >=1)', n;
  end if;
  raise notice 'PASS  RLS: super admin sees % customer row(s)', n;

  reset role;
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- RLS BEHAVIOUR — impersonate the RM, who holds NO explicit permissions but
-- is the assigned relationship manager. can_access_case() should grant access
-- via the self/assignment branch.
-- ═══════════════════════════════════════════════════════════════════════════

do $$
declare
  v_auth uuid;
  n integer;
begin
  select auth_user_id into v_auth
  from users where email = 'rm@borofirst.test';

  perform set_config('request.jwt.claim.sub', v_auth::text, true);
  set local role authenticated;

  select count(*) into n from customers;
  if n < 1 then
    raise exception 'FAIL RLS: assigned RM saw % customer rows (expected >=1)', n;
  end if;
  raise notice 'PASS  RLS: assigned RM sees own customer via can_access_case (% row(s))', n;

  -- The RM has no payouts permission, so financial data must stay invisible.
  select count(*) into n from commission_rules;
  if n <> 0 then
    raise exception 'FAIL RLS: RM without financials permission saw % commission rules', n;
  end if;
  raise notice 'PASS  RLS: RM without financials permission sees 0 commission rules';

  reset role;
end
$$;

\echo ''
\echo '════════════════════════════════════════════════'
\echo ' SMOKE TEST COMPLETE — all assertions passed'
\echo '════════════════════════════════════════════════'
