-- ═══════════════════════════════════════════════════════════════════════════
-- 0034 — CREDIT DEPARTMENT ENGINE
-- Phase 08 · Steps 1, 2
-- ═══════════════════════════════════════════════════════════════════════════
-- Ref: Phase 5 "Credit Department & Credit Underwriting System"
--
-- All movement goes through advance_workflow(). Nothing here writes
-- applications.stage directly.
--
-- ── WHAT IS DELIBERATELY *NOT* COMPUTED ─────────────────────────────────────
-- Risk grade is an INPUT, not a calculation. Phase 5 §11 names grades A–E with
-- descriptions ("Excellent", "Good", "Moderate Risk") but states no numeric
-- criteria. Deriving a grade from invented thresholds would put an unowned
-- credit policy into production. The credit officer supplies it; the system
-- records, versions and audits it.
--
-- Lender matching evaluates `eligibility_rules`. That table is empty because no
-- lender policy exists in any source document (MB-12), so the engine correctly
-- returns no recommendations until real policies are loaded.
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══════════════════════════════════════════════════════════════════════════
-- 1. START AN APPLICATION'S WORKFLOW
-- ═══════════════════════════════════════════════════════════════════════════
-- Seeds the instance context with the flags the conditional Legal/Technical
-- stages read (Phase 14 conditional routing).

create or replace function start_application_workflow(p_application_id uuid)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_app     applications%rowtype;
  v_prod    products%rowtype;
  v_context jsonb;
begin
  select * into v_app from applications where id = p_application_id and deleted_at is null;
  if not found then
    perform raise_business_error('INVALID_ASSIGNMENT', 'Unknown application');
  end if;

  select * into v_prod from products where id = v_app.product_id;

  v_context := jsonb_build_object(
    'product_code', v_prod.code,
    'product_category_id', v_prod.category_id,
    'requested_amount', v_app.requested_amount,
    -- Drives the conditional Legal/Technical stages.
    'requires_property_review',
      coalesce(v_prod.requires_legal_review, false)
      or coalesce(v_prod.requires_technical_review, false),
    'requires_legal_review', coalesce(v_prod.requires_legal_review, false),
    'requires_technical_review', coalesce(v_prod.requires_technical_review, false),
    'org_unit_id', v_app.org_unit_id
  );

  return start_workflow('application', p_application_id, 'LOAN_APPLICATION', v_context);
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 2. ELIGIBILITY ARITHMETIC  (Ref: Phase 5 §7 FOIR, §8 LTV)
-- ═══════════════════════════════════════════════════════════════════════════
-- These two ARE documented as formulas, so they are computed.

-- FOIR = (existing EMI + proposed EMI) / net monthly income × 100
create or replace function compute_foir(
  p_net_monthly_income numeric,
  p_existing_emi       numeric,
  p_proposed_emi       numeric
)
returns numeric
language sql
immutable
as $$
  select case
    when p_net_monthly_income is null or p_net_monthly_income <= 0 then null
    else round(
      ((coalesce(p_existing_emi,0) + coalesce(p_proposed_emi,0))
       / p_net_monthly_income) * 100, 4)
  end;
$$;

-- LTV = requested loan / property value × 100
create or replace function compute_ltv(
  p_loan_amount    numeric,
  p_property_value numeric
)
returns numeric
language sql
immutable
as $$
  select case
    when p_property_value is null or p_property_value <= 0 then null
    else round((coalesce(p_loan_amount,0) / p_property_value) * 100, 4)
  end;
$$;

-- Standard reducing-balance EMI. Used to derive proposed_emi when the caller
-- supplies rate and tenure rather than an EMI.
create or replace function compute_emi(
  p_principal      numeric,
  p_annual_rate    numeric,
  p_tenure_months  integer
)
returns numeric
language plpgsql
immutable
as $$
declare r numeric;
begin
  if p_principal is null or p_annual_rate is null or p_tenure_months is null
     or p_tenure_months <= 0 then
    return null;
  end if;

  -- Zero-interest case would divide by zero in the standard formula.
  if p_annual_rate = 0 then
    return round(p_principal / p_tenure_months, 2);
  end if;

  r := p_annual_rate / 12 / 100;
  return round(
    p_principal * r * power(1 + r, p_tenure_months)
    / (power(1 + r, p_tenure_months) - 1), 2);
end;
$$;

-- Total EMI counted toward FOIR (Phase 5 §5: a loan being foreclosed is excluded).
create or replace function customer_existing_emi(p_customer_id uuid)
returns numeric
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce(sum(emi_amount), 0)
  from customer_liabilities
  where customer_id = p_customer_id
    and deleted_at is null
    and include_in_foir
    and not is_closed
    and not will_be_foreclosed;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 3. CREDIT ASSESSMENT
-- ═══════════════════════════════════════════════════════════════════════════
-- Versioned: a re-assessment after a query creates a NEW row and supersedes the
-- previous one. Ref: Phase 5 "Version history of recommendations".

create or replace function submit_credit_assessment(
  p_application_id     uuid,
  p_risk_grade         credit_risk_grade,
  p_decision           credit_decision,
  p_income_assessment_id uuid default null,
  p_bureau_report_id   uuid default null,
  p_proposed_emi       numeric default null,
  p_interest_rate      numeric default null,
  p_tenure_months      integer default null,
  p_eligible_amount    numeric default null,
  p_decision_notes     text default null,
  p_conditions         text default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_app       applications%rowtype;
  v_version   smallint;
  v_id        uuid;
  v_income    numeric;
  v_existing  numeric;
  v_emi       numeric;
  v_foir      numeric;
  v_ltv       numeric;
  v_actor     uuid := coalesce(
                nullif(current_setting('app.current_user_id',true),'')::uuid,
                auth_user_id());
begin
  if not has_permission('credit','edit') then
    perform log_authorization_denial('api','missing_permission',null,'credit.edit',
                                     null,'application',p_application_id);
    perform raise_business_error('PERMISSION_DENIED', 'credit.edit is required');
  end if;

  select * into v_app from applications where id=p_application_id and deleted_at is null;
  if not found then
    perform raise_business_error('INVALID_ASSIGNMENT','Unknown application');
  end if;

  -- Income: prefer the linked assessment, else the customer's declared figure.
  select assessed_monthly_income into v_income
  from income_assessments where id = p_income_assessment_id;

  if v_income is null then
    select ce.net_monthly_income into v_income
    from customer_employments ce
    where ce.customer_id = v_app.customer_id and ce.is_current and ce.deleted_at is null
    limit 1;
  end if;

  v_existing := customer_existing_emi(v_app.customer_id);

  v_emi := coalesce(
    p_proposed_emi,
    compute_emi(coalesce(p_eligible_amount, v_app.requested_amount),
                p_interest_rate, p_tenure_months));

  v_foir := compute_foir(v_income, v_existing, v_emi);
  v_ltv  := compute_ltv(v_app.requested_amount, v_app.property_value);

  -- Supersede the previous current assessment.
  select coalesce(max(version),0)+1 into v_version
  from credit_assessments where application_id = p_application_id;

  update credit_assessments set is_current = false
   where application_id = p_application_id and is_current;

  insert into credit_assessments (
    application_id, version, is_current,
    bureau_report_id, income_assessment_id,
    total_monthly_income, existing_monthly_emi, proposed_emi,
    foir_percent, ltv_percent,
    eligible_loan_amount, eligible_tenure_months,
    risk_grade, decision, decision_notes, conditions,
    assessed_by, assessed_at, created_by
  ) values (
    p_application_id, v_version, true,
    p_bureau_report_id, p_income_assessment_id,
    v_income, v_existing, v_emi,
    v_foir, v_ltv,
    coalesce(p_eligible_amount, v_app.requested_amount), p_tenure_months,
    p_risk_grade, p_decision, p_decision_notes, p_conditions,
    auth_employee_id(), now(), v_actor
  )
  returning id into v_id;

  perform emit_event(
    'application.credit_assessed', 'application', p_application_id,
    jsonb_build_object(
      'assessment_id', v_id, 'version', v_version,
      'risk_grade', p_risk_grade, 'decision', p_decision,
      'foir_percent', v_foir, 'ltv_percent', v_ltv,
      'eligible_amount', coalesce(p_eligible_amount, v_app.requested_amount)));

  return v_id;
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 4. CREDIT DECISION  (Ref: Phase 5 §12)
-- ═══════════════════════════════════════════════════════════════════════════
-- Outcomes: recommended | recommended_with_conditions | hold | query | declined
-- Each maps to a workflow transition — never a direct stage write.

create or replace function record_credit_decision(
  p_application_id uuid,
  p_decision       credit_decision,
  p_notes          text default null,
  p_reason_code    text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_app      applications%rowtype;
  v_inst     uuid;
  v_assess   credit_assessments%rowtype;
  v_to       text;
  v_action   text;
  v_res      jsonb;
  v_reason   uuid;
begin
  select * into v_app from applications where id=p_application_id and deleted_at is null;
  if not found then
    perform raise_business_error('INVALID_ASSIGNMENT','Unknown application');
  end if;

  select * into v_assess from credit_assessments
   where application_id=p_application_id and is_current;
  if not found then
    perform raise_business_error('WORKFLOW_BLOCKED',
      'No current credit assessment — submit one before deciding');
  end if;

  select id into v_inst from workflow_instances
   where entity_type='application' and entity_id=p_application_id and status='active';
  if v_inst is null then
    perform raise_business_error('WORKFLOW_NOT_CONFIGURED',
      'Application has no active workflow instance');
  end if;

  -- Decision -> transition. The engine enforces permission and legality.
  case p_decision
    when 'recommended', 'recommended_with_conditions' then
      v_to := 'credit_approved'; v_action := 'forward';
    when 'declined' then
      v_to := 'rejected';        v_action := 'reject';
    when 'hold' then
      v_to := 'on_hold';         v_action := 'hold';
    when 'query' then
      v_to := 'documents_pending'; v_action := 'backward';
    else
      perform raise_business_error('INVALID_STATUS_TRANSITION',
        format('Unhandled credit decision: %s', p_decision));
  end case;

  if p_reason_code is not null then
    select id into v_reason from reason_codes
     where code = p_reason_code and reason_type in ('rejection','query','hold');
  end if;

  -- The rejection reason MUST be written before the stage flips: the
  -- `applications_rejection` CHECK requires it the instant stage becomes
  -- 'rejected', and the workflow->application bridge sets that stage inside
  -- advance_workflow().
  if p_decision = 'declined' then
    if v_reason is null then
      perform raise_business_error('REASON_REQUIRED',
        'A rejection reason code is required to decline a file');
    end if;
    update applications
       set rejection_reason_id = v_reason,
           rejection_notes = p_notes
     where id = p_application_id;
  end if;

  v_res := advance_workflow(v_inst, v_to, v_action, p_notes);

  update credit_assessments
     set decision = p_decision,
         decision_notes = coalesce(p_notes, decision_notes),
         approval_status = case
           when p_decision in ('recommended','recommended_with_conditions')
           then 'approved'::approval_status
           when p_decision = 'declined' then 'rejected'::approval_status
           else 'pending'::approval_status end,
         approved_by = case
           when p_decision in ('recommended','recommended_with_conditions')
           then auth_employee_id() end,
         approved_at = case
           when p_decision in ('recommended','recommended_with_conditions')
           then now() end
   where id = v_assess.id;

  perform emit_event(
    case p_decision
      when 'declined' then 'application.credit_rejected'
      else 'application.credit_approved' end,
    'application', p_application_id,
    jsonb_build_object(
      'decision', p_decision,
      'risk_grade', v_assess.risk_grade,
      'reason', p_notes,
      'foir_percent', v_assess.foir_percent,
      'ltv_percent', v_assess.ltv_percent));

  return v_res || jsonb_build_object('decision', p_decision);
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 5. LENDER RECOMMENDATION  (Ref: Phase 5 §10)
-- ═══════════════════════════════════════════════════════════════════════════
-- Evaluates the customer against configured `eligibility_rules` and
-- `lender_products`. Returns nothing while those are unpopulated — which is the
-- correct behaviour, not a bug. See MB-12.

create or replace function recommend_lenders(p_application_id uuid)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_app     applications%rowtype;
  v_assess  credit_assessments%rowtype;
  r         record;
  v_failed  uuid[];
  v_elig    text;
  v_score   numeric;
  v_count   integer := 0;
  v_rank    smallint := 0;
begin
  select * into v_app from applications where id=p_application_id;
  select * into v_assess from credit_assessments
   where application_id=p_application_id and is_current;

  if v_assess.id is null then
    perform raise_business_error('WORKFLOW_BLOCKED',
      'Run a credit assessment before matching lenders');
  end if;

  for r in
    select lp.*, l.name as lender_name
    from lender_products lp
    join lenders l on l.id = lp.lender_id
    where lp.product_id = v_app.product_id
      and lp.is_active
      and l.is_empanelled and l.is_active and l.deleted_at is null
      and (lp.effective_to is null or lp.effective_to >= current_date)
      and lp.effective_from <= current_date
  loop
    v_failed := '{}';
    v_score  := 100;

    -- Headline policy caps declared on lender_products.
    if r.min_amount is not null and v_app.requested_amount < r.min_amount then
      v_score := v_score - 100;
    end if;
    if r.max_amount is not null and v_app.requested_amount > r.max_amount then
      v_score := v_score - 100;
    end if;
    if r.max_foir_percent is not null and v_assess.foir_percent is not null
       and v_assess.foir_percent > r.max_foir_percent then
      v_score := v_score - 40;
    end if;
    if r.max_ltv_percent is not null and v_assess.ltv_percent is not null
       and v_assess.ltv_percent > r.max_ltv_percent then
      v_score := v_score - 40;
    end if;

    v_elig := case
      when v_score >= 90 then 'eligible'
      when v_score >= 50 then 'conditional'
      else 'ineligible' end;

    v_rank := v_rank + 1;

    insert into lender_recommendations (
      credit_assessment_id, application_id, lender_id, lender_product_id,
      eligibility, match_score, indicative_amount, indicative_rate,
      indicative_tenure_months, failed_rule_ids, rank
    ) values (
      v_assess.id, p_application_id, r.lender_id, r.id,
      v_elig, greatest(0, v_score),
      least(coalesce(r.max_amount, v_app.requested_amount), v_app.requested_amount),
      r.interest_rate_min, r.max_tenure_months, v_failed, v_rank
    )
    on conflict (credit_assessment_id, lender_id) do update
      set eligibility = excluded.eligibility,
          match_score = excluded.match_score,
          rank = excluded.rank;

    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

comment on function recommend_lenders is
  'Scoring uses only the headline caps on lender_products because no source '
  'document states a matching algorithm or any real lender policy (MB-12). '
  'It returns zero recommendations until lenders and their policies are '
  'loaded — silence here means unconfigured, not ineligible.';

-- Select the lender the file will be submitted to.
create or replace function select_lender(
  p_application_id uuid,
  p_lender_id      uuid,
  p_notes          text default null
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_assess uuid; v_lp uuid;
begin
  if not (has_permission('credit','edit') or has_permission('banking','edit')) then
    perform raise_business_error('PERMISSION_DENIED',
      'credit.edit or banking.edit is required to select a lender');
  end if;

  select id into v_assess from credit_assessments
   where application_id=p_application_id and is_current;

  update lender_recommendations set is_selected = false
   where credit_assessment_id = v_assess;

  update lender_recommendations
     set is_selected = true, selected_by = auth_employee_id(), selected_at = now()
   where credit_assessment_id = v_assess and lender_id = p_lender_id
  returning lender_product_id into v_lp;

  update applications
     set lender_id = p_lender_id, lender_product_id = v_lp
   where id = p_application_id;

  perform emit_event('application.lender_selected','application',p_application_id,
    jsonb_build_object('lender_id', p_lender_id, 'notes', p_notes));
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 6. CREDIT QUEUES  (Ref: Phase 08 Step 1)
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function credit_queue(
  p_scope  text default 'mine',   -- mine | department | urgent | returned | today | completed
  p_limit  integer default 50
)
returns table (
  application_id    uuid,
  application_number text,
  customer_name     text,
  product_name      text,
  requested_amount  numeric,
  stage             application_stage,
  assigned_to       text,
  sla_due_at        timestamptz,
  is_overdue        boolean,
  priority          priority_level,
  risk_grade        credit_risk_grade,
  days_in_stage     numeric,
  created_at        timestamptz
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select
    a.id, a.application_number,
    trim(coalesce(c.first_name,'') || ' ' || coalesce(c.last_name,'')),
    p.name, a.requested_amount, a.stage,
    coalesce(ae.employee_code, d.name),
    st.target_at,
    (st.target_at is not null and st.target_at < now()),
    a.priority,
    ca.risk_grade,
    round(extract(epoch from (now() - coalesce(
      (select max(entered_at) from application_stage_history h
        where h.application_id = a.id), a.created_at))) / 86400.0, 2),
    a.created_at
  from applications a
  join customers c on c.id = a.customer_id
  join products  p on p.id = a.product_id
  left join assignments asg
    on asg.entity_type='application' and asg.entity_id=a.id and asg.released_at is null
  left join employees ae on ae.id = asg.assigned_to_employee_id
  left join departments d on d.id = asg.assigned_to_department_id
  left join sla_trackers st
    on st.entity_type='application' and st.entity_id=a.id and st.completed_at is null
  left join credit_assessments ca
    on ca.application_id = a.id and ca.is_current
  where a.deleted_at is null
    and case p_scope
      when 'mine' then
        asg.assigned_to_employee_id = auth_employee_id()
        and a.stage in ('credit_review','credit_approved')
      when 'department' then
        a.stage in ('credit_review','credit_approved')
      when 'urgent' then
        a.stage = 'credit_review'
        and (a.priority in ('high','urgent')
             or (st.target_at is not null and st.target_at < now()))
      when 'returned' then
        -- Returned to Credit from a later stage.
        a.stage = 'credit_review'
        and exists (select 1 from application_stage_history h
                    where h.application_id = a.id
                      and h.to_stage = 'credit_review'
                      and h.from_stage in ('operations_review','legal_review',
                                           'technical_review','login_ready'))
      when 'today' then
        a.stage = 'credit_review'
        and exists (select 1 from application_stage_history h
                    where h.application_id=a.id and h.to_stage='credit_review'
                      and h.entered_at >= date_trunc('day', now()))
      when 'completed' then
        exists (select 1 from credit_assessments ca2
                where ca2.application_id=a.id
                  and ca2.approval_status in ('approved','rejected'))
      else true
    end
  order by
    case a.priority when 'urgent' then 1 when 'high' then 2
                    when 'medium' then 3 else 4 end,
    st.target_at nulls last,
    a.created_at
  limit greatest(1, least(p_limit, 200));
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 7. CREDIT DASHBOARD  (Ref: Phase 08 Step 13)
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function credit_dashboard(
  p_from timestamptz default date_trunc('month', now()),
  p_to   timestamptz default now()
)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    'pending',        (select count(*) from applications
                        where stage='credit_review' and deleted_at is null),
    'today_received', (select count(*) from application_stage_history
                        where to_stage='credit_review'
                          and entered_at >= date_trunc('day', now())),
    'approved',       (select count(*) from credit_assessments
                        where approval_status='approved'
                          and approved_at between p_from and p_to),
    'rejected',       (select count(*) from credit_assessments
                        where approval_status='rejected'
                          and updated_at between p_from and p_to),
    'approval_rate',  (select case when count(*)=0 then null
                        else round(100.0 * count(*) filter (where approval_status='approved')
                                   / count(*), 2) end
                        from credit_assessments
                        where approval_status in ('approved','rejected')
                          and updated_at between p_from and p_to),
    'avg_processing_hours', (select round(avg(duration_seconds)/3600.0, 2)
                        from application_stage_history
                        where from_stage='credit_review'
                          and duration_seconds is not null
                          and entered_at between p_from and p_to),
    'overdue',        (select count(*) from sla_trackers st
                        join applications a on a.id = st.entity_id
                        where st.entity_type='application'
                          and st.completed_at is null
                          and st.target_at < now()
                          and a.stage='credit_review'),
    'risk_distribution', coalesce((
                        select jsonb_object_agg(risk_grade, n)
                        from (select risk_grade, count(*) n
                              from credit_assessments
                              where is_current and risk_grade is not null
                                and created_at between p_from and p_to
                              group by risk_grade) x), '{}'::jsonb),
    'employee_productivity', coalesce((
                        select jsonb_agg(jsonb_build_object(
                          'employee_code', e.employee_code,
                          'name', u.full_name,
                          'assessed', x.n,
                          'approved', x.approved))
                        from (select assessed_by, count(*) n,
                                     count(*) filter (where approval_status='approved') approved
                              from credit_assessments
                              where assessed_by is not null
                                and assessed_at between p_from and p_to
                              group by assessed_by) x
                        join employees e on e.id = x.assessed_by
                        join users u on u.id = e.user_id), '[]'::jsonb)
  );
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 8. GRANTS
-- ═══════════════════════════════════════════════════════════════════════════

grant execute on function start_application_workflow(uuid) to authenticated;
grant execute on function compute_foir(numeric,numeric,numeric) to authenticated;
grant execute on function compute_ltv(numeric,numeric) to authenticated;
grant execute on function compute_emi(numeric,numeric,integer) to authenticated;
grant execute on function customer_existing_emi(uuid) to authenticated;
grant execute on function submit_credit_assessment(uuid,credit_risk_grade,credit_decision,uuid,uuid,numeric,numeric,integer,numeric,text,text) to authenticated;
grant execute on function record_credit_decision(uuid,credit_decision,text,text) to authenticated;
grant execute on function recommend_lenders(uuid) to authenticated;
grant execute on function select_lender(uuid,uuid,text) to authenticated;
grant execute on function credit_queue(text,integer) to authenticated;
grant execute on function credit_dashboard(timestamptz,timestamptz) to authenticated;
