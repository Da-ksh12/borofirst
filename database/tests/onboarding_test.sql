-- ═══════════════════════════════════════════════════════════════════════════
-- PARTNER ONBOARDING ENGINE TEST  (migration 0078)
--   psql -d <db> -v ON_ERROR_STOP=1 -f database/tests/onboarding_test.sql
-- Walks the whole PDF workflow for a BSM partner and a channel partner and
-- proves the controls: Admin cannot approve, a non-reviewer cannot review,
-- nobody activates before approval + signed agreement + joining, fee is OFF
-- by default, clarification round-trips, RLS isolates applicants.
-- ═══════════════════════════════════════════════════════════════════════════
set client_min_messages = notice;

create or replace function t_as(p_email text) returns void language plpgsql as $$
declare v uuid;
begin
  select auth_user_id into v from users where email = p_email;
  if v is null then raise exception 'no auth identity for %', p_email; end if;
  perform set_config('request.jwt.claim.sub', v::text, true);
end $$;

create or replace function t_expect_fail(p_sql text, p_label text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    raise notice 'PASS  %  (blocked: %)', p_label, left(sqlerrm, 90);
    return;
  end;
  raise exception 'FAIL  % — the call was NOT blocked', p_label;
end $$;

create or replace function t_user(p_email text, p_name text, p_role text, p_meta jsonb default null)
returns void language plpgsql as $$
declare v_auth uuid := gen_random_uuid(); v_uid uuid; v_company uuid; v_role uuid;
begin
  select id into v_company from companies where deleted_at is null order by created_at limit 1;
  insert into auth.users (id, email, raw_user_meta_data) values (v_auth, p_email, coalesce(p_meta, '{}'::jsonb));
  select id into v_uid from users where auth_user_id = v_auth;
  if v_uid is null then
    insert into users (auth_user_id, principal_type, full_name, email, phone, status)
    values (v_auth, 'employee', p_name, p_email, '9' || lpad((random()*999999999)::bigint::text, 9, '0'), 'active')
    returning id into v_uid;
  else
    update users set status = 'active' where id = v_uid;
  end if;
  if p_role is not null then
    select id into v_role from roles where company_id = v_company and code = p_role;
    if v_role is null then raise exception 'role % missing', p_role; end if;
    insert into user_roles (user_id, role_id) values (v_uid, v_role) on conflict do nothing;
  end if;
end $$;

do $$
declare
  v_app uuid; v_app2 uuid; v_row onboarding_applications; v_n int; v_code text;
  v_form jsonb; c record; v_stage text; v_doc uuid; v_mgr uuid; v_rsm uuid;
begin
  -- ── Fixtures ─────────────────────────────────────────────────────────────
  -- Applicants register through the real signup trigger (signup_kind marker).
  perform t_user('ob.bsm@t.test',  'Ravi Kumar',   null,
                 '{"full_name":"Ravi Kumar","signup_kind":"partner_applicant","phone":"9811111111"}');
  perform t_user('ob.cp@t.test',   'Sunita Verma', null,
                 '{"full_name":"Sunita Verma","signup_kind":"partner_applicant","phone":"9822222222"}');
  perform t_user('ob.admin@t.test','Admin User',   'system_admin');
  perform t_user('ob.ver@t.test',  'Verifier',     'verification_executive');
  perform t_user('ob.rsm@t.test',  'Regional Mgr', 'rsm');
  perform t_user('ob.bsmrev@t.test','Branch Mgr',  'bsm');
  perform t_user('ob.ho@t.test',   'Head Office',  'md');

  select count(*) into v_n from user_roles ur join roles r on r.id = ur.role_id
   where r.code = 'partner_applicant';
  if v_n < 2 then raise exception 'FAIL signup trigger did not give the applicant role (% rows)', v_n; end if;
  if exists (select 1 from customers where email in ('ob.bsm@t.test','ob.cp@t.test')) then
    raise exception 'FAIL partner applicants must NOT get a customers row';
  end if;
  raise notice 'PASS  partner applicants get the applicant role and no customer record';

  -- A real Branch Manager (role code branch_manager) is the BSM reviewer (0083).
  perform t_user('ob.bm@t.test', 'Real Branch Manager', 'branch_manager');
  perform t_as('ob.bm@t.test');
  if not onb_has_role('bsm') then
    raise exception 'FAIL a branch_manager must count as the BSM reviewer';
  end if;
  raise notice 'PASS  branch_manager is recognised as the BSM reviewer';

  -- ═══ A. BRANCH PARTNER (BSM) — the happy path ═══════════════════════════
  perform t_as('ob.bsm@t.test');
  v_app := onboarding_start('branch_partner', 'bsm');
  select * into v_row from onboarding_applications where id = v_app;
  if v_row.registration_id !~ ('^BPRL/' || to_char(now(),'YYYY') || '/001$') then
    raise exception 'FAIL registration id format: %', v_row.registration_id;
  end if;
  if v_row.higher_reviewer_role <> 'rsm' then raise exception 'FAIL BSM must route to RSM'; end if;
  raise notice 'PASS  registration ID % generated, BSM routes to RSM', v_row.registration_id;

  if onboarding_start('branch_partner', 'bsm') <> v_app then
    raise exception 'FAIL a second start must return the same open application';
  end if;

  perform t_expect_fail($q$ select onboarding_submit('$q$ || v_app || $q$') $q$,
                        'incomplete application cannot be submitted');

  v_form := jsonb_build_object(
    'full_name','Ravi Kumar','phone','9811111111','email','ob.bsm@t.test',
    'state','Madhya Pradesh','city','Indore','address_line','12 MG Road','pin_code','452001',
    'current_occupation','Loan consultant','experience_years','6','preferred_states','MP',
    'business_plan','Open a branch in Indore','branch_city','Indore','branch_state','Madhya Pradesh',
    'declaration_accepted',true,'consent_verification',true);
  perform onboarding_save_draft(v_app, v_form);
  perform onboarding_register_document(v_app,'identity_proof','id.pdf', auth.uid()::text||'/'||v_app||'/id.pdf',1000,'application/pdf');
  perform onboarding_register_document(v_app,'address_proof','addr.pdf',auth.uid()::text||'/'||v_app||'/addr.pdf',1000,'application/pdf');
  perform onboarding_register_document(v_app,'photograph','me.jpg',   auth.uid()::text||'/'||v_app||'/me.jpg',1000,'image/jpeg');

  if onboarding_submit(v_app) <> 'document_verification' then
    raise exception 'FAIL fee is configured OFF by default — submit must go straight to document verification';
  end if;
  select * into v_row from onboarding_applications where id = v_app;
  if v_row.fee_applicable or v_row.fee_status <> 'not_due' then raise exception 'FAIL fee must be Not Applicable by default'; end if;
  select count(*) into v_n from onboarding_checks where application_id = v_app;
  if v_n <> 15 then raise exception 'FAIL expected 15 seeded checks, got %', v_n; end if;
  raise notice 'PASS  submit → document_verification, fee not applicable, 15 checks seeded';

  perform t_expect_fail($q$ select onboarding_save_draft('$q$ || v_app || $q$', '{"city":"X"}') $q$,
                        'applicant cannot edit after submission');

  -- Verification: a non-verifier is refused
  perform t_as('ob.rsm@t.test');
  select id into v_doc from onboarding_checks where application_id = v_app and check_key = 'identity_address';
  perform t_expect_fail($q$ select onboarding_verify_check('$q$ || v_doc || $q$', 'verified') $q$,
                        'a non-verifier cannot record checks');

  perform t_as('ob.ver@t.test');
  for c in select id, check_key from onboarding_checks where application_id = v_app and check_group = 'document' order by sort_order loop
    perform onboarding_verify_check(c.id, 'verified', null, case when c.check_key = 'cibil_check' then '742' end);
  end loop;
  select stage into v_stage from onboarding_applications where id = v_app;
  if v_stage <> 'background_verification' then raise exception 'FAIL expected background_verification, got %', v_stage; end if;
  if (select value from onboarding_checks where application_id = v_app and check_key = 'cibil_check' and check_group='document') <> '742' then
    raise exception 'FAIL CIBIL score not stored';
  end if;
  raise notice 'PASS  document + CIBIL verification → background_verification';

  for c in select id from onboarding_checks where application_id = v_app and check_group = 'background' order by sort_order loop
    perform onboarding_verify_check(c.id, 'verified');
  end loop;
  select stage into v_stage from onboarding_applications where id = v_app;
  if v_stage <> 'higher_review' then raise exception 'FAIL expected higher_review, got %', v_stage; end if;
  raise notice 'PASS  background verification → higher_review';

  -- Higher review: wrong people are refused (BSM's reviewer is an RSM)
  perform t_as('ob.rsm@t.test');
  if not has_permission('onboarding_review', 'view') then raise exception 'FAIL an RSM must be able to open the review queue'; end if;
  if has_permission('onboarding', 'view') then raise exception 'FAIL an RSM must NOT see every application (onboarding.view)'; end if;
  raise notice 'PASS  RSM can open the review queue without blanket visibility';
  perform t_as('ob.bsmrev@t.test');
  perform t_expect_fail($q$ select onboarding_higher_review('$q$ || v_app || $q$','recommended_for_approval','ok') $q$,
                        'a BSM cannot review a BSM application (RSM required)');
  perform t_as('ob.admin@t.test');
  perform t_expect_fail($q$ select onboarding_higher_review('$q$ || v_app || $q$','recommended_for_approval','ok') $q$,
                        'Admin cannot stand in for the higher reviewer');
  perform t_as('ob.rsm@t.test');
  perform t_expect_fail($q$ select onboarding_higher_review('$q$ || v_app || $q$','recommended_for_approval','') $q$,
                        'a review decision needs remarks');
  perform onboarding_higher_review(v_app, 'recommended_for_approval', 'Strong local network');
  select stage into v_stage from onboarding_applications where id = v_app;
  if v_stage <> 'admin_review' then raise exception 'FAIL expected admin_review, got %', v_stage; end if;
  raise notice 'PASS  RSM recommendation → admin_review (recommendation did NOT activate anyone)';

  -- Admin forwards; Admin cannot approve
  perform t_as('ob.admin@t.test');
  perform onboarding_admin_review(v_app, 'forward', 'Checklist complete');
  perform t_expect_fail($q$ select onboarding_final_decision('$q$ || v_app || $q$','approved','ok','bsm','Indore',null,null,'20% of eligible revenue','v1') $q$,
                        'Admin cannot take the final decision');
  perform t_as('ob.ho@t.test');
  select id into v_mgr from users where email = 'ob.rsm@t.test';
  perform t_expect_fail($q$ select onboarding_final_decision('$q$ || v_app || $q$','approved','ok','bsm','Indore',null,'$q$ || v_mgr || $q$','','v1') $q$,
                        'approval needs the commission terms confirmed');
  perform t_expect_fail($q$ select onboarding_final_decision('$q$ || v_app || $q$','approved','ok','bsm','Indore',null,'$q$ || v_mgr || $q$','20%','v1') $q$,
                        'a branch partner cannot be approved without choosing the branch');
  perform onboarding_final_decision(v_app, 'approved', 'Approved for Indore', 'bsm', 'Indore', (select id from org_units where code = 'BR-IND'), v_mgr,
                                    '20% of eligible revenue per approved plan', 'v1.0');
  select * into v_row from onboarding_applications where id = v_app;
  if v_row.stage <> 'agreement' or v_row.decision <> 'approved' then raise exception 'FAIL expected agreement/approved'; end if;
  raise notice 'PASS  Head Office approval → agreement stage';

  -- Activation gate
  perform t_as('ob.admin@t.test');
  perform t_expect_fail($q$ select onboarding_activate('$q$ || v_app || $q$') $q$,
                        'cannot activate before the agreement is signed');
  perform onboarding_issue_agreement(v_app);
  perform t_as('ob.bsm@t.test');
  perform t_expect_fail($q$ select onboarding_sign_agreement('$q$ || v_app || $q$','Someone Else') $q$,
                        'signing requires the exact registered name');
  perform onboarding_sign_agreement(v_app, 'Ravi Kumar');
  perform t_as('ob.admin@t.test');
  perform t_expect_fail($q$ select onboarding_activate('$q$ || v_app || $q$') $q$,
                        'cannot activate before joining is complete');
  perform t_expect_fail($q$ select onboarding_complete_joining('$q$ || v_app || $q$') $q$,
                        'cannot complete joining with an incomplete checklist');
  foreach v_code in array array['agreement_confirmed','documents_confirmed','region_confirmed','policies_provided',
       'product_training','lead_registration_training','lender_coordination','commission_explained','acknowledgements_obtained'] loop
    perform onboarding_joining_item(v_app, v_code, true);
  end loop;
  perform onboarding_complete_joining(v_app);
  v_code := onboarding_activate(v_app);
  if v_code <> 'BP001' then raise exception 'FAIL expected Partner ID BP001, got %', v_code; end if;
  select * into v_row from onboarding_applications where id = v_app;
  if v_row.stage <> 'active' or v_row.partner_id is null then raise exception 'FAIL not active'; end if;
  if not exists (select 1 from user_roles ur join roles r on r.id = ur.role_id join users u on u.id = ur.user_id
                  where u.email = 'ob.bsm@t.test' and r.code = 'bsm') then
    raise exception 'FAIL operating role bsm not granted';
  end if;
  if exists (select 1 from user_roles ur join roles r on r.id = ur.role_id join users u on u.id = ur.user_id
              where u.email = 'ob.bsm@t.test' and r.code = 'partner_applicant') then
    raise exception 'FAIL applicant role must be removed on activation';
  end if;
  if (select status from partners where id = v_row.partner_id) <> 'active' then raise exception 'FAIL partner not active'; end if;
  raise notice 'PASS  activation → Partner ID %, role bsm granted, applicant role removed, partner row active', v_code;

  -- The activated BSM partner now has a seat in the hierarchy and a real org scope.
  if not exists (select 1 from employees e join users u on u.id = e.user_id
                  where u.email = 'ob.bsm@t.test' and e.employee_code = 'BP001'
                    and e.org_unit_id = (select id from org_units where code = 'BR-IND')
                    and e.employment_type = 'consultant') then
    raise exception 'FAIL activated branch partner has no employees row / branch';
  end if;
  perform t_as('ob.bsm@t.test');
  if not (select (select id from org_units where code = 'BR-IND') = any (auth_org_unit_scope())) then
    raise exception 'FAIL activated BSM partner has no org scope';
  end if;
  raise notice 'PASS  activated branch partner holds an employees seat (BP001, Indore, consultant) and a real org scope';
  -- ...and that seat is what lets an activated BSM partner raise manpower requests (HR PDF).
  if to_regprocedure('hr_request_create(uuid,text,integer,text,date,text,text,text,boolean)') is not null then
    perform hr_request_create((select id from org_units where code = 'BR-IND'), 'rm', 1, 'new_business',
                              null, 'full_time', null, 'Branch target gap');
    raise notice 'PASS  activated BSM partner can raise a manpower request for their own branch';
  end if;
  perform t_as('ob.admin@t.test');

  select count(*) into v_n from onboarding_events where application_id = v_app;
  if v_n < 25 then raise exception 'FAIL audit trail too short (%)', v_n; end if;
  raise notice 'PASS  audit trail holds % events for this application', v_n;

  -- ═══ B. CHANNEL PARTNER — clarification, fee, escalation, rejection ═════
  perform t_as('ob.admin@t.test');
  perform t_expect_fail($q$ select onboarding_set_fee_config('ca', true, null, null) $q$,
                        'a fee cannot be enabled without an amount and policy');
  perform onboarding_set_fee_config('ca', true, 500, 'Refundable if rejected at verification');

  perform t_as('ob.cp@t.test');
  v_app2 := onboarding_start('channel_partner', 'ca');
  v_form := jsonb_build_object(
    'full_name','Sunita Verma','phone','9822222222','email','ob.cp@t.test','state','MP','city','Bhopal',
    'address_line','5 New Market','service_area','Bhopal','current_occupation','Chartered Accountant',
    'expected_monthly_leads','10','declaration_accepted',true,'consent_verification',true);
  perform onboarding_save_draft(v_app2, v_form);
  perform onboarding_register_document(v_app2,'identity_proof','id.pdf', auth.uid()::text||'/'||v_app2||'/id.pdf',1000,'application/pdf');
  perform onboarding_register_document(v_app2,'address_proof','a.pdf',   auth.uid()::text||'/'||v_app2||'/a.pdf',1000,'application/pdf');
  perform onboarding_register_document(v_app2,'photograph','p.jpg',      auth.uid()::text||'/'||v_app2||'/p.jpg',1000,'image/jpeg');
  if onboarding_submit(v_app2) <> 'fee' then raise exception 'FAIL a configured fee must route through the fee step'; end if;
  raise notice 'PASS  configured fee routes the application through the Fee step';

  perform t_expect_fail($q$ select onboarding_record_fee('$q$ || v_app2 || $q$','paid') $q$,
                        'the applicant cannot mark their own fee as paid');
  perform onboarding_record_fee(v_app2, 'payment_initiated', 'upi', 'UTR123456');
  perform t_as('ob.admin@t.test');
  perform onboarding_record_fee(v_app2, 'paid', 'upi', 'UTR123456', 'RCPT-1');
  select stage into v_stage from onboarding_applications where id = v_app2;
  if v_stage <> 'document_verification' then raise exception 'FAIL fee paid must open document verification, got %', v_stage; end if;
  raise notice 'PASS  applicant initiates, Admin confirms payment → document_verification';

  -- Verifier rejects a document → clarification round trip
  perform t_as('ob.ver@t.test');
  select id into v_doc from onboarding_checks where application_id = v_app2 and check_key = 'identity_address';
  perform t_expect_fail($q$ select onboarding_verify_check('$q$ || v_doc || $q$','rejected') $q$,
                        'a rejection must carry remarks');
  perform onboarding_verify_check(v_doc, 'resubmission_required', 'ID photo is blurred');
  select * into v_row from onboarding_applications where id = v_app2;
  if not v_row.clarification_requested then raise exception 'FAIL expected the applicant to be asked for clarification'; end if;
  perform t_as('ob.cp@t.test');
  perform onboarding_save_draft(v_app2, '{"address_line":"5 New Market, Bhopal"}');
  perform onboarding_resubmit(v_app2);
  select * into v_row from onboarding_applications where id = v_app2;
  if v_row.clarification_requested then raise exception 'FAIL clarification not cleared by resubmit'; end if;
  perform t_as('ob.ver@t.test');
  for c in select id from onboarding_checks where application_id = v_app2 and check_group = 'document' and status <> 'verified' loop
    perform onboarding_verify_check(c.id, 'verified');
  end loop;
  for c in select id, check_key from onboarding_checks where application_id = v_app2 and check_group = 'background' loop
    perform onboarding_verify_check(c.id, case when c.check_key = 'risk_fraud' then 'unsuccessful' else 'verified' end,
                                    case when c.check_key = 'risk_fraud' then 'Adverse media report found' end);
  end loop;
  select * into v_row from onboarding_applications where id = v_app2;
  if v_row.stage <> 'higher_review' or not v_row.has_adverse_finding then
    raise exception 'FAIL expected higher_review with adverse finding flagged (%/%)', v_row.stage, v_row.has_adverse_finding;
  end if;
  raise notice 'PASS  clarification round-trip works; adverse finding is flagged for the reviewers';

  -- Channel partners route to a BSM; the BSM may escalate to RSM → NSM → HO
  if v_row.higher_reviewer_role <> 'bsm' then raise exception 'FAIL channel partner must route to BSM'; end if;
  perform t_as('ob.bsmrev@t.test');
  perform onboarding_higher_review(v_app2, 'escalate', 'High-risk case, needs RSM view');
  if (select higher_reviewer_role from onboarding_applications where id = v_app2) <> 'rsm' then raise exception 'FAIL escalate bsm→rsm'; end if;
  perform t_as('ob.rsm@t.test');
  perform onboarding_higher_review(v_app2, 'recommended_for_rejection', 'Adverse finding is material');
  perform t_as('ob.admin@t.test');
  perform onboarding_admin_review(v_app2, 'forward', 'Forwarded with the recommendation');
  perform t_as('ob.ho@t.test');
  perform onboarding_final_decision(v_app2, 'rejected', 'Adverse finding');
  select * into v_row from onboarding_applications where id = v_app2;
  if v_row.stage <> 'rejected' or v_row.decision <> 'rejected' then raise exception 'FAIL rejection not recorded'; end if;
  perform t_as('ob.admin@t.test');
  perform t_expect_fail($q$ select onboarding_activate('$q$ || v_app2 || $q$') $q$, 'a rejected applicant cannot be activated');
  raise notice 'PASS  escalation bsm→rsm, rejection recorded, activation refused';

  -- ═══ C. ROW LEVEL SECURITY ══════════════════════════════════════════════
  perform t_as('ob.cp@t.test');
  set local role authenticated;
  select count(*) into v_n from onboarding_applications;
  if v_n <> 1 then raise exception 'FAIL applicant should see only their own application, sees %', v_n; end if;
  select count(*) into v_n from onboarding_applications where id = v_app;
  if v_n <> 0 then raise exception 'FAIL applicant can see someone else''s application'; end if;
  reset role;
  perform t_as('ob.admin@t.test');
  set local role authenticated;
  select count(*) into v_n from onboarding_applications;
  if v_n <> 2 then raise exception 'FAIL Admin should see both applications, sees %', v_n; end if;
  reset role;
  perform t_as('ob.rsm@t.test');
  set local role authenticated;
  select count(*) into v_n from onboarding_applications;
  if v_n < 1 then raise exception 'FAIL a reviewer who acted on an application must still see it'; end if;
  reset role;
  raise notice 'PASS  RLS: applicants see only their own, Admin sees all, reviewers see what they touched';

  -- direct writes are impossible for clients
  perform t_as('ob.cp@t.test');
  set local role authenticated;
  begin
    update onboarding_applications set stage = 'active' where id = v_app2;
    get diagnostics v_n = row_count;
    if v_n > 0 then raise exception 'FAIL client updated a row directly'; end if;
  exception when insufficient_privilege then null;
  end;
  reset role;
  raise notice 'PASS  clients cannot write onboarding tables directly';

  raise notice 'ONBOARDING TEST COMPLETE';
end
$$;
