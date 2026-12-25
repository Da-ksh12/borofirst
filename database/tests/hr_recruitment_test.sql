-- ═══════════════════════════════════════════════════════════════════════════
-- HR RECRUITMENT ENGINE TEST  (migration 0079, needs 0078 for its helpers)
--   psql -d <db> -v ON_ERROR_STOP=1 -f database/tests/hr_recruitment_test.sql
-- Walks: BSM request → RSM → NSM → Head Office → candidate → interview →
-- selection chain → verification → offer → joining → activation, and proves the
-- controls (no unapproved vacancy, no BSM approval, no offer before
-- verification, no activation before joining, scope isolation, sensitive data).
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
  begin execute p_sql;
  exception when others then
    raise notice 'PASS  %  (blocked: %)', p_label, left(sqlerrm, 90);
    return;
  end;
  raise exception 'FAIL  % — the call was NOT blocked', p_label;
end $$;

create or replace function t_emp(p_email text, p_name text, p_role text, p_org_code text)
returns uuid language plpgsql as $$
declare v_auth uuid := gen_random_uuid(); v_uid uuid; v_company uuid; v_role uuid; v_org uuid; v_dept uuid; v_des uuid;
begin
  select id into v_company from companies where deleted_at is null order by created_at limit 1;
  insert into auth.users (id, email, raw_user_meta_data) values (v_auth, p_email, '{}'::jsonb);
  insert into users (auth_user_id, principal_type, full_name, email, phone, status)
  values (v_auth, 'employee', p_name, p_email, '9' || lpad((random()*999999999)::bigint::text, 9, '0'), 'active')
  returning id into v_uid;
  select id into v_role from roles where company_id = v_company and code = p_role;
  if v_role is null then raise exception 'role % missing', p_role; end if;
  insert into user_roles (user_id, role_id) values (v_uid, v_role);
  select id into v_org from org_units where company_id = v_company and code = p_org_code;
  select id into v_dept from departments where company_id = v_company order by created_at limit 1;
  select id into v_des from designations where company_id = v_company order by created_at limit 1;
  insert into employees (user_id, company_id, employee_code, department_id, designation_id, org_unit_id, joined_on)
  values (v_uid, v_company, 'T-' || substr(md5(p_email), 1, 6), v_dept, v_des, v_org, current_date);
  return v_uid;
end $$;

do $$
declare
  e employees;
  v_ind uuid; v_bpl uuid; v_req uuid; v_req2 uuid; v_req3 uuid; v_cand uuid; v_cand2 uuid; v_int uuid; v_n int; v_to text;
  r hr_manpower_requests; c hr_candidates; v_prep jsonb; v_hruser uuid; v_code text; v_item text; v_res record;
begin
  select id into v_ind from org_units where code = 'BR-IND';
  select id into v_bpl from org_units where code = 'BR-BPL';
  if v_ind is null or v_bpl is null then raise exception 'seed org units missing'; end if;

  perform t_emp('hr.bsm@t.test',   'Branch Indore',  'branch_manager', 'BR-IND');
  perform t_emp('hr.bsm2@t.test',  'Branch Bhopal',  'branch_manager', 'BR-BPL');
  perform t_emp('hr.rsm@t.test',   'Region MP',      'rsm',            'R-MP');
  perform t_emp('hr.rsm2@t.test',  'Other Region',   'rsm',            'BR-BPL');
  perform t_emp('hr.nsm@t.test',   'National',       'nsm',            'HO');
  perform t_emp('hr.md@t.test',    'MD',             'md',             'HO');
  v_hruser := t_emp('hr.hr@t.test','HR Manager',     'hr_manager',     'HO');
  perform t_emp('hr.sysadmin@t.test','Sys Admin',    'system_admin',   'HO');
  perform t_emp('hr.rm@t.test',    'Some RM',        'rm',             'BR-IND');

  -- ═══ A. MANPOWER REQUEST ════════════════════════════════════════════════
  perform t_as('hr.rm@t.test');
  perform t_expect_fail($q$ select hr_request_create('$q$ || v_ind || $q$','rm',1,'workload',null,'full_time','25k','need') $q$,
                        'an RM cannot raise a manpower request');
  perform t_as('hr.bsm@t.test');
  perform t_expect_fail($q$ select hr_request_create('$q$ || v_bpl || $q$','rm',1,'workload',null,'full_time','25k','need') $q$,
                        'a BSM cannot raise a request for another branch');
  perform t_expect_fail($q$ select hr_request_create('$q$ || v_ind || $q$','rm',1,'workload',null,'full_time','25k','') $q$,
                        'a request needs a business justification');
  v_req := hr_request_create(v_ind, 'rm', 2, 'new_business', current_date + 30, 'full_time', '₹25,000 + incentive', 'Branch target gap');
  select * into r from hr_manpower_requests where id = v_req;
  if r.status <> 'under_rsm_review' or r.request_code !~ '^MPR/[0-9]{4}/0001$' then raise exception 'FAIL request state % %', r.status, r.request_code; end if;
  raise notice 'PASS  BSM raises request % → under_rsm_review', r.request_code;

  perform t_expect_fail($q$ select hr_request_decide('$q$ || v_req || $q$','approve','ok') $q$, 'a BSM cannot approve their own request');
  perform t_expect_fail($q$ select hr_candidate_create('$q$ || v_req || $q$','Asha Rao','9811000001',null,'referral') $q$,
                        'no unapproved vacancy, no hiring (candidate before approval)');

  perform t_as('hr.rsm2@t.test');
  perform t_expect_fail($q$ select hr_request_decide('$q$ || v_req || $q$','recommend','ok') $q$, 'an RSM outside the branch''s region cannot review');
  perform t_as('hr.rsm@t.test');
  perform t_expect_fail($q$ select hr_request_decide('$q$ || v_req || $q$','recommend','') $q$, 'every decision needs remarks');
  perform t_expect_fail($q$ select hr_request_decide('$q$ || v_req || $q$','approve','ok') $q$, 'an RSM cannot approve (only recommend)');
  if hr_request_decide(v_req, 'recommend', 'Branch performing well') <> 'under_nsm_review' then raise exception 'FAIL rsm→nsm'; end if;
  perform t_as('hr.nsm@t.test');
  if hr_request_decide(v_req, 'recommend', 'Fits regional plan') <> 'pending_head_office' then raise exception 'FAIL nsm→ho'; end if;
  perform t_as('hr.sysadmin@t.test');
  perform t_expect_fail($q$ select hr_request_decide('$q$ || v_req || $q$','approve','ok') $q$, 'Admin cannot stand in for Head Office');
  perform t_as('hr.md@t.test');
  perform t_expect_fail($q$ select hr_request_decide('$q$ || v_req || $q$','approve','ok',5) $q$, 'approved headcount cannot exceed the request');
  if hr_request_decide(v_req, 'approve', 'Authorised for one RM', 1, '₹24,000 + incentive', current_date + 60) <> 'approved' then raise exception 'FAIL approve'; end if;
  select * into r from hr_manpower_requests where id = v_req;
  if r.approved_headcount <> 1 or r.approved_compensation <> '₹24,000 + incentive' then raise exception 'FAIL HO decision not recorded'; end if;
  raise notice 'PASS  RSM → NSM → Head Office chain; HO approved 1 of 2 with its own compensation';

  -- a second, unapproved request shows the vacancy rule on its own
  perform t_as('hr.bsm@t.test');
  v_req2 := hr_request_create(v_ind, 'telecaller', 1, 'replacement', null, 'full_time', null, 'Replacement');
  perform t_expect_fail($q$ select hr_candidate_create('$q$ || v_req2 || $q$','Asha Rao','9811000001',null,'referral') $q$,
                        'candidates need an APPROVED vacancy (second request still pending)');
  perform hr_request_cancel(v_req2, 'Not needed now');

  -- ═══ B. CANDIDATE PIPELINE ═════════════════════════════════════════════
  perform t_expect_fail($q$ select hr_candidate_create('$q$ || v_req || $q$','','9811000001',null,'referral') $q$, 'candidate needs a name');
  perform t_expect_fail($q$ select hr_candidate_create('$q$ || v_req || $q$','Asha Rao','12345',null,'referral') $q$, 'candidate needs a valid mobile');
  v_cand := hr_candidate_create(v_req, 'Asha Rao', '9811000001', 'asha@t.test', 'referral', '{"experience":"3 yrs"}'::jsonb);
  perform t_expect_fail($q$ select hr_candidate_create('$q$ || v_req || $q$','Asha Again','9811000001',null,'x') $q$, 'the same mobile cannot be registered twice for one vacancy');
  perform t_expect_fail($q$ select hr_candidate_update('$q$ || v_cand || $q$','{}','{"bank":"x"}') $q$, 'a BSM cannot record bank / family details');
  perform t_expect_fail($q$ select hr_candidate_screen('$q$ || v_cand || $q$','proceed') $q$, 'a BSM cannot screen (HR does)');

  perform t_as('hr.hr@t.test');
  perform hr_candidate_update(v_cand,
    '{"dob":"1998-04-02","gender":"Female","marital_status":"Single","emergency_person":"Parent","emergency_phone":"98110 00002","current_address":"12 MG Road","current_city":"Indore","pan":"abcde1234f"}',
    '{"bank_account":"123456789","bank_holder":"Asha Rao","bank_name":"HDFC Bank","bank_ifsc":"hdfc0001234","bank_type":"Savings","nominee":"Parent"}'::jsonb);
  perform hr_candidate_screen(v_cand, 'proceed', 'Good profile');
  perform t_expect_fail($q$ select hr_interview_schedule('$q$ || v_cand || $q$', null, 'branch') $q$, 'interview needs a date');
  v_int := hr_interview_schedule(v_cand, now() + interval '2 day', 'branch', (select id from users where email = 'hr.bsm@t.test'));
  perform t_as('hr.rm@t.test');
  perform t_expect_fail($q$ select hr_interview_record('$q$ || v_int || $q$',4,'ok','','select') $q$, 'only an assigned interviewer / manager can record an interview');
  perform t_as('hr.bsm@t.test');
  perform t_expect_fail($q$ select hr_interview_record('$q$ || v_int || $q$',9,'ok','','select') $q$, 'rating must be 1–5');
  perform t_expect_fail($q$ select hr_interview_record('$q$ || v_int || $q$',4,'','','select') $q$, 'feedback is required');
  perform hr_interview_record(v_int, 4, 'Strong communication, knows loan products', 'None', 'select');
  perform t_expect_fail($q$ select hr_selection_recommend('$q$ || v_cand || $q$','good') $q$, 'cannot recommend before shortlisting');
  perform hr_candidate_shortlist(v_cand, 'shortlist', 'Best of three');
  perform hr_selection_recommend(v_cand, 'Recommend — fits RM role', '₹24,000 + incentive');
  raise notice 'PASS  candidate registered, screened, interviewed, shortlisted, recommended by the BSM';

  -- selection chain: RSM → NSM → HO
  perform t_as('hr.bsm@t.test');
  perform t_expect_fail($q$ select hr_selection_decide('$q$ || v_cand || $q$','approve','ok') $q$, 'a BSM cannot approve a selection');
  perform t_as('hr.rsm2@t.test');
  perform t_expect_fail($q$ select hr_selection_decide('$q$ || v_cand || $q$','recommend','ok') $q$, 'an out-of-region RSM cannot review the selection');
  perform t_as('hr.rsm@t.test');
  if hr_selection_decide(v_cand, 'recommend', 'Agree') <> 'selection_nsm' then raise exception 'FAIL sel rsm'; end if;
  perform t_as('hr.nsm@t.test');
  if hr_selection_decide(v_cand, 'recommend', 'Agree') <> 'selection_head_office' then raise exception 'FAIL sel nsm'; end if;
  perform t_as('hr.hr@t.test');
  perform t_expect_fail($q$ select hr_selection_decide('$q$ || v_cand || $q$','approve','ok') $q$, 'HR cannot approve; Head Office confirms candidate and pay');
  perform t_as('hr.md@t.test');
  if hr_selection_decide(v_cand, 'approve', 'Approved at ₹24,000 + incentive', null, current_date + 10) <> 'verification' then raise exception 'FAIL sel ho'; end if;
  raise notice 'PASS  selection: BSM recommends → RSM → NSM → Head Office confirms candidate and compensation';

  -- verification → offer
  perform t_as('hr.hr@t.test');
  perform t_expect_fail($q$ select hr_offer_issue('$q$ || v_cand || $q$') $q$, 'no offer before verification is complete');
  perform t_expect_fail($q$ select hr_verify_item('$q$ || v_cand || $q$','identity_address','unsuccessful') $q$, 'an unsuccessful check needs remarks');
  foreach v_item in array array['identity_address','qualification_experience','reference_checks','declarations_conflict','banking_details'] loop
    perform hr_verify_item(v_cand, v_item, 'verified');
  end loop;
  select * into c from hr_candidates where id = v_cand;
  if c.status <> 'offer_pending' then raise exception 'FAIL expected offer_pending, got %', c.status; end if;
  perform t_as('hr.bsm@t.test');
  perform t_expect_fail($q$ select hr_offer_issue('$q$ || v_cand || $q$') $q$, 'a BSM cannot issue an offer');
  perform t_as('hr.hr@t.test');
  perform hr_offer_issue(v_cand);
  perform hr_offer_respond(v_cand, 'accepted', current_date + 5, 'Accepted by phone and email');
  perform t_expect_fail($q$ select hr_activate_prepare('$q$ || v_cand || $q$') $q$, 'cannot activate before joining is complete');
  perform t_as('hr.sysadmin@t.test');
  perform t_expect_fail($q$ select hr_activate_prepare('$q$ || v_cand || $q$') $q$, 'Admin cannot activate before joining is complete');
  perform t_as('hr.hr@t.test');
  perform t_expect_fail($q$ select hr_joining_complete('$q$ || v_cand || $q$') $q$, 'incomplete joining checklist blocks completion');
  foreach v_item in array array['offer_acceptance','joining_date','documents_collected','payroll_setup','reporting_manager',
      'policy_acknowledgements','system_access_planned','product_training','targets_explained'] loop
    perform hr_joining_item(v_cand, v_item, true);
  end loop;
  perform hr_joining_complete(v_cand);
  raise notice 'PASS  verification → offer → acceptance → joining complete (each gate enforced)';

  -- activation (two-step)
  perform t_expect_fail($q$ select hr_activate_prepare('$q$ || v_cand || $q$') $q$, 'HR alone cannot activate (Admin / assign permission needed)');
  perform t_as('hr.sysadmin@t.test');
  v_prep := hr_activate_prepare(v_cand);
  if v_prep->>'employee_code' <> 'BE501' then raise exception 'FAIL expected BE501, got %', v_prep->>'employee_code'; end if;
  perform t_expect_fail($q$ select hr_activate_complete('$q$ || v_cand || $q$','nobody@t.test') $q$, 'activation needs the login to exist');
  -- simulate admin-create-user: identity + users + employees row with the reserved code
  perform t_emp('asha@t.test', 'Asha Rao', 'rm', 'BR-IND');
  update employees set employee_code = 'BE501' where user_id = (select id from users where email = 'asha@t.test');
  v_code := hr_activate_complete(v_cand, 'asha@t.test');
  select * into c from hr_candidates where id = v_cand;
  select * into r from hr_manpower_requests where id = v_req;
  if c.status <> 'active' or v_code <> 'BE501' or c.user_id is null then raise exception 'FAIL not active'; end if;
  if r.positions_filled <> 1 or r.status <> 'filled' then raise exception 'FAIL vacancy not closed (% / %)', r.positions_filled, r.status; end if;
  raise notice 'PASS  activation → Employee ID BE501, login linked, vacancy filled and closed';
  -- 0084: activation carries the application form into the employee record and creates the salary account
  select * into e from employees where employee_code = v_code;
  if e.date_of_birth is distinct from date '1998-04-02' or e.gender is distinct from 'female'::gender_type
     or e.pan is distinct from 'ABCDE1234F' or e.emergency_contact_phone is distinct from '9811000002'
     or e.current_address is null or e.personal_email is distinct from 'asha@t.test' then
    raise exception 'FAIL candidate details were not copied to the employee record: %', row_to_json(e);
  end if;
  if not exists (select 1 from employee_bank_accounts b where b.employee_id = e.id and b.ifsc_code = 'HDFC0001234'
                    and b.account_number = '123456789' and b.is_primary) then
    raise exception 'FAIL salary account was not created from the candidate banking details';
  end if;
  raise notice 'PASS  activation copied personal details, PAN, addresses and the salary account into the employee record';

  perform t_as('hr.bsm@t.test');
  perform t_expect_fail($q$ select hr_candidate_create('$q$ || v_req || $q$','Late Joiner','9811000009',null,'x') $q$, 'a filled vacancy accepts no more candidates');
  perform hr_probation_review(v_cand, 'confirmed', 'Meeting targets');
  raise notice 'PASS  filled vacancy refuses new candidates; manager records probation review';

  -- ═══ C. VACANCY SURVIVES A FAILED CANDIDATE ═════════════════════════════
  perform t_as('hr.bsm2@t.test');
  v_req3 := hr_request_create(v_bpl, 'field_staff', 1, 'expansion', null, 'full_time', null, 'New market');
  perform t_as('hr.rsm2@t.test'); perform hr_request_decide(v_req3, 'recommend', 'ok');
  perform t_as('hr.nsm@t.test');  perform hr_request_decide(v_req3, 'recommend', 'ok');
  perform t_as('hr.md@t.test');   perform hr_request_decide(v_req3, 'approve', 'ok', null, '₹18,000');
  perform t_as('hr.bsm2@t.test');
  v_cand2 := hr_candidate_create(v_req3, 'Ravi Declines', '9811000002', null, 'walk-in');
  perform t_as('hr.hr@t.test');
  perform hr_candidate_close(v_cand2, 'Failed reference check', 'rejected');
  if not hr_vacancy_open(v_req3) then raise exception 'FAIL vacancy should remain open after a failed candidate'; end if;
  perform t_as('hr.bsm2@t.test');
  perform hr_candidate_create(v_req3, 'Second Try', '9811000003', null, 'walk-in');
  raise notice 'PASS  a failed candidate frees the vacancy without repeating manpower approval';

  -- ═══ D. RLS & SENSITIVE DATA ════════════════════════════════════════════
  perform t_as('hr.bsm2@t.test');
  set local role authenticated;
  select count(*) into v_n from hr_manpower_requests where id = v_req;
  if v_n <> 0 then raise exception 'FAIL Bhopal BSM can see Indore''s request'; end if;
  select count(*) into v_n from hr_manpower_requests where id = v_req3;
  if v_n <> 1 then raise exception 'FAIL BSM cannot see own branch''s request'; end if;
  select count(*) into v_n from hr_candidate_sensitive;
  if v_n <> 0 then raise exception 'FAIL a BSM can read bank / family details'; end if;
  reset role;
  perform t_as('hr.hr@t.test');
  set local role authenticated;
  select count(*) into v_n from hr_manpower_requests;
  if v_n < 3 then raise exception 'FAIL HR should see all requests, sees %', v_n; end if;
  select count(*) into v_n from hr_candidate_sensitive;
  if v_n <> 1 then raise exception 'FAIL HR should read the sensitive record, sees %', v_n; end if;
  reset role;
  perform t_as('hr.rsm@t.test');
  set local role authenticated;
  select count(*) into v_n from hr_manpower_requests;
  if v_n <> 3 then raise exception 'FAIL the regional RSM should see both branches'' requests (sees %)', v_n; end if;
  reset role;
  perform t_as('hr.rsm2@t.test');
  set local role authenticated;
  select count(*) into v_n from hr_manpower_requests;
  if v_n <> 1 then raise exception 'FAIL an RSM whose scope is only Bhopal should see just that branch (sees %)', v_n; end if;
  select count(*) into v_n from hr_manpower_requests where id = v_req;
  if v_n <> 0 then raise exception 'FAIL out-of-scope RSM can see Indore request'; end if;
  reset role;
  raise notice 'PASS  RLS: branch isolation, regional reviewer scope, HR-only sensitive details';

  select count(*) into v_n from hr_events where entity_id = v_cand;
  if v_n < 20 then raise exception 'FAIL audit trail too short (%)', v_n; end if;
  raise notice 'PASS  audit trail holds % events for the hired candidate', v_n;

  -- helper functions are NOT callable by clients
  perform t_as('hr.bsm@t.test');
  set local role authenticated;
  begin
    perform hr_log('candidate', v_cand, 'forged', null, null, 'x');
    reset role; raise exception 'FAIL hr_log is callable by clients';
  exception when insufficient_privilege then reset role; raise notice 'PASS  internal helpers (hr_log) are not callable by clients';
  end;
  set local role authenticated;
  begin
    perform onb_notify((select id from users where email = 'hr.hr@t.test'), 'spam', 'spam', '/', null);
    reset role; raise exception 'FAIL onb_notify is callable by clients';
  exception when insufficient_privilege then reset role; raise notice 'PASS  internal helpers (onb_notify) are not callable by clients';
  end;

  raise notice 'HR RECRUITMENT TEST COMPLETE';
end
$$;
