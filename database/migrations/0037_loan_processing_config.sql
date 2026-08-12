-- ═══════════════════════════════════════════════════════════════════════════
-- 0037 — LOAN PROCESSING CONFIGURATION
-- Phase 08 · event types, notification rules, status transitions, reason codes
-- ═══════════════════════════════════════════════════════════════════════════
-- `emit_event()` raises on an unregistered code, so every event emitted by the
-- Credit and Banking engines must be catalogued here or those code paths fail
-- at runtime. This file closes that gap and adds the routing configuration the
-- new events need.
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══════════════════════════════════════════════════════════════════════════
-- 1. EVENT TYPES emitted by Phase 08
-- ═══════════════════════════════════════════════════════════════════════════

insert into event_types (
  code, name, domain, entity_type,
  writes_timeline, timeline_template, timeline_icon, timeline_severity, is_broadcast
) values
  ('application.credit_assessed', 'Credit assessed', 'credit', 'application',
   true, 'Credit assessed - grade {risk_grade}, FOIR {foir_percent}%', 'Calculator', 'info', true),

  ('application.lender_selected', 'Lender selected', 'credit', 'application',
   true, 'Lender selected', 'Landmark', 'info', true),

  ('application.bank_stage_changed', 'Lender stage changed', 'banking', 'application',
   true, 'Lender moved to {to_status}', 'Building2', 'info', true),

  ('application.sanction_accepted', 'Sanction accepted', 'banking', 'application',
   true, 'Customer accepted the sanction', 'FileSignature', 'success', true),

  ('application.sanction_expired', 'Sanction expired', 'banking', 'application',
   true, 'Sanction expired on {valid_until}', 'CalendarX', 'error', true),

  ('application.query_responded', 'Query responded', 'banking', 'application',
   true, 'Query response submitted', 'MessageSquare', 'info', true),

  ('application.query_escalated', 'Query escalated', 'operations', 'application',
   true, 'Query escalated after {overdue_hours}h overdue', 'TrendingUp', 'warning', true)
on conflict (code) do update
  set name = excluded.name,
      writes_timeline = excluded.writes_timeline,
      timeline_template = excluded.timeline_template,
      timeline_icon = excluded.timeline_icon,
      timeline_severity = excluded.timeline_severity;

-- ═══════════════════════════════════════════════════════════════════════════
-- 2. NOTIFICATION RULES for the loan pipeline
-- ═══════════════════════════════════════════════════════════════════════════
-- Ref: Phase 08 Step 11 — Customer, Partner, Assigned Employee, Manager,
--      Department Head, Admin.

insert into notification_rules (
  code, name, event_pattern,
  notify_actor, notify_assignee, notify_assignee_manager,
  notify_entity_customer, notify_entity_partner,
  notify_role_codes, notify_payload_path,
  notify_pending_approvers, notify_requester,
  channels, priority
) values
  ('credit_decided', 'Credit decision reached',
   'application.credit_approved', false, true, false, false, false,
   null, null, false, false, '{in_app}', 'high'),

  ('credit_declined', 'Credit declined',
   'application.credit_rejected', false, true, true, false, false,
   null, null, false, false, '{in_app,email}', 'high'),

  ('bank_logged_in', 'File logged in to lender',
   'application.logged_in', false, true, false, true, true,
   null, null, false, false, '{in_app}', 'medium'),

  ('lender_query', 'Lender raised a query',
   'application.query_raised', false, true, true, false, false,
   null, null, false, false, '{in_app,email}', 'high'),

  ('query_escalated_p8', 'Query escalated',
   'application.query_escalated', false, false, false, false, false,
   null, 'escalated_to_employee_id', false, false, '{in_app,email}', 'urgent'),

  ('sanction_received', 'Sanction received',
   'application.sanctioned', false, true, true, true, true,
   null, null, false, false, '{in_app,email}', 'high'),

  ('sanction_expiring', 'Sanction expired unaccepted',
   'application.sanction_expired', false, true, true, false, false,
   null, null, false, false, '{in_app,email}', 'urgent'),

  ('loan_disbursed', 'Loan disbursed',
   'application.disbursed', false, true, false, true, true,
   null, null, false, false, '{in_app,email}', 'high'),

  ('application_declined', 'Application rejected',
   'application.rejected', false, true, true, true, true,
   null, null, false, false, '{in_app,email}', 'high')
on conflict (code) do nothing;

-- ═══════════════════════════════════════════════════════════════════════════
-- 3. STATUS TRANSITIONS for the `application` domain
-- ═══════════════════════════════════════════════════════════════════════════
-- Declared in the Phase 06 CHECK constraint but never populated. These mirror
-- the workflow transitions in 0033 so `validate_status_change()` and the
-- workflow engine agree on what is legal.
--
-- Both exist because they answer different questions: the workflow governs the
-- file's JOURNEY (with SLA, routing and parallelism); the status registry
-- governs the STAGE FIELD itself, and is what a direct status edit is checked
-- against.

insert into status_transitions (status_domain, from_status, to_status,
                                requires_reason, is_terminal, sort_order)
values
  ('application', null,                    'draft',                  false, false, 10),
  ('application', 'draft',                 'customer_registered',    false, false, 20),
  ('application', 'customer_registered',   'documents_pending',      false, false, 30),
  ('application', 'documents_pending',     'documents_received',     false, false, 40),
  ('application', 'documents_received',    'credit_review',          false, false, 50),
  ('application', 'credit_review',         'credit_approved',        false, false, 60),
  ('application', 'credit_review',         'documents_pending',      true,  false, 61),
  ('application', 'credit_review',         'rejected',               true,  true,  62),
  ('application', 'credit_review',         'on_hold',                true,  false, 63),
  ('application', 'credit_approved',       'operations_review',      false, false, 70),
  ('application', 'operations_review',     'legal_review',           false, false, 80),
  ('application', 'operations_review',     'technical_review',       false, false, 81),
  ('application', 'operations_review',     'login_ready',            false, false, 82),
  ('application', 'operations_review',     'credit_review',          true,  false, 83),
  ('application', 'legal_review',          'login_ready',            false, false, 90),
  ('application', 'legal_review',          'operations_review',      true,  false, 91),
  ('application', 'legal_review',          'rejected',               true,  true,  92),
  ('application', 'technical_review',      'login_ready',            false, false, 95),
  ('application', 'technical_review',      'operations_review',      true,  false, 96),
  ('application', 'technical_review',      'rejected',               true,  true,  97),
  ('application', 'login_ready',           'logged_in',              false, false, 100),
  ('application', 'logged_in',             'query_raised',           true,  false, 110),
  ('application', 'logged_in',             'under_lender_credit',    false, false, 111),
  ('application', 'logged_in',             'login_ready',            true,  false, 112),
  ('application', 'query_raised',          'query_resolved',         false, false, 120),
  ('application', 'query_resolved',        'under_lender_credit',    false, false, 130),
  ('application', 'under_lender_credit',   'sanctioned',             false, false, 140),
  ('application', 'under_lender_credit',   'rejected',               true,  true,  141),
  ('application', 'sanctioned',            'sanction_accepted',      false, false, 150),
  ('application', 'sanction_accepted',     'documentation_pending',  false, false, 160),
  ('application', 'documentation_pending', 'documentation_complete', false, false, 170),
  ('application', 'documentation_complete','disbursement_initiated', false, false, 180),
  ('application', 'disbursement_initiated','partially_disbursed',    false, false, 190),
  ('application', 'disbursement_initiated','fully_disbursed',        false, false, 191),
  ('application', 'partially_disbursed',   'fully_disbursed',        false, false, 200),
  ('application', 'fully_disbursed',       'commission_processed',   false, false, 210),
  ('application', 'commission_processed',  'customer_handover',      false, false, 220),
  ('application', 'customer_handover',     'closed',                 false, true,  230),
  ('application', 'on_hold',               'credit_review',          false, false, 240)
on conflict do nothing;

-- ═══════════════════════════════════════════════════════════════════════════
-- 4. REASON CODES
-- ═══════════════════════════════════════════════════════════════════════════
-- Ref: Phase 5 §14 Credit Queries; Phase 6 Query Management;
--      Phase 7 Query Management.
-- Only reasons that appear verbatim in the documentation are seeded.

do $$
declare d_credit uuid; d_ops uuid; d_banking uuid;
begin
  select id into d_credit  from departments where code='CREDIT'     limit 1;
  select id into d_ops     from departments where code='OPERATIONS' limit 1;
  select id into d_banking from departments where code='BANKING'    limit 1;

  insert into reason_codes (reason_type, code, name, department_id, requires_note, sort_order)
  values
    -- Credit queries (Phase 5 §14)
    ('query','INCOME_CLARIFICATION',  'Income clarification',        d_credit,  true, 10),
    ('query','EMPLOYER_VERIFICATION', 'Employer verification',       d_credit,  true, 20),
    ('query','ADDITIONAL_BANK_STMT',  'Additional bank statements',  d_credit,  true, 30),
    ('query','UPDATED_ITR',           'Updated ITR required',        d_credit,  true, 40),
    ('query','GST_MISMATCH',          'GST mismatch',                d_credit,  true, 50),
    ('query','PROPERTY_CLARIFICATION','Property clarification',      d_credit,  true, 60),
    ('query','CIBIL_EXPLANATION',     'CIBIL explanation',           d_credit,  true, 70),

    -- Lender queries (Phase 7)
    ('query','KYC_CLARIFICATION',     'KYC clarification',           d_banking, true, 80),
    ('query','SIGNATURE_MISMATCH',    'Signature mismatch',          d_banking, true, 90),
    ('query','CO_APPLICANT_DOCS',     'Co-applicant documents',      d_banking, true, 100),
    ('query','EMPLOYMENT_VERIFICATION','Employment verification',    d_banking, true, 110),

    -- Operations queries (Phase 6)
    ('query','MISSING_DOCUMENTS',     'Missing documents',           d_ops,     true, 120),
    ('query','KYC_UPDATE',            'KYC update required',         d_ops,     true, 130),

    -- Credit rejection reasons. NOTE: the source documents describe risk
    -- GRADES (A-E) and outcomes but do not enumerate rejection reasons, so
    -- these are the minimum operational set implied by Phase 5 §6 parameters.
    ('rejection','LOW_CIBIL',         'CIBIL below policy',          d_credit,  true, 10),
    ('rejection','HIGH_FOIR',         'FOIR exceeds policy',         d_credit,  true, 20),
    ('rejection','HIGH_LTV',          'LTV exceeds policy',          d_credit,  true, 30),
    ('rejection','INSUFFICIENT_INCOME','Insufficient income',        d_credit,  true, 40),
    ('rejection','ADVERSE_BUREAU',    'Adverse bureau history',      d_credit,  true, 50),
    ('rejection','BANKING_CONDUCT',   'Unsatisfactory banking conduct', d_credit, true, 60),
    ('rejection','INSUFFICIENT_VINTAGE','Business vintage below policy', d_credit, true, 70),
    ('rejection','DOCUMENT_SHORTFALL','Documents not provided',      d_ops,     true, 80),
    ('rejection','LENDER_DECLINED',   'Declined by lender',          d_banking, true, 90),

    -- Hold reasons
    ('hold','AWAITING_DOCUMENTS',     'Awaiting documents',          d_credit,  true, 10),
    ('hold','CUSTOMER_REQUEST',       'Customer requested hold',     d_ops,     true, 20),
    ('hold','PENDING_CLARIFICATION',  'Pending clarification',       d_credit,  true, 30)
  on conflict (reason_type, code) do nothing;
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 5. TASK TYPES for loan processing
-- ═══════════════════════════════════════════════════════════════════════════

insert into task_types (code, name, description, default_priority, default_sla_hours, is_system)
select x.code, x.name, x.descr, x.pri::priority_level, x.sla, true
from (values
  ('credit_review',    'Credit review',       'Assess eligibility and recommend a lender.', 'high',   8),
  ('operations_check', 'Operations check',    'Verify the file and prepare for lender login.', 'high', 8),
  ('bank_login',       'Lender login',        'Submit the file to the selected lender.',    'high',   8),
  ('bank_followup',    'Lender follow-up',    'Chase the lender for a decision.',           'medium', 24),
  ('sanction_accept',  'Sanction acceptance', 'Obtain customer acceptance of the sanction.', 'high',  24)
) as x(code, name, descr, pri, sla)
where not exists (select 1 from task_types t where t.code = x.code);

do $$
declare d uuid;
begin
  select id into d from departments where code='CREDIT' limit 1;
  update task_types set default_department_id = d where code = 'credit_review';
  select id into d from departments where code='OPERATIONS' limit 1;
  update task_types set default_department_id = d where code = 'operations_check';
  select id into d from departments where code='BANKING' limit 1;
  update task_types set default_department_id = d where code in ('bank_login','bank_followup','sanction_accept');
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 6. INTEGRITY CHECK
-- ═══════════════════════════════════════════════════════════════════════════
-- Asserts that every event code emitted by Phase 08 is registered. Without
-- this the failure surfaces only when a credit officer clicks Approve in
-- production.

do $$
declare
  v_missing text[];
  v_required text[] := array[
    'application.credit_assessed','application.credit_approved','application.credit_rejected',
    'application.lender_selected','application.logged_in','application.bank_stage_changed',
    'application.query_raised','application.query_responded','application.query_resolved',
    'application.query_escalated','application.sanctioned','application.sanction_accepted',
    'application.sanction_expired','application.disbursed','application.rejected'
  ];
begin
  select array_agg(c) into v_missing
  from unnest(v_required) as c
  where not exists (select 1 from event_types et where et.code = c and et.is_active);

  if v_missing is not null then
    raise exception 'Phase 08 emits unregistered event codes: %', v_missing
      using errcode = 'P0001';
  end if;

  raise notice 'Phase 08 config: % event codes verified, % status transitions, % reason codes',
    array_length(v_required,1),
    (select count(*) from status_transitions where status_domain='application'),
    (select count(*) from reason_codes);
end
$$;
