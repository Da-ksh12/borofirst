-- Every permission does what the Roles window says it does.
-- Builds throw-away roles and people, acts as them, and checks that the database
-- allows exactly what each tick promises. Everything is rolled back.
--   psql -d bf_qa -f database/tests/permission_wiring_test.sql
begin;

create or replace function pg_temp.check(p_what text, p_got text, p_want text) returns void language plpgsql as $$
begin
  raise notice '% | % -> % (expected %)%', case when p_got = p_want then 'PASS' else 'FAIL' end, p_what, p_got, p_want, case when p_got = p_want then '' else ' [last error: ' || coalesce(current_setting('wt.err', true), '-') || ']' end;
end $$;

-- A person with exactly these ticks. Returns the sign-in id used to act as them.
create or replace function pg_temp.mk(p_tag text, p_perms text[], p_scope text default 'self', p_dept uuid default null, p_unit uuid default null)
returns uuid language plpgsql as $$
declare v_co uuid; v_role uuid; v_user uuid; v_auth uuid := gen_random_uuid();
begin
  select id into v_co from companies where deleted_at is null order by created_at limit 1;
  execute format('insert into roles (company_id, code, name, principal_type, scope_level) values (%L, %L, %L, ''employee'', %L) returning id',
                 v_co, 'wt_' || p_tag, 'WT ' || p_tag, p_scope) into v_role;
  insert into role_permissions (role_id, permission_id) select v_role, id from permissions where code = any (p_perms);
  insert into auth.users (id, email) values (v_auth, p_tag || '@wt.test');
  execute format('insert into users (auth_user_id, full_name, principal_type, status, email) values (%L, %L, ''employee'', ''active'', %L) returning id',
                 v_auth, 'WT ' || p_tag, p_tag || '@wt.test') into v_user;
  insert into employees (company_id, user_id, employee_code, department_id, org_unit_id, designation_id, joined_on)
  values (v_co, v_user, 'WT-' || p_tag, coalesce(p_dept, (select id from departments order by created_at limit 1)),
          coalesce(p_unit, (select id from org_units where name = 'Indore Branch')), (select id from designations order by created_at limit 1), current_date);
  insert into user_roles (user_id, role_id) values (v_user, v_role);
  return v_auth;
end $$;

create or replace function pg_temp.act(p_auth uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', p_auth::text, true); end $$;

create or replace function pg_temp.emp(p_auth uuid) returns uuid language sql as $$
  select e.id from employees e join users u on u.id = e.user_id where u.auth_user_id = p_auth $$;

create or replace function pg_temp.uid(p_auth uuid) returns uuid language sql as $$
  select id from users where auth_user_id = p_auth $$;

-- run a statement as a person (under the same row rules as the website) and report whether it worked
create or replace function pg_temp.as_user(p_auth uuid, p_sql text) returns text language plpgsql as $$
declare r text;
begin
  perform set_config('request.jwt.claim.sub', p_auth::text, true);
  set local role authenticated;
  begin
    execute p_sql;
    r := 'ok';
  exception when others then
    r := 'blocked';
    perform set_config('wt.err', sqlerrm, false);
  end;
  reset role;
  return r;
end $$;

-- count rows a person can see
create or replace function pg_temp.sees(p_auth uuid, p_sql text) returns text language plpgsql as $$
declare n bigint;
begin
  perform set_config('request.jwt.claim.sub', p_auth::text, true);
  set local role authenticated;
  execute 'select count(*) from (' || p_sql || ') q' into n;
  reset role;
  return n::text;
end $$;

-- Trigger-level checks run as the owner with the person's sign-in id (triggers read it).
create or replace function pg_temp.try(p_auth uuid, p_sql text) returns text language plpgsql as $$
declare r text;
begin
  perform set_config('request.jwt.claim.sub', p_auth::text, true);
  begin
    execute p_sql;
    r := 'ok';
  exception when others then
    r := 'blocked';
    perform set_config('wt.err', sqlerrm, false);
  end;
  perform set_config('request.jwt.claim.sub', '', true);
  return r;
end $$;

do $$
declare
  a uuid; b uuid; c uuid; d uuid;
  v_co uuid; v_cust uuid; v_app uuid; v_doc uuid; v_lender uuid; v_inv uuid; v_dept uuid; v_dept2 uuid;
  v_unit1 uuid; v_unit2 uuid; v_cust2 uuid; v_cg text; v_lead uuid; v_src uuid; v_ticket uuid; v_ts uuid;
begin
  select id into v_co from companies where deleted_at is null order by created_at limit 1;
  select id into v_unit1 from org_units where name = 'Indore Branch';
  select id into v_unit2 from org_units where name = 'Bhopal Branch';
  select id into v_src from lead_sources limit 1;
  select id into v_cust from customers limit 1;
  select channel_group::text into v_cg from lead_sources limit 1;

  -- ── removed permissions are gone, the rest remain ─────────────────────────
  perform pg_temp.check('retired permissions removed',
    (select count(*) from permissions where code in ('applications.approve','applications.reject','employees.create','users.approve','roles.assign','permissions.view','permissions.configure'))::text, '0');
  perform pg_temp.check('161 permissions remain', (select count(*) from permissions)::text, '161');
  perform pg_temp.check('marker', permission_wiring_version()::text, '1');

  -- ── communication logs, follow-ups, tickets ────────────────────────────────
  a := pg_temp.mk('a_none', array['customers.view','dashboard.view']);
  b := pg_temp.mk('b_actcreate', array['activities.create']);
  perform pg_temp.check('activity without the tick is blocked',
    pg_temp.as_user(a, format($q$insert into activities (activity_type, subject, customer_id) values ('call', 'x', %L)$q$, v_cust)), 'blocked');
  perform pg_temp.check('activity with activities.create works',
    pg_temp.as_user(b, format($q$insert into activities (activity_type, subject, customer_id) values ('call', 'x', %L)$q$, v_cust)), 'ok');
  insert into activities (activity_type, subject, performed_by_id, customer_id) values ('call', 'seen-by-all', pg_temp.emp(a), v_cust);
  c := pg_temp.mk('c_actview', array['activities.view'], 'self');
  perform pg_temp.check('activities.view lets a self-scope person read everyone''s log',
    (pg_temp.sees(c, 'select 1 from activities where subject = ''seen-by-all''')::int > 0)::text, 'true');
  perform pg_temp.check('self-scope person without it sees none of them',
    pg_temp.sees(b, 'select 1 from activities where subject = ''seen-by-all'''), '0');

  a := pg_temp.mk('f_none', array['leads.view'], 'company');
  b := pg_temp.mk('f_create', array['followups.create'], 'company');
  c := pg_temp.mk('f_edit', array['followups.create','followups.edit'], 'company');
  perform pg_temp.check('follow-up without create tick blocked',
    pg_temp.as_user(a, format($q$insert into followups (followup_type, scheduled_at, assigned_to_id, customer_id) values ('call', now(), %L, %L)$q$, pg_temp.emp(a), v_cust)), 'blocked');
  perform pg_temp.check('follow-up with followups.create works',
    pg_temp.as_user(b, format($q$insert into followups (followup_type, scheduled_at, assigned_to_id, customer_id) values ('call', now(), %L, %L)$q$, pg_temp.emp(b), v_cust)), 'ok');
  insert into followups (followup_type, scheduled_at, assigned_to_id, customer_id) values ('call', now(), pg_temp.emp(b), v_cust);
  perform pg_temp.check('changing a follow-up without followups.edit is blocked',
    pg_temp.as_user(b, format($q$update followups set outcome_notes = 'z' where assigned_to_id = %L$q$, pg_temp.emp(b))), 'ok');  -- 0 rows updated is not an error; row check below
  perform pg_temp.check('...and nothing actually changed',
    (select count(*) from followups where assigned_to_id = pg_temp.emp(b) and outcome_notes = 'z')::text, '0');
  insert into followups (followup_type, scheduled_at, assigned_to_id, customer_id) values ('call', now(), pg_temp.emp(c), v_cust);
  perform pg_temp.as_user(c, format($q$update followups set outcome_notes = 'z' where assigned_to_id = %L$q$, pg_temp.emp(c)));
  perform pg_temp.check('followups.edit changes it',
    (select count(*) from followups where assigned_to_id = pg_temp.emp(c) and outcome_notes = 'z')::text, '1');

  a := pg_temp.mk('t_none', array['dashboard.view']);
  b := pg_temp.mk('t_create', array['tickets.create']);
  c := pg_temp.mk('t_assign', array['tickets.create','tickets.assign']);
  perform pg_temp.check('ticket without the tick blocked',
    pg_temp.as_user(a, $q$insert into tickets (ticket_type, subject, ticket_number, company_id) select 'support_query', 'x', 'T-WT1', id from companies limit 1$q$), 'blocked');
  perform pg_temp.check('ticket with tickets.create works',
    pg_temp.as_user(b, format($q$insert into tickets (ticket_type, subject, ticket_number, company_id, raised_by_user_id) values ('support_query', 'x', 'T-WT2', %L, %L)$q$, v_co, pg_temp.uid(b))), 'ok');
  perform pg_temp.check('assigning a ticket without tickets.assign is blocked',
    pg_temp.as_user(b, format($q$insert into tickets (ticket_type, subject, ticket_number, company_id, raised_by_user_id, assigned_to_id) values ('support_query', 'x', 'T-WT3', %L, %L, %L)$q$, v_co, pg_temp.uid(b), pg_temp.emp(b))), 'blocked');
  perform pg_temp.check('assigning with tickets.assign works',
    pg_temp.as_user(c, format($q$insert into tickets (ticket_type, subject, ticket_number, company_id, raised_by_user_id, assigned_to_id) values ('support_query', 'x', 'T-WT4', %L, %L, %L)$q$, v_co, pg_temp.uid(c), pg_temp.emp(c))), 'ok');

  -- ── loan-file queries, KYC, documents ─────────────────────────────────────
  select id into v_app from applications limit 1;
  if v_app is not null then
    a := pg_temp.mk('q_none', array['applications.view']);
    b := pg_temp.mk('q_create', array['queries.create']);
    c := pg_temp.mk('q_all', array['queries.create','queries.edit','queries.assign']);
    perform pg_temp.check('raise a query without queries.create blocked',
      pg_temp.try(a, format($q$insert into application_queries (application_id, query_number, source, subject) values (%L, 'QWT1', 'lender', 's')$q$, v_app)), 'blocked');
    perform pg_temp.check('raise a query with queries.create works',
      pg_temp.try(b, format($q$insert into application_queries (application_id, query_number, source, subject) values (%L, 'QWT2', 'lender', 's')$q$, v_app)), 'ok');
    perform pg_temp.check('assigning at creation needs queries.assign',
      pg_temp.try(b, format($q$insert into application_queries (application_id, query_number, source, subject, assigned_to_id) values (%L, 'QWT3', 'lender', 's', %L)$q$, v_app, pg_temp.emp(b))), 'blocked');
    perform pg_temp.check('closing a query without queries.edit blocked',
      pg_temp.try(b, $q$update application_queries set status = 'resolved', resolved_at = now() where query_number = 'QWT2'$q$), 'blocked');
    perform pg_temp.check('closing a query with queries.edit works',
      pg_temp.try(c, $q$update application_queries set status = 'resolved', resolved_at = now() where query_number = 'QWT2'$q$), 'ok');
    perform pg_temp.check('re-assigning a query needs queries.assign',
      pg_temp.try(b, format($q$update application_queries set assigned_to_id = %L where query_number = 'QWT2'$q$, pg_temp.emp(b))), 'blocked');
    perform pg_temp.check('queries.view lets a person read a query on a file outside their scope',
      (pg_temp.sees(pg_temp.mk('q_view', array['queries.view']), 'select 1 from application_queries where query_number = ''QWT2''')::int > 0)::text, 'true');
  end if;

  if v_cust is not null then
    delete from customer_kyc where customer_id = v_cust;
    insert into customer_kyc (customer_id, status) values (v_cust, 'submitted');
    a := pg_temp.mk('k_edit', array['kyc.view','kyc.edit']);
    b := pg_temp.mk('k_app', array['kyc.view','kyc.approve']);
    c := pg_temp.mk('k_rej', array['kyc.view','kyc.reject']);
    perform pg_temp.check('approving KYC without kyc.approve blocked',
      pg_temp.try(a, format($q$update customer_kyc set status = 'approved' where customer_id = %L$q$, v_cust)), 'blocked');
    perform pg_temp.check('rejecting KYC without kyc.reject blocked',
      pg_temp.try(a, format($q$update customer_kyc set status = 'rejected', rejection_reason_id = (select id from reason_codes limit 1) where customer_id = %L$q$, v_cust)), 'blocked');
    perform pg_temp.check('approving KYC with kyc.approve works',
      pg_temp.as_user(b, format($q$update customer_kyc set status = 'approved' where customer_id = %L$q$, v_cust)), 'ok');
    perform pg_temp.check('...and it really changed', (select status::text from customer_kyc where customer_id = v_cust), 'approved');
    update customer_kyc set status = 'submitted' where customer_id = v_cust;
    perform pg_temp.check('a decide-only person cannot edit the checks',
      pg_temp.as_user(b, format($q$update customer_kyc set aadhaar_last4 = '1234', status = 'approved' where customer_id = %L$q$, v_cust)), 'blocked');
    perform pg_temp.check('rejecting KYC with kyc.reject works',
      pg_temp.as_user(c, format($q$update customer_kyc set status = 'rejected', rejection_reason_id = (select id from reason_codes limit 1) where customer_id = %L$q$, v_cust)), 'ok');
  end if;

  insert into documents (company_id, document_type_id, title, bucket, object_path, file_name, mime_type, file_size_bytes, status, customer_id)
  values (v_co, (select id from document_types limit 1), 'WT doc', 'customer-documents', 'wt/x.pdf', 'x.pdf', 'application/pdf', 10, 'uploaded', v_cust)
  returning id into v_doc;
  a := pg_temp.mk('d_edit', array['documents.view','documents.edit','documents.approve']);
  b := pg_temp.mk('d_rej', array['documents.view','documents.edit','documents.reject']);
  perform pg_temp.check('rejecting a document without documents.reject blocked',
    pg_temp.try(a, format($q$update documents set status = 'rejected', rejection_reason_id = (select id from reason_codes limit 1) where id = %L$q$, v_doc)), 'blocked');
  perform pg_temp.check('approving a document without documents.reject still works',
    pg_temp.try(a, format($q$update documents set status = 'approved' where id = %L$q$, v_doc)), 'ok');
  perform pg_temp.check('rejecting with documents.reject works',
    pg_temp.try(b, format($q$update documents set status = 'rejected', rejection_reason_id = (select id from reason_codes limit 1) where id = %L$q$, v_doc)), 'ok');

  -- ── deleting needs the delete tick ─────────────────────────────────────────
  a := pg_temp.mk('x_edit', array['customers.view','customers.edit','documents.view','documents.edit','documents.delete','partners.view','partners.edit'], 'company');
  b := pg_temp.mk('x_del', array['customers.view','customers.delete','documents.view','partners.view','partners.delete'], 'company');
  insert into customers (company_id, customer_code, first_name, phone) values (v_co, 'C-WT-1', 'Delete', '9000000002') returning id into v_cust2;
  insert into customers (company_id, customer_code, first_name, phone) values (v_co, 'C-WT-2', 'Keep', '9000000003');
  if v_cust is not null then
    perform pg_temp.check('a customer editor cannot delete a customer',
      pg_temp.try(a, format($q$update customers set deleted_at = now() where id = %L$q$, v_cust2)), 'blocked');
    perform pg_temp.check('a customer deleter can delete it (through the website rules)',
      pg_temp.as_user(b, format($q$update customers set deleted_at = now() where id = %L$q$, v_cust2)), 'ok');
    perform pg_temp.check('...and the customer is now gone', (select (deleted_at is not null)::text from customers where id = v_cust2), 'true');
    perform pg_temp.check('a deleter may change nothing else (delete-only)',
      pg_temp.try(b, format($q$update customers set first_name = 'Hacked', deleted_at = now() where id = %L$q$, (select id from customers where customer_code = 'C-WT-2'))), 'blocked');
  end if;
  perform pg_temp.check('a document deleter can delete a document',
    pg_temp.try(a, format($q$update documents set deleted_at = now() where id = %L$q$, v_doc)), 'ok');

  -- ── salary is for payroll.view ─────────────────────────────────────────────
  insert into payroll_runs (company_id, period, period_start, period_end, status) values (v_co, 'WT-2026-12', '2026-12-01', '2026-12-31', 'draft');
  a := pg_temp.mk('p_hr', array['hr.view','hr.edit']);
  b := pg_temp.mk('p_view', array['payroll.view']);
  c := pg_temp.mk('p_edit', array['payroll.view','payroll.edit']);
  d := pg_temp.mk('p_apr', array['payroll.view','payroll.approve']);
  perform pg_temp.check('HR without payroll.view sees no payroll run',
    pg_temp.sees(a, 'select 1 from payroll_runs where period = ''WT-2026-12'''), '0');
  perform pg_temp.check('payroll.view sees the run',
    pg_temp.sees(b, 'select 1 from payroll_runs where period = ''WT-2026-12'''), '1');
  perform pg_temp.check('payroll.view alone cannot change the run',
    pg_temp.as_user(b, $q$update payroll_runs set status = 'processing' where period = 'WT-2026-12'$q$), 'ok');
  perform pg_temp.check('...nothing changed', (select status from payroll_runs where period = 'WT-2026-12'), 'draft');
  perform pg_temp.as_user(c, $q$update payroll_runs set status = 'processing' where period = 'WT-2026-12'$q$);
  perform pg_temp.check('payroll.edit (without hr.edit) moves it on', (select status from payroll_runs where period = 'WT-2026-12'), 'processing');
  perform pg_temp.check('payroll.edit cannot approve it', pg_temp.as_user(c, $q$update payroll_runs set status = 'approved' where period = 'WT-2026-12'$q$), 'blocked');
  perform pg_temp.check('payroll.approve can approve it', pg_temp.as_user(d, $q$update payroll_runs set status = 'approved' where period = 'WT-2026-12'$q$), 'ok');
  perform pg_temp.check('...and it really is approved', (select status from payroll_runs where period = 'WT-2026-12'), 'approved');

  -- ── leave and attendance ───────────────────────────────────────────────────
  a := pg_temp.mk('l_none', array['dashboard.view']);
  b := pg_temp.mk('l_view', array['leave.view','attendance.view']);
  insert into attendance (employee_id, attendance_date, status) values (pg_temp.emp(a), current_date, 'present');
  perform pg_temp.check('attendance.view lets a person read attendance',
    (pg_temp.sees(b, 'select 1 from attendance')::int > 0)::text, 'true');
  perform pg_temp.check('without it, a person sees only their own (none for others)',
    (pg_temp.sees(pg_temp.mk('l_none2', array['dashboard.view']), 'select 1 from attendance where employee_id <> ' || quote_literal(pg_temp.emp(pg_temp.mk('l_none3', array['dashboard.view'])))) )::text, '0');

  -- ── branches, departments, roles, integrations, master lists ───────────────
  a := pg_temp.mk('o_none', array['dashboard.view']);
  b := pg_temp.mk('o_create', array['org_units.create','departments.create','masters.configure','integrations.configure']);
  perform pg_temp.check('adding a branch without the tick blocked',
    pg_temp.as_user(a, format($q$insert into org_units (company_id, parent_id, unit_type, code, name) values (%L, %L, 'branch', 'WT-B1', 'WT Branch 1')$q$, v_co, v_unit1)), 'blocked');
  perform pg_temp.check('adding a branch with org_units.create works',
    pg_temp.as_user(b, format($q$insert into org_units (company_id, parent_id, unit_type, code, name) values (%L, %L, 'branch', 'WT-B2', 'WT Branch 2')$q$, v_co, v_unit1)), 'ok');
  perform pg_temp.check('adding a department with departments.create works',
    pg_temp.as_user(b, format($q$insert into departments (company_id, code, name) values (%L, 'WT-D2', 'WT Dept 2')$q$, v_co)), 'ok');
  perform pg_temp.check('adding a department without the tick blocked',
    pg_temp.as_user(a, format($q$insert into departments (company_id, code, name) values (%L, 'WT-D1', 'WT Dept 1')$q$, v_co)), 'blocked');
  perform pg_temp.check('masters.configure edits a master list',
    pg_temp.as_user(b, format($q$insert into lead_sources (name, code, channel_group) values ('WT source', 'WT-SRC', %L)$q$, v_cg)), 'ok');
  perform pg_temp.check('...and a person without it cannot',
    pg_temp.as_user(a, format($q$insert into lead_sources (name, code, channel_group) values ('WT source 2', 'WT-SRC2', %L)$q$, v_cg)), 'blocked');

  c := pg_temp.mk('r_admin', array['settings.configure','roles.view']);
  d := pg_temp.mk('r_create', array['settings.configure','roles.view','roles.create','roles.delete']);
  perform pg_temp.check('administrator key alone no longer creates roles',
    pg_temp.as_user(c, format($q$insert into roles (company_id, code, name, principal_type, scope_level) values (%L, 'wt_new1', 'New1', 'employee', 'self')$q$, v_co)), 'blocked');
  perform pg_temp.check('roles.create creates one',
    pg_temp.as_user(d, format($q$insert into roles (company_id, code, name, principal_type, scope_level) values (%L, 'wt_new2', 'New2', 'employee', 'self')$q$, v_co)), 'ok');
  perform pg_temp.check('roles.delete removes it',
    pg_temp.as_user(d, $q$update roles set deleted_at = now(), is_active = false where code = 'wt_new2'$q$), 'ok');
  perform pg_temp.check('...which is really gone', (select (deleted_at is not null)::text from roles where code = 'wt_new2'), 'true');

  -- ── giving roles ───────────────────────────────────────────────────────────
  a := pg_temp.mk('u_editor', array['roles.edit','roles.view']);
  perform pg_temp.check('roles.edit cannot hand out Super Admin',
    pg_temp.try(a, format($q$insert into user_roles (user_id, role_id) values (%L, (select id from roles where code = 'super_admin' limit 1))$q$, pg_temp.uid(pg_temp.mk('u_victim', array['dashboard.view'])))), 'blocked');

  -- ── invoices: create, approve, record payment are separate ────────────────
  select id into v_lender from lenders where deleted_at is null limit 1;
  if v_lender is not null then
    a := pg_temp.mk('i_create', array['invoices.view','invoices.create']);
    b := pg_temp.mk('i_approve', array['invoices.view','invoices.approve']);
    c := pg_temp.mk('i_none', array['dashboard.view']);
    perform pg_temp.check('no invoice tick -> cannot create',
      pg_temp.try(c, format($q$select create_invoice(%L, current_date, current_date + 30, current_date, current_date, 'Madhya Pradesh', false, 18, '9962', null, '[{"description":"Commission","amount":1000}]'::jsonb)$q$, v_lender)), 'blocked');
    perform pg_temp.check('invoices.create creates a draft',
      pg_temp.try(a, format($q$select create_invoice(%L, current_date, current_date + 30, current_date, current_date, 'Madhya Pradesh', false, 18, '9962', null, '[{"description":"Commission","amount":1000}]'::jsonb)$q$, v_lender)), 'ok');
    select id into v_inv from invoices where status = 'draft' order by created_at desc limit 1;
    perform pg_temp.check('invoices.create cannot approve it', pg_temp.try(a, format($q$select raise_invoice(%L)$q$, v_inv)), 'blocked');
    perform pg_temp.check('invoices.approve can approve it', pg_temp.try(b, format($q$select raise_invoice(%L)$q$, v_inv)), 'ok');
    perform pg_temp.check('invoices.view reads invoices without financials.view',
      (pg_temp.sees(a, 'select 1 from invoices')::int > 0)::text, 'true');
  end if;

  -- ── ledger ─────────────────────────────────────────────────────────────────
  a := pg_temp.mk('g_view', array['ledger.view']);
  b := pg_temp.mk('g_none', array['dashboard.view']);
  perform pg_temp.check('ledger.view reads the ledger',
    pg_temp.try(a, $q$select * from ledger_entries(current_date - 30, current_date, null, 10)$q$), 'ok');
  perform pg_temp.check('without it the ledger is closed',
    pg_temp.as_user(b, $q$select * from ledger_entries(current_date - 30, current_date, null, 10)$q$), 'blocked');

  -- ── department scope ───────────────────────────────────────────────────────
  select id into v_dept from departments order by created_at limit 1;
  select id into v_dept2 from departments where id <> v_dept order by created_at limit 1;
  a := pg_temp.mk('s_owner', array['leads.view','leads.edit'], 'self', v_dept, v_unit2);
  b := pg_temp.mk('s_dept', array['leads.view'], 'department', v_dept, v_unit1);
  c := pg_temp.mk('s_branch', array['leads.view'], 'branch', v_dept2, v_unit1);
  insert into leads (company_id, lead_number, first_name, phone, lead_source_id, assigned_to_id, org_unit_id)
  values (v_co, 'L-WT-1', 'Dept', '9000000001', v_src, pg_temp.emp(a), v_unit2) returning id into v_lead;
  perform pg_temp.check('department scope sees a colleague''s lead in another office',
    pg_temp.sees(b, format('select 1 from leads where id = %L', v_lead)), '1');
  perform pg_temp.check('branch scope does not',
    pg_temp.sees(c, format('select 1 from leads where id = %L', v_lead)), '0');

  -- ── send a notification ────────────────────────────────────────────────────
  a := pg_temp.mk('n_send', array['notifications.create']);
  b := pg_temp.mk('n_none', array['dashboard.view']);
  perform pg_temp.check('sending without the tick blocked',
    pg_temp.as_user(b, format($q$select send_notification(array[%L]::uuid[], 'Hello', 'World')$q$, pg_temp.uid(a))), 'blocked');
  perform pg_temp.check('sending with notifications.create works',
    pg_temp.as_user(a, format($q$select send_notification(array[%L]::uuid[], 'Hello', 'World')$q$, pg_temp.uid(b))), 'ok');
  perform pg_temp.check('the message arrived',
    (select count(*) from notifications where title = 'Hello' and recipient_user_id = pg_temp.uid(b))::text, '1');

  -- ── nobody loses what they had: roles with a view tick got the new ticks ──
  perform pg_temp.check('roles that could view reports kept export (reports.export)',
    (select count(*) from roles r where r.deleted_at is null and r.code not like 'wt\_%'
        and exists (select 1 from role_permissions rp join permissions p on p.id = rp.permission_id where rp.role_id = r.id and p.code = 'dashboard.view')
        and not exists (select 1 from role_permissions rp join permissions p on p.id = rp.permission_id where rp.role_id = r.id and p.code = 'reports.export'))::text, '0');
end $$;

rollback;
