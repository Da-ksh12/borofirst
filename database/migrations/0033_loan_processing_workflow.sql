-- ═══════════════════════════════════════════════════════════════════════════
-- 0033 — LOAN PROCESSING WORKFLOW DEFINITION
-- Phase 08 · Steps 6, 10
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Seeds the loan application workflow AS DOCUMENTED. Every stage, SLA and
-- routing rule below is traceable to a source document — nothing is invented.
--
--   Stages & sequence      Phase 14 LOS "Loan File Life Cycle"
--   SLAs                   Phase 14 "SLA & TAT Engine"
--   Credit sub-flow        Phase 5 "Credit Workflow"
--   Operations sub-flow    Phase 6 "File Processing Workflow"
--   Banking sub-flow       Phase 7 "Bank Login Workflow"
--   Conditional routing    Phase 14 "Conditional routing (e.g. legal/technical
--                          only for secured loans)"
--
-- ── SCOPE NOTE ──────────────────────────────────────────────────────────────
-- Phase 08 excludes Property Legal and Property Technical *implementation*.
-- Their STAGES are defined here because the documented flow passes through
-- them and a workflow with holes cannot route a secured loan. No legal or
-- technical business logic is written in this phase — only the stages those
-- departments will later occupy.
-- ═══════════════════════════════════════════════════════════════════════════

do $$
declare
  v_company uuid;
  v_def     uuid;
  v_perm    uuid;

  -- Departments
  d_sales uuid; d_credit uuid; d_ops uuid; d_banking uuid;
  d_legal uuid; d_tech uuid; d_cs uuid;

  -- Stages
  s_draft uuid; s_reg uuid; s_docpend uuid; s_docrecv uuid;
  s_credit uuid; s_creditok uuid; s_ops uuid;
  s_legal uuid; s_tech uuid; s_ready uuid;
  s_login uuid; s_query uuid; s_qres uuid; s_lcredit uuid;
  s_sanc uuid; s_sancacc uuid; s_docn uuid; s_docc uuid;
  s_disbinit uuid; s_partdisb uuid; s_fulldisb uuid;
  s_comm uuid; s_handover uuid; s_closed uuid;
  s_rej uuid; s_canc uuid; s_hold uuid;
begin
  select id into v_company from companies where deleted_at is null
  order by created_at limit 1;
  if v_company is null then
    raise notice '0033: no company row - skipping workflow seed';
    return;
  end if;

  select id into d_sales   from departments where company_id=v_company and code='SALES';
  select id into d_credit  from departments where company_id=v_company and code='CREDIT';
  select id into d_ops     from departments where company_id=v_company and code='OPERATIONS';
  select id into d_banking from departments where company_id=v_company and code='BANKING';
  select id into d_legal   from departments where company_id=v_company and code='LEGAL';
  select id into d_tech    from departments where company_id=v_company and code='TECHNICAL';
  select id into d_cs      from departments where company_id=v_company and code='CS';

  -- ═══════════════════════════════════════════════════════════════════════
  -- DEFINITION
  -- ═══════════════════════════════════════════════════════════════════════
  insert into workflow_definitions (
    company_id, code, name, description, entity_type, version, is_current,
    approval_status, approved_at, is_active
  ) values (
    v_company, 'LOAN_APPLICATION', 'Loan Application Processing',
    'End-to-end loan file movement per Phase 14 LOS. Legal and Technical '
    || 'stages are conditional on the product requiring secured review.',
    'application', 1, true, 'approved', now(), true
  )
  on conflict (company_id, code, version) do nothing;

  select id into v_def from workflow_definitions
  where company_id=v_company and code='LOAN_APPLICATION' and version=1;

  -- ═══════════════════════════════════════════════════════════════════════
  -- STAGES
  -- SLA hours are WORKING hours (Phase 14 SLA table; 1 working day = 8h).
  -- ═══════════════════════════════════════════════════════════════════════
  insert into workflow_stages (
    workflow_definition_id, code, name, sequence, department_id,
    application_stage, is_initial, is_terminal, is_parallel, parallel_group,
    entry_condition, requires_approval, requires_maker_checker, sla_hours
  ) values
    (v_def,'draft','Draft',10,d_sales,'draft',
     true,false,false,null,null,false,false,null),

    (v_def,'customer_registered','Customer Registered',20,d_sales,'customer_registered',
     false,false,false,null,null,false,false,16),   -- 2 working days to collect

    (v_def,'documents_pending','Documents Pending',30,d_sales,'documents_pending',
     false,false,false,null,null,false,false,16),

    (v_def,'documents_received','Documents Received',40,d_sales,'documents_received',
     false,false,false,null,null,false,false,4),

    -- Phase 5: Credit Review — 1 working day
    (v_def,'credit_review','Credit Review',50,d_credit,'credit_review',
     false,false,false,null,null,true,false,8),

    (v_def,'credit_approved','Credit Approved',60,d_credit,'credit_approved',
     false,false,false,null,null,false,false,4),

    -- Phase 6: Operations Review — 1 working day
    (v_def,'operations_review','Operations Review',70,d_ops,'operations_review',
     false,false,false,null,null,false,true,8),

    -- Phase 8/9: Legal + Technical run in PARALLEL, 3 working days each,
    -- and only for products that require secured review (Phase 14 conditional
    -- routing). Implementation lands in a later phase.
    (v_def,'legal_review','Legal Review',80,d_legal,'legal_review',
     false,false,true,'property_review',
     '{"requires_property_review": true}'::jsonb,true,false,24),

    (v_def,'technical_review','Technical Review',90,d_tech,'technical_review',
     false,false,true,'property_review',
     '{"requires_property_review": true}'::jsonb,true,false,24),

    (v_def,'login_ready','Login Ready',100,d_ops,'login_ready',
     false,false,false,null,null,false,false,4),

    -- Phase 7: Bank login same day after readiness
    (v_def,'logged_in','Logged In to Lender',110,d_banking,'logged_in',
     false,false,false,null,null,false,false,8),

    (v_def,'query_raised','Query Raised',120,d_banking,'query_raised',
     false,false,false,null,null,false,false,24),

    (v_def,'query_resolved','Query Resolved',130,d_banking,'query_resolved',
     false,false,false,null,null,false,false,4),

    (v_def,'under_lender_credit','Under Lender Credit',140,d_banking,'under_lender_credit',
     false,false,false,null,null,false,false,null),

    (v_def,'sanctioned','Sanctioned',150,d_banking,'sanctioned',
     false,false,false,null,null,false,false,null),

    (v_def,'sanction_accepted','Sanction Accepted',160,d_banking,'sanction_accepted',
     false,false,false,null,null,false,false,24),

    (v_def,'documentation_pending','Documentation Pending',170,d_ops,'documentation_pending',
     false,false,false,null,null,false,false,16),

    (v_def,'documentation_complete','Documentation Complete',180,d_ops,'documentation_complete',
     false,false,false,null,null,false,false,4),

    (v_def,'disbursement_initiated','Disbursement Initiated',190,d_banking,'disbursement_initiated',
     false,false,false,null,null,false,false,null),

    (v_def,'partially_disbursed','Partially Disbursed',200,d_banking,'partially_disbursed',
     false,false,false,null,null,false,false,null),

    (v_def,'fully_disbursed','Fully Disbursed',210,d_banking,'fully_disbursed',
     false,false,false,null,null,false,false,null),

    -- Finance and Customer Success stages belong to later phases; the stages
    -- exist so the flow terminates correctly.
    (v_def,'commission_processed','Commission Processed',220,null,'commission_processed',
     false,false,false,null,null,false,false,null),

    (v_def,'customer_handover','Customer Handover',230,d_cs,'customer_handover',
     false,false,false,null,null,false,false,16),

    (v_def,'closed','Closed',240,null,'closed',
     false,true,false,null,null,false,false,null),

    (v_def,'rejected','Rejected',900,null,'rejected',
     false,true,false,null,null,false,false,null),

    (v_def,'cancelled','Cancelled',910,null,'cancelled',
     false,true,false,null,null,false,false,null),

    (v_def,'on_hold','On Hold',920,null,'on_hold',
     false,false,false,null,null,false,false,null)
  on conflict (workflow_definition_id, code) do nothing;

  -- Resolve stage ids
  select id into s_draft     from workflow_stages where workflow_definition_id=v_def and code='draft';
  select id into s_reg       from workflow_stages where workflow_definition_id=v_def and code='customer_registered';
  select id into s_docpend   from workflow_stages where workflow_definition_id=v_def and code='documents_pending';
  select id into s_docrecv   from workflow_stages where workflow_definition_id=v_def and code='documents_received';
  select id into s_credit    from workflow_stages where workflow_definition_id=v_def and code='credit_review';
  select id into s_creditok  from workflow_stages where workflow_definition_id=v_def and code='credit_approved';
  select id into s_ops       from workflow_stages where workflow_definition_id=v_def and code='operations_review';
  select id into s_legal     from workflow_stages where workflow_definition_id=v_def and code='legal_review';
  select id into s_tech      from workflow_stages where workflow_definition_id=v_def and code='technical_review';
  select id into s_ready     from workflow_stages where workflow_definition_id=v_def and code='login_ready';
  select id into s_login     from workflow_stages where workflow_definition_id=v_def and code='logged_in';
  select id into s_query     from workflow_stages where workflow_definition_id=v_def and code='query_raised';
  select id into s_qres      from workflow_stages where workflow_definition_id=v_def and code='query_resolved';
  select id into s_lcredit   from workflow_stages where workflow_definition_id=v_def and code='under_lender_credit';
  select id into s_sanc      from workflow_stages where workflow_definition_id=v_def and code='sanctioned';
  select id into s_sancacc   from workflow_stages where workflow_definition_id=v_def and code='sanction_accepted';
  select id into s_docn      from workflow_stages where workflow_definition_id=v_def and code='documentation_pending';
  select id into s_docc      from workflow_stages where workflow_definition_id=v_def and code='documentation_complete';
  select id into s_disbinit  from workflow_stages where workflow_definition_id=v_def and code='disbursement_initiated';
  select id into s_partdisb  from workflow_stages where workflow_definition_id=v_def and code='partially_disbursed';
  select id into s_fulldisb  from workflow_stages where workflow_definition_id=v_def and code='fully_disbursed';
  select id into s_comm      from workflow_stages where workflow_definition_id=v_def and code='commission_processed';
  select id into s_handover  from workflow_stages where workflow_definition_id=v_def and code='customer_handover';
  select id into s_closed    from workflow_stages where workflow_definition_id=v_def and code='closed';
  select id into s_rej       from workflow_stages where workflow_definition_id=v_def and code='rejected';
  select id into s_canc      from workflow_stages where workflow_definition_id=v_def and code='cancelled';
  select id into s_hold      from workflow_stages where workflow_definition_id=v_def and code='on_hold';

  -- ═══════════════════════════════════════════════════════════════════════
  -- TRANSITIONS
  -- Each carries the permission required to fire it, so authority is
  -- enforced by the engine rather than by module code.
  -- ═══════════════════════════════════════════════════════════════════════

  -- Forward path
  insert into workflow_transitions (workflow_definition_id, from_stage_id, to_stage_id,
                                    action, label, required_permission_id, requires_note, sort_order)
  select v_def, x.f, x.t, x.a, x.l,
         (select id from permissions where code = x.p), x.n, x.o
  from (values
    (s_draft,    s_reg,      'forward','Register customer',    'applications.edit',  false, 10),
    (s_reg,      s_docpend,  'forward','Request documents',    'applications.edit',  false, 10),
    (s_docpend,  s_docrecv,  'forward','Documents received',   'documents.edit',     false, 10),
    (s_docrecv,  s_credit,   'forward','Send to Credit',       'applications.edit',  false, 10),

    -- Credit outcomes (Phase 5 §12: Recommended / Hold / Query / Decline)
    (s_credit,   s_creditok, 'forward','Approve credit',       'credit.approve',     false, 10),
    (s_credit,   s_docpend,  'backward','Return for documents','credit.edit',        true,  20),
    (s_credit,   s_rej,      'reject','Decline',               'credit.reject',      true,  30),
    (s_credit,   s_hold,     'hold','Hold',                    'credit.edit',        true,  40),

    -- Operations (Phase 6)
    (s_creditok, s_ops,      'forward','Send to Operations',   'operations.edit',    false, 10),
    (s_ops,      s_legal,    'forward','Send to Legal',        'operations.edit',    false, 10),
    (s_ops,      s_tech,     'forward','Send to Technical',    'operations.edit',    false, 11),
    (s_ops,      s_ready,    'forward','Mark login ready',     'operations.edit',    false, 12),
    (s_ops,      s_credit,   'backward','Return to Credit',    'operations.edit',    true,  20),

    -- Legal / Technical parallel group -> login_ready
    (s_legal,    s_ready,    'forward','Legal cleared',        'legal.approve',      false, 10),
    (s_tech,     s_ready,    'forward','Technical cleared',    'technical.approve',  false, 10),
    (s_legal,    s_ops,      'backward','Legal query',         'legal.edit',         true,  20),
    (s_tech,     s_ops,      'backward','Technical query',     'technical.edit',     true,  20),
    (s_legal,    s_rej,      'reject','Legal rejected',        'legal.reject',       true,  30),
    (s_tech,     s_rej,      'reject','Technical rejected',    'technical.reject',   true,  30),

    -- Banking (Phase 7)
    (s_ready,    s_login,    'forward','Log in to lender',     'banking.edit',       false, 10),
    (s_login,    s_query,    'forward','Lender raised query',  'banking.edit',       true,  10),
    (s_query,    s_qres,     'forward','Query resolved',       'banking.edit',       false, 10),
    (s_qres,     s_lcredit,  'forward','Back to lender credit','banking.edit',       false, 10),
    (s_login,    s_lcredit,  'forward','Under lender credit',  'banking.edit',       false, 11),
    (s_lcredit,  s_sanc,     'forward','Sanction received',    'banking.approve',    false, 10),
    (s_lcredit,  s_rej,      'reject','Lender rejected',       'banking.edit',       true,  30),
    (s_login,    s_ready,    'backward','Return to Operations','banking.edit',       true,  20),

    -- Post-sanction
    (s_sanc,     s_sancacc,  'forward','Customer accepted',    'applications.edit',  false, 10),
    (s_sancacc,  s_docn,     'forward','Start documentation',  'operations.edit',    false, 10),
    (s_docn,     s_docc,     'forward','Documentation complete','operations.edit',   false, 10),
    (s_docc,     s_disbinit, 'forward','Initiate disbursement','banking.edit',       false, 10),
    (s_disbinit, s_partdisb, 'forward','Partial disbursement', 'banking.edit',       false, 10),
    (s_disbinit, s_fulldisb, 'forward','Full disbursement',    'banking.edit',       false, 11),
    (s_partdisb, s_fulldisb, 'forward','Final tranche',        'banking.edit',       false, 10),

    -- Closure (Finance / Customer Success stages: later phases)
    (s_fulldisb, s_comm,     'forward','Process commission',   'applications.edit',  false, 10),
    (s_comm,     s_handover, 'forward','Hand over to customer','applications.edit',  false, 10),
    (s_handover, s_closed,   'forward','Close case',           'applications.edit',  false, 10),

    -- Hold / resume, cancel
    (s_hold,     s_credit,   'resume','Resume',                'credit.edit',        false, 10),
    (null,       s_canc,     'cancel','Cancel application',    'applications.delete',true,  99)
  ) as x(f,t,a,l,p,n,o)
  on conflict do nothing;

  raise notice '0033: LOAN_APPLICATION workflow seeded (% stages)',
    (select count(*) from workflow_stages where workflow_definition_id=v_def);
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- PRODUCT BINDING
-- ═══════════════════════════════════════════════════════════════════════════
-- Products point at the workflow. Secured products additionally set
-- requires_legal_review / requires_technical_review, which start_application()
-- reads into the instance context to drive the conditional Legal/Technical
-- stages (Phase 14 conditional routing).

update products p
   set workflow_definition_id = (
     select wd.id from workflow_definitions wd
     where wd.code = 'LOAN_APPLICATION' and wd.is_current
     limit 1)
 where p.workflow_definition_id is null
   and p.deleted_at is null;
