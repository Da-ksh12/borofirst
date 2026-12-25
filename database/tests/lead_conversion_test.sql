-- ═══════════════════════════════════════════════════════════════════════════
-- LEAD → APPLICATION CONVERSION TEST
-- Run against a freshly migrated database:
--   psql -d <db> -v ON_ERROR_STOP=1 -f database/tests/lead_conversion_test.sql
-- Any failed assertion raises and aborts.
--
-- Exercises convert_lead_to_application() (0063) — the bridge that was
-- entirely missing before this migration: nothing in the schema ever turned
-- a lead into a real applications row, so the credit/banking/disbursement
-- engine (Phases 06/08/09/10, all separately tested) never actually ran.
-- ═══════════════════════════════════════════════════════════════════════════

set client_min_messages = notice;

create or replace function test_impersonate(p_email text)
returns void
language plpgsql
as $$
declare v_auth uuid;
begin
  select auth_user_id into v_auth from users where email = p_email;
  if v_auth is null then
    raise exception 'test user % has no auth identity', p_email;
  end if;
  perform set_config('request.jwt.claim.sub', v_auth::text, true);
end;
$$;

do $$
declare
  v_company    uuid;
  v_ho         uuid;
  v_dept_sales uuid;
  v_desig      uuid;
  v_auth_rm    uuid := gen_random_uuid();
  v_auth_outsider uuid := gen_random_uuid();
  v_user_rm    uuid;
  v_user_outsider uuid;
  v_emp_rm     uuid;
  v_role_rm    uuid;
  v_role_none  uuid;
  v_perm_app_c uuid;
  v_perm_cust_c uuid;
  v_cat        uuid;
  v_product    uuid;
  v_product_inactive uuid;
  v_source     uuid;
  v_lead       uuid;
  v_lead_terminal uuid;
  v_lead_no_amount uuid;
  v_app_id     uuid;
  v_row        record;
  v_row2_stage application_stage;
  v_dept_initial uuid;
  n            integer;
begin
  -- ── Fixtures ─────────────────────────────────────────────────────────────
  select id into v_company from companies where deleted_at is null order by created_at limit 1;
  if v_company is null then
    insert into companies (legal_name) values ('Test Co') returning id into v_company;
  end if;

  insert into org_units (company_id, unit_type, code, name)
    values (v_company, 'company', 'LCT-HO', 'LCT Head Office') returning id into v_ho;

  insert into departments (company_id, code, name) values (v_company, 'LCT-SALES', 'LCT Sales')
    returning id into v_dept_sales;

  insert into designations (company_id, department_id, code, name, grade_level)
    values (v_company, v_dept_sales, 'LCT-RM', 'RM', 8) returning id into v_desig;

  insert into auth.users (id, email) values (v_auth_rm, 'lct.rm@borofirst.test');
  insert into auth.users (id, email) values (v_auth_outsider, 'lct.outsider@borofirst.test');

  insert into users (auth_user_id, principal_type, full_name, email, status)
    values (v_auth_rm, 'employee', 'LCT RM', 'lct.rm@borofirst.test', 'active')
    returning id into v_user_rm;
  insert into users (auth_user_id, principal_type, full_name, email, status)
    values (v_auth_outsider, 'employee', 'LCT Outsider', 'lct.outsider@borofirst.test', 'active')
    returning id into v_user_outsider;

  insert into employees (user_id, company_id, employee_code, department_id, designation_id,
                         org_unit_id, joined_on)
    values (v_user_rm, v_company, 'LCT-E001', v_dept_sales, v_desig, v_ho, current_date)
    returning id into v_emp_rm;
  -- Outsider has no employee row at all — proves has_permission() fails closed.

  insert into roles (company_id, code, name, scope_level, is_system)
    values (v_company, 'lct_rm_role', 'LCT RM Role', 'company', false)
    returning id into v_role_rm;
  insert into roles (company_id, code, name, scope_level, is_system)
    values (v_company, 'lct_none_role', 'LCT No Permissions', 'self', false)
    returning id into v_role_none;

  insert into permissions (code, resource, action, module)
    values ('applications.create', 'applications', 'create', 'los')
    on conflict (code) do update set module = excluded.module
    returning id into v_perm_app_c;
  insert into permissions (code, resource, action, module)
    values ('customers.create', 'customers', 'create', 'crm')
    on conflict (code) do update set module = excluded.module
    returning id into v_perm_cust_c;

  insert into role_permissions (role_id, permission_id) values (v_role_rm, v_perm_app_c);
  insert into role_permissions (role_id, permission_id) values (v_role_rm, v_perm_cust_c);
  insert into user_roles (user_id, role_id) values (v_user_rm, v_role_rm);
  insert into user_roles (user_id, role_id) values (v_user_outsider, v_role_none);

  insert into product_categories (code, name, is_secured, requires_property)
    values ('LCT-HL', 'LCT Home Loan', true, true) returning id into v_cat;
  insert into products (category_id, code, name, requires_property, is_active, is_approved,
                        approved_by, approved_at)
    values (v_cat, 'LCT-HL-01', 'LCT Home Purchase Loan', true, true, true,
           v_user_rm, now())
    returning id into v_product;
  insert into products (category_id, code, name, is_active, is_approved)
    values (v_cat, 'LCT-HL-02', 'LCT Unapproved Product', true, false)
    returning id into v_product_inactive;

  select id into v_source from lead_sources where is_active limit 1;
  if v_source is null then
    insert into lead_sources (code, name, channel_group)
      values ('LCT-WEB', 'LCT Website', 'digital') returning id into v_source;
  end if;

  insert into number_series (company_id, series_type, prefix, padding)
    values (v_company, 'application', 'LCT/APP/', 6)
    on conflict do nothing;
  insert into number_series (company_id, series_type, prefix, padding)
    values (v_company, 'customer', 'LCT/CUS/', 6)
    on conflict do nothing;

  insert into leads (company_id, lead_number, first_name, last_name, phone, email,
                     product_id, requested_amount, org_unit_id, assigned_to_id,
                     assigned_at, lead_source_id, status)
    values (v_company, 'LCT-L0001', 'Anita', 'Verma', '9876500001', 'anita@example.com',
           v_product, 3500000, v_ho, v_emp_rm, now(), v_source, 'documents_pending')
    returning id into v_lead;

  -- Fixture rows are seeded as the superuser with no login identity. Since 0077,
  -- leads_before_insert() (rightly) refuses an anonymous caller that names a
  -- branch, so triggers are bypassed for the two seed rows below — this is test
  -- setup, not product behaviour under test.
  set local session_replication_role = replica;

  insert into leads (company_id, lead_number, first_name, last_name, phone,
                     requested_amount, org_unit_id, lead_source_id, status)
    values (v_company, 'LCT-L0002', 'Terminal', 'Case', '9876500002',
           3500000, v_ho, v_source, 'closed')
    returning id into v_lead_terminal;

  insert into leads (company_id, lead_number, first_name, last_name, phone,
                     org_unit_id, lead_source_id, status)
    values (v_company, 'LCT-L0003', 'NoAmount', 'Case', '9876500003',
           v_ho, v_source, 'new')
    returning id into v_lead_no_amount;

  set local session_replication_role = origin;

  -- ═══ TEST 1 — permission denied for a user with no applications.create ═══
  perform test_impersonate('lct.outsider@borofirst.test');
  begin
    perform convert_lead_to_application(v_lead, v_product);
    raise exception 'FAIL permission guard: outsider converted a lead with no permission';
  exception when insufficient_privilege then
    raise notice 'PASS  T1  conversion refused: caller lacks applications.create';
  end;

  -- ═══ TEST 2 — terminal-status lead refused ════════════════════════════
  perform test_impersonate('lct.rm@borofirst.test');
  begin
    perform convert_lead_to_application(v_lead_terminal, v_product);
    raise exception 'FAIL terminal guard: a lost lead was converted';
  exception when sqlstate '22023' then
    raise notice 'PASS  T2  terminal-status lead refused';
  end;

  -- ═══ TEST 3 — lead with no requested amount refused ═══════════════════
  begin
    perform convert_lead_to_application(v_lead_no_amount, v_product);
    raise exception 'FAIL amount guard: a lead with no requested_amount was converted';
  exception when sqlstate '22023' then
    raise notice 'PASS  T3  lead with no requested amount refused';
  end;

  -- ═══ TEST 4 — unapproved product refused ══════════════════════════════
  begin
    perform convert_lead_to_application(v_lead, v_product_inactive);
    raise exception 'FAIL product guard: an unapproved product was accepted';
  exception when sqlstate '22023' then
    raise notice 'PASS  T4  unapproved product refused';
  end;

  -- ═══ TEST 5 — the real conversion ══════════════════════════════════════
  v_app_id := convert_lead_to_application(v_lead, v_product);
  if v_app_id is null then
    raise exception 'FAIL conversion: no application id returned';
  end if;
  raise notice 'PASS  T5  conversion returned application %', v_app_id;

  -- ═══ TEST 6 — application row is correctly populated ══════════════════
  -- stage/status_group/current_department_id/assigned_to_id are NOT the
  -- placeholders convert_lead_to_application() writes on insert — they are
  -- whatever start_workflow()'s sync cascade (0036) authoritatively sets
  -- them to a moment later, same as every other stage transition in this
  -- engine. Resolve the expected values from LOAN_APPLICATION's own initial
  -- stage rather than hardcoding them, so this test tracks the real
  -- definition instead of asserting a guess.
  select ws.application_stage, ws.department_id into v_row2_stage, v_dept_initial
  from workflow_stages ws
  join workflow_definitions wd on wd.id = ws.workflow_definition_id
  where wd.code = 'LOAN_APPLICATION' and ws.is_initial;

  select * into v_row from applications where id = v_app_id;
  if v_row.company_id <> v_company or v_row.lead_id <> v_lead or v_row.product_id <> v_product
     or v_row.requested_amount <> 3500000 or v_row.stage <> v_row2_stage
     or v_row.current_department_id <> v_dept_initial
     or v_row.assigned_to_id is not null or v_row.org_unit_id <> v_ho
     or v_row.application_number is null or v_row.customer_id is null then
    raise exception 'FAIL application row mismatch: %', row_to_json(v_row);
  end if;
  raise notice 'PASS  T6  application % correctly routed to stage=% dept=% (queue, not an individual)',
    v_app_id, v_row.stage, v_row.current_department_id;

  -- ═══ TEST 7 — a real customer was created from the lead's own data ════
  select * into v_row from customers where id = (select customer_id from applications where id = v_app_id);
  if v_row.first_name <> 'Anita' or v_row.last_name <> 'Verma' or v_row.phone <> '9876500001'
     or v_row.relationship_manager_id <> v_emp_rm or v_row.customer_code is null then
    raise exception 'FAIL customer row mismatch: %', row_to_json(v_row);
  end if;
  raise notice 'PASS  T7  customer % created from lead data (code %)', v_row.id, v_row.customer_code;

  -- ═══ TEST 8 — source lead marked converted ═════════════════════════════
  select * into v_row from leads where id = v_lead;
  if v_row.customer_id is null or v_row.converted_at is null or v_row.status <> 'credit_review' then
    raise exception 'FAIL lead not marked converted: %', row_to_json(v_row);
  end if;
  raise notice 'PASS  T8  source lead marked converted (status=%)', v_row.status;

  -- ═══ TEST 9 — routed onto its department's queue by the workflow engine ═
  -- auto_assign_on_stage_entry (0036) parks a freshly-routed file on its
  -- department's queue rather than a named individual — "an individual
  -- claims it" is the next, separate step, same as any other stage entry.
  select count(*) into n from assignments
   where entity_type = 'application' and entity_id = v_app_id
     and assigned_to_department_id = v_dept_initial and assignment_type = 'workflow' and is_active;
  if n <> 1 then
    raise exception 'FAIL assignment: expected 1 active department-queue assignment, got %', n;
  end if;
  raise notice 'PASS  T9  application routed onto department % queue via the workflow engine', v_dept_initial;

  -- ═══ TEST 10 — real workflow instance started against LOAN_APPLICATION ═══
  select count(*) into n
  from workflow_instances wi
  join workflow_definitions wd on wd.id = wi.workflow_definition_id
  where wi.entity_type = 'application' and wi.entity_id = v_app_id
    and wd.code = 'LOAN_APPLICATION' and wi.status = 'active';
  if n <> 1 then
    raise exception 'FAIL workflow: expected 1 active LOAN_APPLICATION instance, got %', n;
  end if;

  select count(*) into n
  from workflow_history wh
  join workflow_instances wi on wi.id = wh.workflow_instance_id
  where wi.entity_type = 'application' and wi.entity_id = v_app_id;
  if n < 1 then
    raise exception 'FAIL workflow: no history row for the initial stage';
  end if;
  raise notice 'PASS  T10 LOAN_APPLICATION workflow instance started, history recorded';

  -- ═══ TEST 11 — both events emitted ═════════════════════════════════════
  select count(*) into n from domain_events
   where event_code = 'lead.converted' and entity_type = 'lead' and entity_id = v_lead;
  if n <> 1 then
    raise exception 'FAIL event: expected 1 lead.converted event, got %', n;
  end if;
  select count(*) into n from domain_events
   where event_code = 'application.created' and entity_type = 'application' and entity_id = v_app_id;
  if n <> 1 then
    raise exception 'FAIL event: expected 1 application.created event, got %', n;
  end if;
  raise notice 'PASS  T11 lead.converted and application.created both emitted';

  -- ═══ TEST 12 — re-converting the same lead is refused ══════════════════
  begin
    perform convert_lead_to_application(v_lead, v_product);
    raise exception 'FAIL re-conversion guard: the same lead was converted twice';
  exception when unique_violation then
    raise notice 'PASS  T12 re-conversion of an already-converted lead refused';
  end;

  raise notice 'LEAD CONVERSION TEST SUITE COMPLETE — all assertions passed';
end $$;

drop function test_impersonate(text);
