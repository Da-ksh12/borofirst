-- ═══════════════════════════════════════════════════════════════════════════
-- LOAN PROCESSING TEST SUITE — Phase 08
--   psql -d <db> -v ON_ERROR_STOP=1 -f database/tests/loan_processing_test.sql
-- Any failed assertion raises and aborts.
-- ═══════════════════════════════════════════════════════════════════════════

set client_min_messages = notice;

-- Link seeded users to auth identities.
do $$
declare u record; v_auth uuid;
begin
  for u in select id, email from users where email like '%@borofirst.test' and auth_user_id is null
  loop
    v_auth := gen_random_uuid();
    insert into auth.users (id, email) values (v_auth, u.email) on conflict do nothing;
    update users set auth_user_id = v_auth where id = u.id;
  end loop;
end
$$;

create or replace function t_as(p_email text) returns void language plpgsql as $$
declare v uuid;
begin
  select auth_user_id into v from users where email = p_email;
  perform set_config('request.jwt.claim.sub', v::text, true);
  perform set_config('app.current_user_id',
    (select id::text from users where email = p_email), true);
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- FIXTURES
-- ═══════════════════════════════════════════════════════════════════════════
-- Phase 07 (CRM / application intake) does not exist, so nothing in the system
-- creates applications yet. The suite builds its own — testing the Credit and
-- Banking engines does not require the intake module.

create or replace function t_new_application(
  p_label     text,
  p_amount    numeric default 5000000,
  p_secured   boolean default false,
  p_property_value numeric default null
)
returns uuid
language plpgsql
as $$
declare
  v_company uuid; v_branch uuid; v_cust uuid; v_prod uuid; v_cat uuid; v_app uuid;
  v_rm uuid;
begin
  select id into v_company from companies where deleted_at is null order by created_at limit 1;
  select id into v_branch  from org_units where code='BR-IND';
  select id into v_cust    from customers order by created_at limit 1;
  select e.id into v_rm from employees e join users u on u.id=e.user_id
   where u.email='rm1@borofirst.test';

  insert into product_categories (code, name, is_secured, requires_property)
  values (case when p_secured then 'T_SEC' else 'T_UNSEC' end,
          case when p_secured then 'Test Secured' else 'Test Unsecured' end,
          p_secured, p_secured)
  on conflict (code) do nothing;
  select id into v_cat from product_categories
   where code = case when p_secured then 'T_SEC' else 'T_UNSEC' end;

  -- products.code is guarded by a PARTIAL unique index
  -- (where deleted_at is null), which ON CONFLICT (code) cannot target
  -- without repeating the predicate. An existence check is clearer.
  -- products_approval_consistency requires approver AND timestamp whenever
  -- is_approved is true, so all three are supplied together.
  insert into products (category_id, code, name, requires_legal_review,
                        requires_technical_review, requires_property,
                        is_approved, approved_by, approved_at)
  select v_cat, case when p_secured then 'T-SEC-01' else 'T-UNSEC-01' end,
         case when p_secured then 'Test Secured Loan' else 'Test Unsecured Loan' end,
         p_secured, p_secured, p_secured,
         true,
         (select id from users where email='superadmin@borofirst.test'),
         now()
  where not exists (
    select 1 from products
    where code = case when p_secured then 'T-SEC-01' else 'T-UNSEC-01' end
      and deleted_at is null);
  select id into v_prod from products
   where code = case when p_secured then 'T-SEC-01' else 'T-UNSEC-01' end;

  update products p set workflow_definition_id = (
      select id from workflow_definitions where code='LOAN_APPLICATION' and is_current limit 1)
   where p.id = v_prod and p.workflow_definition_id is null;

  insert into applications (
    company_id, application_number, customer_id, product_id,
    requested_amount, property_value, requested_tenure_months,
    org_unit_id, assigned_to_id, stage
  ) values (
    v_company, 'T-' || p_label || '-' || substr(gen_random_uuid()::text, 1, 6),
    v_cust, v_prod, p_amount, p_property_value, 240,
    v_branch, v_rm, 'draft'
  )
  returning id into v_app;

  return v_app;
end;
$$;

-- Drive an application to a target stage through the workflow.
create or replace function t_drive_to(p_app uuid, p_target text)
returns void
language plpgsql
as $$
declare
  v_inst uuid;
  v_path text[];
  s text;
begin
  select id into v_inst from workflow_instances
   where entity_type='application' and entity_id=p_app and status='active';

  v_path := case p_target
    when 'credit_review' then array['customer_registered','documents_pending',
                                    'documents_received','credit_review']
    when 'login_ready'   then array['customer_registered','documents_pending',
                                    'documents_received','credit_review',
                                    'credit_approved','operations_review','login_ready']
    else array[]::text[] end;

  foreach s in array v_path loop
    perform advance_workflow(v_inst, s, 'forward', 'test drive');
  end loop;
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- L1 — Workflow starts and routes to a department queue
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare v_app uuid; v_inst uuid; v_state jsonb; v_dept uuid;
begin
  perform t_as('superadmin@borofirst.test');
  v_app := t_new_application('L1');

  v_inst := start_application_workflow(v_app);
  if v_inst is null then raise exception 'FAIL L1: no workflow instance'; end if;

  v_state := current_workflow_state('application', v_app);
  if v_state ->> 'stage_code' <> 'draft' then
    raise exception 'FAIL L1: expected draft, got %', v_state ->> 'stage_code';
  end if;

  -- Context must carry the conditional-routing flags.
  if (v_state -> 'context' ->> 'requires_property_review')::boolean is not false then
    raise exception 'FAIL L1: unsecured product flagged for property review';
  end if;

  perform t_drive_to(v_app, 'credit_review');

  -- Routing trigger should have parked the file on the Credit queue.
  select assigned_to_department_id into v_dept
  from assignments where entity_type='application' and entity_id=v_app and released_at is null;

  if v_dept is distinct from (select id from departments where code='CREDIT') then
    raise exception 'FAIL L1: not routed to Credit (dept=%)', v_dept;
  end if;

  raise notice 'PASS L1  workflow started, conditional context set, auto-routed to Credit';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- L2 — FOIR / LTV / EMI arithmetic (Ref: Phase 5 §7, §8)
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare v numeric;
begin
  -- FOIR = (existing + proposed) / net income * 100
  v := compute_foir(100000, 15000, 35000);
  if v <> 50.0000 then raise exception 'FAIL L2: FOIR expected 50, got %', v; end if;

  -- Guard against divide-by-zero
  if compute_foir(0, 1000, 1000) is not null then
    raise exception 'FAIL L2: zero income should yield null FOIR';
  end if;

  -- LTV = loan / property value * 100
  v := compute_ltv(4000000, 5000000);
  if v <> 80.0000 then raise exception 'FAIL L2: LTV expected 80, got %', v; end if;

  -- EMI: 50L @ 8.5% for 240 months is ~43,391
  v := compute_emi(5000000, 8.5, 240);
  if v < 43000 or v > 43800 then
    raise exception 'FAIL L2: EMI out of expected band, got %', v;
  end if;

  -- Zero-interest must not divide by zero
  v := compute_emi(120000, 0, 12);
  if v <> 10000 then raise exception 'FAIL L2: zero-rate EMI expected 10000, got %', v; end if;

  raise notice 'PASS L2  FOIR/LTV/EMI arithmetic correct, edge cases guarded';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- L3 — Credit approval advances the workflow
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare v_app uuid; v_assess uuid; v_res jsonb; v_ca credit_assessments%rowtype;
begin
  perform t_as('superadmin@borofirst.test');
  v_app := t_new_application('L3', 5000000);
  perform start_application_workflow(v_app);
  perform t_drive_to(v_app, 'credit_review');

  perform t_as('credit.mgr@borofirst.test');

  v_assess := submit_credit_assessment(
    p_application_id => v_app,
    p_risk_grade     => 'B',
    p_decision       => 'recommended',
    p_interest_rate  => 8.5,
    p_tenure_months  => 240,
    p_eligible_amount=> 4500000,
    p_decision_notes => 'Profile within policy');

  select * into v_ca from credit_assessments where id = v_assess;
  if not v_ca.is_current then raise exception 'FAIL L3: assessment not current'; end if;
  if v_ca.version <> 1 then raise exception 'FAIL L3: version should be 1'; end if;
  if v_ca.proposed_emi is null then raise exception 'FAIL L3: EMI not derived'; end if;

  v_res := record_credit_decision(v_app, 'recommended', 'Approved at level 1');

  if (current_workflow_state('application', v_app) ->> 'stage_code') <> 'credit_approved' then
    raise exception 'FAIL L3: workflow did not advance to credit_approved';
  end if;
  if (select approval_status from credit_assessments where id=v_assess) <> 'approved' then
    raise exception 'FAIL L3: assessment not marked approved';
  end if;
  if (select stage from applications where id=v_app) <> 'credit_approved' then
    raise exception 'FAIL L3: applications.stage not synced by the engine';
  end if;

  raise notice 'PASS L3  credit approval: assessment versioned, workflow advanced, stage synced';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- L4 — Credit rejection is terminal and reasoned
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare v_app uuid;
begin
  perform t_as('superadmin@borofirst.test');
  v_app := t_new_application('L4');
  perform start_application_workflow(v_app);
  perform t_drive_to(v_app, 'credit_review');

  perform t_as('credit.mgr@borofirst.test');
  perform submit_credit_assessment(v_app, 'E', 'declined', null, null, null, null, null, null,
                                   'FOIR far above policy');
  perform record_credit_decision(v_app, 'declined', 'FOIR 78% against policy cap',
                                 'HIGH_FOIR');

  if (select stage from applications where id=v_app) <> 'rejected' then
    raise exception 'FAIL L4: application not rejected';
  end if;
  if (select rejection_reason_id from applications where id=v_app) is null then
    raise exception 'FAIL L4: rejection reason not recorded';
  end if;
  if (select status from workflow_instances
      where entity_type='application' and entity_id=v_app) <> 'completed' then
    raise exception 'FAIL L4: workflow not terminated on rejection';
  end if;

  raise notice 'PASS L4  credit rejection: terminal stage, reason code recorded';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- L5 — Credit return for correction (backward move requires a note)
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare v_app uuid; v_inst uuid;
begin
  perform t_as('superadmin@borofirst.test');
  v_app := t_new_application('L5');
  perform start_application_workflow(v_app);
  perform t_drive_to(v_app, 'credit_review');

  perform t_as('credit.mgr@borofirst.test');
  perform submit_credit_assessment(v_app, 'C', 'query');

  select id into v_inst from workflow_instances
   where entity_type='application' and entity_id=v_app and status='active';

  -- The transition declares requires_note; an empty note must be refused.
  begin
    perform advance_workflow(v_inst, 'documents_pending', 'backward', null);
    raise exception 'FAIL L5: backward move accepted without a note';
  exception when check_violation then null;
  end;

  perform record_credit_decision(v_app, 'query', 'Updated ITR required');

  if (select stage from applications where id=v_app) <> 'documents_pending' then
    raise exception 'FAIL L5: application not returned to documents_pending';
  end if;

  raise notice 'PASS L5  credit return: note enforced, file sent back for correction';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- L6 — Conditional routing: secured product enters Legal/Technical
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare v_app uuid; v_inst uuid; v_ctx jsonb;
begin
  perform t_as('superadmin@borofirst.test');
  v_app := t_new_application('L6', 5000000, true, 8000000);
  perform start_application_workflow(v_app);

  v_ctx := current_workflow_state('application', v_app) -> 'context';
  if (v_ctx ->> 'requires_property_review')::boolean is not true then
    raise exception 'FAIL L6: secured product not flagged for property review';
  end if;

  select id into v_inst from workflow_instances
   where entity_type='application' and entity_id=v_app and status='active';

  perform t_drive_to(v_app, 'credit_review');
  perform advance_workflow(v_inst, 'credit_approved', 'forward');
  perform advance_workflow(v_inst, 'operations_review', 'forward');

  -- Legal stage carries entry_condition requires_property_review=true, so a
  -- secured file may enter it.
  perform advance_workflow(v_inst, 'legal_review', 'forward');
  if (current_workflow_state('application', v_app) ->> 'stage_code') <> 'legal_review' then
    raise exception 'FAIL L6: secured file could not enter legal_review';
  end if;

  raise notice 'PASS L6  conditional routing: secured product enters Legal/Technical';
end
$$;

do $$
declare v_app uuid; v_inst uuid;
begin
  -- The mirror case: an UNSECURED file must be refused entry to legal_review.
  perform t_as('superadmin@borofirst.test');
  v_app := t_new_application('L6b');
  perform start_application_workflow(v_app);
  select id into v_inst from workflow_instances
   where entity_type='application' and entity_id=v_app and status='active';
  perform t_drive_to(v_app, 'credit_review');
  perform advance_workflow(v_inst, 'credit_approved', 'forward');
  perform advance_workflow(v_inst, 'operations_review', 'forward');

  begin
    perform advance_workflow(v_inst, 'legal_review', 'forward');
    raise exception 'FAIL L6b: unsecured file entered legal_review';
  exception when others then
    if sqlerrm like 'FAIL L6b%' then raise; end if;
    raise notice 'PASS L6b conditional routing: unsecured file skips Legal/Technical';
  end;
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- L7 — Bank submission requires login_ready
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare v_app uuid; v_lender uuid; v_login uuid;
begin
  perform t_as('superadmin@borofirst.test');
  v_app := t_new_application('L7');
  perform start_application_workflow(v_app);

  insert into lenders (code, name, lender_type, is_empanelled, empanelled_on)
  select 'TESTBANK','Test Bank Ltd','bank', true, current_date
  where not exists (select 1 from lenders where code='TESTBANK' and deleted_at is null);
  select id into v_lender from lenders where code='TESTBANK';

  perform t_as('banking.exec@borofirst.test');

  -- Premature submission must be refused: the workflow stage IS the gate.
  begin
    perform submit_to_lender(v_app, v_lender, 'REF-EARLY');
    raise exception 'FAIL L7: submitted before login_ready';
  exception when others then
    if sqlerrm like 'FAIL L7%' then raise; end if;
  end;

  perform t_as('superadmin@borofirst.test');
  perform t_drive_to(v_app, 'login_ready');

  perform t_as('banking.exec@borofirst.test');
  v_login := submit_to_lender(v_app, v_lender, 'REF-001', 5000000, 240);

  if (select stage from applications where id=v_app) <> 'logged_in' then
    raise exception 'FAIL L7: stage not advanced to logged_in';
  end if;
  if (select lender_id from applications where id=v_app) is distinct from v_lender then
    raise exception 'FAIL L7: lender not recorded on the application';
  end if;
  if not exists (select 1 from bank_login_stage_history where bank_login_id=v_login) then
    raise exception 'FAIL L7: lender stage history not written';
  end if;

  raise notice 'PASS L7  bank submission: readiness gate enforced, login recorded';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- L8 — Lender query raise / respond / close
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare
  v_app uuid; v_lender uuid; v_login uuid; v_q uuid; v_open int;
begin
  perform t_as('superadmin@borofirst.test');
  v_app := t_new_application('L8');
  perform start_application_workflow(v_app);
  perform t_drive_to(v_app, 'login_ready');
  select id into v_lender from lenders where code='TESTBANK';

  perform t_as('banking.exec@borofirst.test');
  v_login := submit_to_lender(v_app, v_lender, 'REF-008');

  v_q := raise_query(v_app, 'lender', 'Additional bank statements required',
                     'Last 6 months for the salary account', null, null,
                     'high', 'ADDITIONAL_BANK_STMT');

  if (select stage from applications where id=v_app) <> 'query_raised' then
    raise exception 'FAIL L8: file not moved to query_raised';
  end if;

  -- A blocking task must exist so the query appears in someone's work queue.
  if not exists (select 1 from tasks
                 where entity_type='application' and entity_id=v_app
                   and is_blocking and status in ('open','in_progress')) then
    raise exception 'FAIL L8: no blocking task created for the query';
  end if;

  perform respond_to_query(v_q, 'Statements uploaded to the lender portal.');
  if (select status from application_queries where id=v_q) <> 'responded' then
    raise exception 'FAIL L8: query not marked responded';
  end if;

  perform close_query(v_q, 'Lender confirmed receipt');

  select count(*) into v_open from application_queries
   where application_id=v_app and source='lender'
     and status in ('open','assigned','responded','escalated');
  if v_open <> 0 then raise exception 'FAIL L8: query not closed'; end if;

  if (select stage from applications where id=v_app) <> 'query_resolved' then
    raise exception 'FAIL L8: file not returned to query_resolved';
  end if;

  raise notice 'PASS L8  query lifecycle: raised -> task -> responded -> closed -> file resumed';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- L9 — Query escalation on breach (Ref: Phase 6 escalation matrix)
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare v_app uuid; v_q uuid; n int;
begin
  perform t_as('superadmin@borofirst.test');
  v_app := t_new_application('L9');
  perform start_application_workflow(v_app);

  v_q := raise_query(v_app, 'credit', 'Income clarification', null, null, null,
                     'medium', 'INCOME_CLARIFICATION');

  update application_queries set due_at = now() - interval '3 hours' where id = v_q;

  n := escalate_overdue_queries();
  if n < 1 then raise exception 'FAIL L9: overdue query not escalated'; end if;
  if (select status from application_queries where id=v_q) <> 'escalated' then
    raise exception 'FAIL L9: query status not escalated';
  end if;
  if not exists (select 1 from domain_events
                 where event_code='application.query_escalated' and entity_id=v_app) then
    raise exception 'FAIL L9: escalation event not emitted';
  end if;

  raise notice 'PASS L9  query escalation: breach detected, status set, event emitted';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- L10 — Sanction, acceptance, tranche disbursement, over-disbursement guard
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare
  v_app uuid; v_lender uuid; v_login uuid; v_sanc uuid; v_total numeric;
begin
  perform t_as('superadmin@borofirst.test');
  v_app := t_new_application('L10');
  perform start_application_workflow(v_app);
  perform t_drive_to(v_app, 'login_ready');
  select id into v_lender from lenders where code='TESTBANK';

  perform t_as('banking.exec@borofirst.test');
  v_login := submit_to_lender(v_app, v_lender, 'REF-010');
  perform record_bank_stage(v_login, 'under_credit', 'With lender credit');

  -- banking.approve is required to record a sanction.
  perform t_as('head.banking@borofirst.test');
  v_sanc := record_sanction(v_login, 4000000, 240, 8.75, current_date,
                            current_date + 30, 'SANC-010', 25000, 'floating');

  if (select stage from applications where id=v_app) <> 'sanctioned' then
    raise exception 'FAIL L10: stage not advanced to sanctioned';
  end if;
  if (select approved_amount from applications where id=v_app) <> 4000000 then
    raise exception 'FAIL L10: approved amount not written back';
  end if;
  if (select emi_amount from sanctions where id=v_sanc) is null then
    raise exception 'FAIL L10: sanction EMI not computed';
  end if;

  -- Disbursement before acceptance must be refused.
  begin
    perform record_disbursement(v_sanc, 1000000);
    raise exception 'FAIL L10: disbursed before customer acceptance';
  exception when others then
    if sqlerrm like 'FAIL L10%' then raise; end if;
  end;

  perform accept_sanction(v_sanc, 'Customer signed');
  if (select stage from applications where id=v_app) <> 'sanction_accepted' then
    raise exception 'FAIL L10: stage not advanced on acceptance';
  end if;

  perform t_as('superadmin@borofirst.test');
  perform advance_workflow(
    (select id from workflow_instances where entity_type='application'
      and entity_id=v_app and status='active'),
    'documentation_pending','forward');
  perform advance_workflow(
    (select id from workflow_instances where entity_type='application'
      and entity_id=v_app and status='active'),
    'documentation_complete','forward');

  perform t_as('banking.exec@borofirst.test');

  -- Tranche 1
  perform record_disbursement(v_sanc, 1500000, current_date, 'UTR-1', 'tranche');
  if (select stage from applications where id=v_app) <> 'partially_disbursed' then
    raise exception 'FAIL L10: expected partially_disbursed';
  end if;

  -- Over-disbursement must be refused.
  begin
    perform record_disbursement(v_sanc, 3000000, current_date, 'UTR-X', 'tranche');
    raise exception 'FAIL L10: over-disbursement was accepted';
  exception when others then
    if sqlerrm like 'FAIL L10%' then raise; end if;
  end;

  -- Final tranche
  perform record_disbursement(v_sanc, 2500000, current_date, 'UTR-2', 'tranche');

  select disbursed_amount into v_total from applications where id=v_app;
  if v_total <> 4000000 then
    raise exception 'FAIL L10: roll-up expected 4000000, got %', v_total;
  end if;
  if (select stage from applications where id=v_app) <> 'fully_disbursed' then
    raise exception 'FAIL L10: expected fully_disbursed';
  end if;

  raise notice 'PASS L10 sanction -> acceptance -> tranches -> full disbursal, over-disbursal blocked';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- L11 — Permission enforcement across departments
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare v_app uuid; v_lender uuid;
begin
  perform t_as('superadmin@borofirst.test');
  v_app := t_new_application('L11');
  perform start_application_workflow(v_app);
  perform t_drive_to(v_app, 'credit_review');
  select id into v_lender from lenders where code='TESTBANK';

  -- A telecaller holds neither credit.edit nor banking.edit.
  perform t_as('telecaller@borofirst.test');

  begin
    perform submit_credit_assessment(v_app, 'A', 'recommended');
    raise exception 'FAIL L11: telecaller submitted a credit assessment';
  exception when insufficient_privilege then null;
  end;

  begin
    perform submit_to_lender(v_app, v_lender, 'REF-BAD');
    raise exception 'FAIL L11: telecaller submitted to a lender';
  exception when insufficient_privilege then null;
  end;

  -- Banking executive may not make a credit decision.
  perform t_as('banking.exec@borofirst.test');
  begin
    perform submit_credit_assessment(v_app, 'A', 'recommended');
    raise exception 'FAIL L11: banking executive performed credit assessment';
  exception when insufficient_privilege then null;
  end;

  raise notice 'PASS L11 department authority separated across Credit and Banking';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- L11b — Denial logging works, with its rollback caveat made explicit
-- ═══════════════════════════════════════════════════════════════════════════
-- IMPORTANT: when a permission check raises, the RAISE aborts the surrounding
-- (sub)transaction and the denial INSERT is rolled back with it. The row
-- survives only when the CALLER catches the error and lets the transaction
-- commit - which is what the Edge Function layer does before returning 403.
--
-- This test therefore verifies the logging path directly rather than through a
-- raise, because asserting it through a raise would assert something untrue.
do $$
declare n_before int; n_after int;
begin
  perform t_as('telecaller@borofirst.test');
  select count(*) into n_before from audit.authorization_denials;

  perform log_authorization_denial(
    'api', 'missing_permission', '/credit/assess', 'credit.edit', null,
    'application', gen_random_uuid());

  select count(*) into n_after from audit.authorization_denials;
  if n_after <= n_before then
    raise exception 'FAIL L11b: denial not recorded';
  end if;

  if not exists (select 1 from audit.authorization_denials
                 where required_permission='credit.edit'
                   and user_email='telecaller@borofirst.test') then
    raise exception 'FAIL L11b: denial recorded without attribution';
  end if;

  raise notice 'PASS L11b denial logging attributes user, permission and path';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- L12 — Timeline completeness across the journey
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare v_app uuid; n int; codes text[];
begin
  -- Reuse L10's fully-disbursed file.
  select a.id into v_app from applications a
   where a.application_number like 'T-L10-%' limit 1;

  select count(*), array_agg(distinct event_code)
    into n, codes
  from timeline_entries where entity_type='application' and entity_id=v_app;

  if n < 8 then
    raise exception 'FAIL L12: timeline has only % entries', n;
  end if;
  if not (codes @> array['application.logged_in','application.sanctioned',
                         'application.disbursed']) then
    raise exception 'FAIL L12: key milestones missing from timeline: %', codes;
  end if;

  -- Entries must be renderable without joins.
  if exists (select 1 from timeline_entries
             where entity_id=v_app and (actor_name is null or title is null)) then
    raise exception 'FAIL L12: timeline entry missing denormalised actor or title';
  end if;

  raise notice 'PASS L12 timeline: % entries covering the full journey', n;
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- L13 — Notifications produced by the pipeline
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare v_app uuid; v_ev uuid; v_rule uuid; n int;
begin
  select a.id into v_app from applications a
   where a.application_number like 'T-L10-%' limit 1;

  select event_id into v_ev from domain_events
   where entity_id=v_app and event_code='application.sanctioned' limit 1;
  if v_ev is null then raise exception 'FAIL L13: no sanction event'; end if;

  select id into v_rule from notification_rules where code='sanction_received';
  if v_rule is null then raise exception 'FAIL L13: sanction rule missing'; end if;

  n := dispatch_notification(v_rule, v_ev);
  if n < 1 then
    raise exception 'FAIL L13: sanction notification produced no recipients';
  end if;

  if not exists (select 1 from notifications
                 where entity_id = v_app and event_key='application.sanctioned') then
    raise exception 'FAIL L13: notification row not created';
  end if;

  raise notice 'PASS L13 notifications: sanction reached % recipient(s)', n;
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- L14 — Queues return the right work
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare n_credit int; n_bank int; n_dept int;
begin
  perform t_as('credit.mgr@borofirst.test');
  select count(*) into n_credit from credit_queue('department');

  perform t_as('banking.exec@borofirst.test');
  select count(*) into n_bank from banking_queue('pending_submission');

  perform t_as('credit.mgr@borofirst.test');
  select count(*) into n_dept from department_queue('CREDIT','department');

  -- Every file at credit_review must appear on the Credit queue.
  if n_credit < (select count(*) from applications
                 where stage='credit_review' and deleted_at is null) then
    raise exception 'FAIL L14: credit queue under-reports (% rows)', n_credit;
  end if;

  -- The banking queue must not contain files that are not login-ready.
  if exists (select 1 from banking_queue('pending_submission')
             where stage <> 'login_ready') then
    raise exception 'FAIL L14: banking pending_submission queue is contaminated';
  end if;

  raise notice 'PASS L14 queues: credit=%, banking_pending=%, department=%',
    n_credit, n_bank, n_dept;
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- L15 — Assignment and reassignment history
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare v_app uuid; v_e1 uuid; v_e2 uuid; n int;
begin
  perform t_as('superadmin@borofirst.test');
  v_app := t_new_application('L15');
  perform start_application_workflow(v_app);

  select e.id into v_e1 from employees e join users u on u.id=e.user_id
   where u.email='credit.mgr@borofirst.test';
  select e.id into v_e2 from employees e join users u on u.id=e.user_id
   where u.email='credit.analyst@borofirst.test';

  perform assign_application(v_app, v_e1, null, 'Initial');
  perform assign_application(v_app, v_e2, null, 'Load balancing');

  select count(*) into n from assignments
   where entity_type='application' and entity_id=v_app and released_at is null;
  if n <> 1 then raise exception 'FAIL L15: % active assignments', n; end if;

  if (select assigned_to_id from applications where id=v_app) is distinct from v_e2 then
    raise exception 'FAIL L15: denormalised assignee not updated';
  end if;

  if not exists (select 1 from assignments
                 where entity_type='application' and entity_id=v_app
                   and assigned_from_employee_id = v_e1) then
    raise exception 'FAIL L15: reassignment history lost';
  end if;

  raise notice 'PASS L15 assignment: single owner, history preserved, denormalised field synced';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- L16 — Search and reports
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare n int; v_num text;
begin
  perform t_as('superadmin@borofirst.test');

  select application_number into v_num from applications
   where application_number like 'T-L10-%' limit 1;

  select count(*) into n from search_applications(p_query => v_num);
  if n <> 1 then raise exception 'FAIL L16: search by number returned % rows', n; end if;

  select count(*) into n from search_applications(p_stage => 'credit_review');
  if n < 1 then raise exception 'FAIL L16: search by stage returned nothing'; end if;

  select count(*) into n from search_applications(
    p_min_amount => 1000000, p_max_amount => 10000000);
  if n < 1 then raise exception 'FAIL L16: amount range search returned nothing'; end if;

  -- Reports must execute and return shaped rows.
  perform count(*) from report_credit();
  perform count(*) from report_bank_submissions();
  perform count(*) from report_employee_productivity();
  perform count(*) from report_pending_applications();
  perform count(*) from lender_performance();

  raise notice 'PASS L16 search filters work; all five reports execute';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- L17 — Dashboards
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare v_c jsonb; v_b jsonb;
begin
  perform t_as('credit.mgr@borofirst.test');
  v_c := credit_dashboard();
  if v_c -> 'pending' is null or v_c -> 'approval_rate' is null then
    raise exception 'FAIL L17: credit dashboard incomplete';
  end if;

  perform t_as('banking.exec@borofirst.test');
  v_b := banking_dashboard();
  if v_b -> 'pending_submission' is null or v_b -> 'by_lender' is null then
    raise exception 'FAIL L17: banking dashboard incomplete';
  end if;
  if (v_b ->> 'disbursed_amount')::numeric < 4000000 then
    raise exception 'FAIL L17: banking dashboard disbursed amount wrong (%)',
      v_b ->> 'disbursed_amount';
  end if;

  raise notice 'PASS L17 dashboards: credit and banking both return complete metrics';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- L18 — No module bypasses the workflow engine
-- ═══════════════════════════════════════════════════════════════════════════
-- Every stage change on an application must have produced a stage-history row.
-- A direct UPDATE would leave the history short.
do $$
declare bad int;
begin
  select count(*) into bad
  from applications a
  where a.deleted_at is null
    and a.application_number like 'T-%'
    and a.stage <> 'draft'
    and not exists (
      select 1 from application_stage_history h
      where h.application_id = a.id and h.to_stage = a.stage);

  if bad > 0 then
    raise exception 'FAIL L18: % application(s) have a stage with no history row', bad;
  end if;

  raise notice 'PASS L18 every stage change went through the workflow engine';
end
$$;

-- ── Cleanup ────────────────────────────────────────────────────────────────
drop function if exists t_new_application(text,numeric,boolean,numeric);
drop function if exists t_drive_to(uuid,text);

\echo ''
\echo '═════════════════════════════════════════════════════════'
\echo ' LOAN PROCESSING TEST SUITE COMPLETE - all assertions passed'
\echo '═════════════════════════════════════════════════════════'
