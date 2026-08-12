-- ═══════════════════════════════════════════════════════════════════════════
-- 0039 — PROPERTY LEGAL DEPARTMENT
-- Phase 09 · Steps 1, 2, 7
-- ═══════════════════════════════════════════════════════════════════════════
-- Ref: Phase 8 "Property Legal Department"
--
-- Documented workflow:
--   File Received -> Property Documents Collected -> Document Scrutiny
--   -> Title Verification -> Ownership Verification
--   -> Encumbrance & Litigation Check -> Government Approval Check
--   -> Legal Opinion -> Legal Clearance -> Banking Department
--
-- The `legal_reviews` table (Phase 04) already carries every documented check.
-- This migration adds the functions that drive it. All movement goes through
-- advance_workflow(); nothing here writes applications.stage.
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══════════════════════════════════════════════════════════════════════════
-- 1. OPEN A LEGAL REVIEW  (Phase 8: "Advocate Assignment - Same Day")
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function open_legal_review(
  p_application_id  uuid,
  p_property_id     uuid,
  p_officer_id      uuid default null,
  p_advocate_id     uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_id      uuid;
  v_version smallint;
  v_company uuid;
  v_dept    uuid;
begin
  if not has_permission('legal','edit') then
    perform log_authorization_denial('api','missing_permission',null,'legal.edit',
                                     null,'application',p_application_id);
    perform raise_business_error('PERMISSION_DENIED','legal.edit is required');
  end if;

  if not exists (select 1 from application_properties
                 where application_id = p_application_id and property_id = p_property_id) then
    perform raise_business_error('INVALID_ASSIGNMENT',
      'That property is not attached to this application');
  end if;

  select id into v_company from companies where deleted_at is null
  order by created_at limit 1;
  select id into v_dept from departments where code='LEGAL' and company_id=v_company;

  -- A re-review after a query supersedes rather than overwrites, so the
  -- original opinion remains auditable (mirrors credit_assessments).
  select coalesce(max(version),0)+1 into v_version
  from legal_reviews
  where application_id = p_application_id and property_id = p_property_id;

  update legal_reviews set is_current = false
   where application_id = p_application_id and property_id = p_property_id and is_current;

  insert into legal_reviews (
    application_id, property_id, version, is_current,
    assigned_to_id, panel_advocate_id, assigned_at,
    status, target_completion_at, created_by
  ) values (
    p_application_id, p_property_id, v_version, true,
    p_officer_id, p_advocate_id,
    case when p_officer_id is not null or p_advocate_id is not null then now() end,
    'pending',
    -- Phase 8: Legal Opinion 2-5 working days; the workflow stage uses 3.
    add_working_days(now(), 3, v_company),
    coalesce(nullif(current_setting('app.current_user_id',true),'')::uuid, auth_user_id())
  )
  returning id into v_id;

  -- Work becomes visible through a task, not only on the file.
  perform create_task(
    format('Legal review: %s', (select property_code from properties where id=p_property_id)),
    'generic', 'Scrutinise title, encumbrance and approvals.',
    'application', p_application_id,
    p_officer_id, case when p_officer_id is null then v_dept end,
    'high', add_working_days(now(), 3, v_company), null, true);

  perform emit_event('property.legal_review_opened','property',p_property_id,
    jsonb_build_object(
      'review_id', v_id, 'version', v_version,
      'application_id', p_application_id,
      'officer_id', p_officer_id, 'advocate_id', p_advocate_id),
    null, 'application', p_application_id);

  return v_id;
end;
$$;

-- Assign or reassign the panel advocate (Phase 8: Panel Advocate Coordinator).
create or replace function assign_panel_advocate(
  p_review_id  uuid,
  p_advocate_id uuid,
  p_notes      text default null
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_rev legal_reviews%rowtype; v_vendor panel_vendors%rowtype;
begin
  if not has_permission('legal','edit') then
    perform raise_business_error('PERMISSION_DENIED','legal.edit is required');
  end if;

  select * into v_rev from legal_reviews where id = p_review_id;
  if not found then
    perform raise_business_error('INVALID_ASSIGNMENT','Unknown legal review');
  end if;

  select * into v_vendor from panel_vendors
   where id = p_advocate_id and deleted_at is null;
  if not found or v_vendor.vendor_type <> 'advocate' then
    perform raise_business_error('INVALID_ASSIGNMENT',
      'That panel vendor is not an empanelled advocate');
  end if;
  if not v_vendor.is_active then
    perform raise_business_error('INVALID_ASSIGNMENT','Advocate is not active');
  end if;
  if v_vendor.empanelment_valid_till is not null
     and v_vendor.empanelment_valid_till < current_date then
    perform raise_business_error('INVALID_ASSIGNMENT',
      format('Advocate empanelment expired on %s', v_vendor.empanelment_valid_till));
  end if;

  update legal_reviews
     set panel_advocate_id = p_advocate_id,
         assigned_at = coalesce(assigned_at, now())
   where id = p_review_id;

  perform emit_event('property.advocate_assigned','property',v_rev.property_id,
    jsonb_build_object(
      'review_id', p_review_id,
      'advocate_id', p_advocate_id,
      'advocate_name', v_vendor.full_name,
      'notes', p_notes),
    null, 'application', v_rev.application_id);
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 2. RECORD SCRUTINY  (Phase 8: Title / Encumbrance / Litigation / Approvals)
-- ═══════════════════════════════════════════════════════════════════════════
-- Every parameter maps 1:1 to a documented check. Nothing is inferred.

create or replace function record_legal_scrutiny(
  p_review_id uuid,
  -- Title verification
  p_title_clear             boolean default null,
  p_chain_verified          boolean default null,
  p_chain_years_verified    smallint default null,
  p_ownership_verified      boolean default null,
  p_boundaries_verified     boolean default null,
  p_area_consistent         boolean default null,
  -- Encumbrance verification
  p_has_existing_mortgage   boolean default null,
  p_existing_mortgage_lender text default null,
  p_has_court_attachment    boolean default null,
  p_has_govt_acquisition    boolean default null,
  p_has_tax_dues            boolean default null,
  p_has_society_dues        boolean default null,
  p_encumbrance_period      text default null,
  -- Litigation
  p_has_litigation          boolean default null,
  p_litigation_details      text default null,
  -- Government approvals
  p_building_plan_approved  boolean default null,
  p_layout_approved         boolean default null,
  p_land_use_compliant      boolean default null,
  p_has_occupancy_certificate boolean default null,
  p_has_completion_certificate boolean default null
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_rev legal_reviews%rowtype;
begin
  if not has_permission('legal','edit') then
    perform raise_business_error('PERMISSION_DENIED','legal.edit is required');
  end if;

  select * into v_rev from legal_reviews where id = p_review_id for update;
  if not found then
    perform raise_business_error('INVALID_ASSIGNMENT','Unknown legal review');
  end if;
  if v_rev.status <> 'pending' then
    perform raise_business_error('APPROVAL_CLOSED',
      format('This review is already %s', v_rev.status));
  end if;

  -- coalesce: a partial scrutiny update must not blank prior findings.
  update legal_reviews set
    title_clear                = coalesce(p_title_clear, title_clear),
    chain_verified             = coalesce(p_chain_verified, chain_verified),
    chain_years_verified       = coalesce(p_chain_years_verified, chain_years_verified),
    ownership_verified         = coalesce(p_ownership_verified, ownership_verified),
    boundaries_verified        = coalesce(p_boundaries_verified, boundaries_verified),
    area_consistent            = coalesce(p_area_consistent, area_consistent),
    has_existing_mortgage      = coalesce(p_has_existing_mortgage, has_existing_mortgage),
    existing_mortgage_lender   = coalesce(p_existing_mortgage_lender, existing_mortgage_lender),
    has_court_attachment       = coalesce(p_has_court_attachment, has_court_attachment),
    has_govt_acquisition       = coalesce(p_has_govt_acquisition, has_govt_acquisition),
    has_tax_dues               = coalesce(p_has_tax_dues, has_tax_dues),
    has_society_dues           = coalesce(p_has_society_dues, has_society_dues),
    encumbrance_period_verified= coalesce(p_encumbrance_period, encumbrance_period_verified),
    has_litigation             = coalesce(p_has_litigation, has_litigation),
    litigation_details         = coalesce(p_litigation_details, litigation_details),
    building_plan_approved     = coalesce(p_building_plan_approved, building_plan_approved),
    layout_approved            = coalesce(p_layout_approved, layout_approved),
    land_use_compliant         = coalesce(p_land_use_compliant, land_use_compliant),
    has_occupancy_certificate  = coalesce(p_has_occupancy_certificate, has_occupancy_certificate),
    has_completion_certificate = coalesce(p_has_completion_certificate, has_completion_certificate),
    reviewed_by                = auth_employee_id(),
    reviewed_at                = now(),
    updated_by                 = coalesce(nullif(current_setting('app.current_user_id',true),'')::uuid,
                                          auth_user_id())
  where id = p_review_id;

  perform emit_event('property.legal_scrutiny_recorded','property',v_rev.property_id,
    jsonb_build_object('review_id', p_review_id),
    null, 'application', v_rev.application_id);
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 3. LEGAL OPINION  (Phase 8 §Legal Opinion)
-- ═══════════════════════════════════════════════════════════════════════════
-- Contents documented: Title Summary, Property Description, Chain Verification,
-- Encumbrance Findings, Litigation Findings, Approval Status, Conditions,
-- Final Recommendation.

create or replace function record_legal_opinion(
  p_review_id       uuid,
  p_risk_grade      legal_risk_grade,
  p_opinion_summary text,
  p_conditions      text default null,
  p_document_id     uuid default null
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_rev legal_reviews%rowtype;
begin
  if not has_permission('legal','edit') then
    perform raise_business_error('PERMISSION_DENIED','legal.edit is required');
  end if;
  if p_opinion_summary is null or btrim(p_opinion_summary) = '' then
    perform raise_business_error('REASON_REQUIRED','A legal opinion summary is required');
  end if;

  select * into v_rev from legal_reviews where id = p_review_id for update;
  if not found then
    perform raise_business_error('INVALID_ASSIGNMENT','Unknown legal review');
  end if;

  update legal_reviews
     set risk_grade = p_risk_grade,
         opinion_summary = p_opinion_summary,
         conditions = p_conditions,
         opinion_document_id = coalesce(p_document_id, opinion_document_id),
         reviewed_by = auth_employee_id(),
         reviewed_at = now()
   where id = p_review_id;

  perform emit_event('property.legal_opinion_recorded','property',v_rev.property_id,
    jsonb_build_object(
      'review_id', p_review_id,
      'risk_grade', p_risk_grade,
      'has_conditions', p_conditions is not null),
    null, 'application', v_rev.application_id);
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 4. LEGAL DECISION  (Phase 8 §Legal Risk Grading; Phase 09 Step 7)
-- ═══════════════════════════════════════════════════════════════════════════
-- Documented grade -> action mapping:
--   L1 Clear Title                     -> Approve
--   L2 Minor Clarification Required    -> Conditional Approval
--   L3 Significant Documentation Gap   -> Hold
--   L4 Major Legal Defect              -> Reject
--
-- The mapping is ADVISORY, returned to the caller. It is not auto-applied,
-- because the documentation describes it as guidance for a human decision, and
-- silently approving on an L1 would remove the accountable sign-off.

create or replace function legal_grade_guidance(p_grade legal_risk_grade)
returns text
language sql
immutable
as $$
  select case p_grade
    when 'L1' then 'approve'
    when 'L2' then 'approve_with_conditions'
    when 'L3' then 'hold'
    when 'L4' then 'reject'
  end;
$$;

create or replace function decide_legal(
  p_review_id   uuid,
  p_decision    text,          -- approve | approve_with_conditions | reject | return | hold
  p_notes       text default null,
  p_reason_code text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_rev    legal_reviews%rowtype;
  v_inst   uuid;
  v_reason uuid;
  v_status approval_status;
  v_res    jsonb := '{}'::jsonb;
  v_perm   text;
begin
  if p_decision not in ('approve','approve_with_conditions','reject','return','hold') then
    perform raise_business_error('INVALID_STATUS_TRANSITION',
      format('Unknown legal decision: %s', p_decision));
  end if;

  -- Approving and rejecting are separate authorities from editing.
  v_perm := case when p_decision in ('approve','approve_with_conditions')
                 then 'approve'
                 when p_decision = 'reject' then 'reject'
                 else 'edit' end;
  if not has_permission('legal', v_perm) then
    perform log_authorization_denial('api','missing_permission',null,
      'legal.' || v_perm, null, 'legal_review', p_review_id);
    perform raise_business_error('PERMISSION_DENIED',
      format('legal.%s is required', v_perm));
  end if;

  select * into v_rev from legal_reviews where id = p_review_id for update;
  if not found then
    perform raise_business_error('INVALID_ASSIGNMENT','Unknown legal review');
  end if;
  if v_rev.status <> 'pending' then
    perform raise_business_error('APPROVAL_CLOSED',
      format('This review is already %s', v_rev.status));
  end if;
  if v_rev.risk_grade is null then
    perform raise_business_error('WORKFLOW_BLOCKED',
      'Record a legal opinion and risk grade before deciding');
  end if;
  if p_decision in ('reject','return','hold')
     and (p_notes is null or btrim(p_notes) = '') then
    perform raise_business_error('REASON_REQUIRED',
      format('A note is required to %s a legal review', p_decision));
  end if;
  if p_decision = 'approve_with_conditions' and v_rev.conditions is null then
    perform raise_business_error('REASON_REQUIRED',
      'Conditional approval requires the conditions to be recorded');
  end if;

  if p_reason_code is not null then
    select id into v_reason from reason_codes
     where code = p_reason_code and reason_type in ('rejection','query','hold');
  end if;

  -- The reason must be on the application BEFORE the stage flips: the
  -- `applications_rejection` CHECK requires it the instant stage becomes
  -- 'rejected', and the workflow->application bridge sets that stage inside
  -- advance_workflow() below.
  if p_decision = 'reject' then
    if v_reason is null then
      perform raise_business_error('REASON_REQUIRED',
        'A rejection reason code is required to decline on legal grounds');
    end if;
    update applications
       set rejection_reason_id = v_reason,
           rejection_notes = p_notes
     where id = v_rev.application_id;
  end if;

  v_status := case p_decision
    when 'approve' then 'approved'
    when 'approve_with_conditions' then 'conditional'
    when 'reject' then 'rejected'
    when 'hold' then 'on_hold'
    else 'pending' end::approval_status;

  update legal_reviews
     set status = v_status,
         approved_by = case when p_decision like 'approve%' then auth_employee_id() end,
         approved_at = case when p_decision like 'approve%' then now() end,
         rejection_reason_id = case when p_decision = 'reject' then v_reason end,
         completed_at = case when p_decision like 'approve%' or p_decision = 'reject'
                             then now() end
   where id = p_review_id;

  -- Complete the review task so it leaves the officer's queue.
  update tasks
     set status='completed', completed_at=now(), completion_notes=p_notes
   where entity_type='application' and entity_id=v_rev.application_id
     and status in ('open','in_progress')
     and title like 'Legal review:%';

  -- Move the file. The workflow enforces which transitions are legal.
  select id into v_inst from workflow_instances
   where entity_type='application' and entity_id=v_rev.application_id and status='active';

  if v_inst is not null then
    if p_decision like 'approve%' then
      -- Parallel group: the engine holds the file until Technical also clears.
      v_res := advance_workflow(v_inst, 'login_ready', 'forward', p_notes);
    elsif p_decision = 'reject' then
      v_res := advance_workflow(v_inst, 'rejected', 'reject', p_notes);
    elsif p_decision = 'return' then
      v_res := advance_workflow(v_inst, 'operations_review', 'backward', p_notes);
    end if;
    -- 'hold' deliberately does not move the workflow: the file stays in Legal
    -- while the deficiency is chased.
  end if;

  perform emit_event(
    case p_decision
      when 'reject' then 'application.legal_rejected'
      when 'return' then 'property.legal_returned'
      when 'hold'   then 'property.legal_held'
      else 'application.legal_approved' end,
    'application', v_rev.application_id,
    jsonb_build_object(
      'review_id', p_review_id,
      'property_id', v_rev.property_id,
      'risk_grade', v_rev.risk_grade,
      'decision', p_decision,
      'reason', p_notes,
      'conditions', v_rev.conditions));

  return v_res || jsonb_build_object('decision', p_decision, 'status', v_status);
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 5. LEGAL QUEUE  (Phase 09 Steps 1, 9)
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function legal_queue(
  p_scope text default 'department',
  p_limit integer default 50
)
returns table (
  review_id          uuid,
  application_id     uuid,
  application_number text,
  property_id        uuid,
  property_code      text,
  property_type      text,
  customer_name      text,
  officer_name       text,
  advocate_name      text,
  risk_grade         legal_risk_grade,
  status             approval_status,
  target_completion_at timestamptz,
  is_overdue         boolean,
  days_open          numeric,
  open_deficiencies  bigint,
  created_at         timestamptz
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select
    lr.id, a.id, a.application_number,
    p.id, p.property_code, pt.name,
    trim(coalesce(c.first_name,'') || ' ' || coalesce(c.last_name,'')),
    u.full_name, pv.full_name,
    lr.risk_grade, lr.status, lr.target_completion_at,
    (lr.target_completion_at is not null and lr.target_completion_at < now()
     and lr.completed_at is null),
    round(extract(epoch from (now() - lr.created_at)) / 86400.0, 2),
    (select count(*) from deficiencies d
      where d.legal_review_id = lr.id and d.status in ('open','sent','in_progress')),
    lr.created_at
  from legal_reviews lr
  join applications a on a.id = lr.application_id
  join properties   p on p.id = lr.property_id
  join property_types pt on pt.id = p.property_type_id
  join customers    c on c.id = a.customer_id
  left join employees e on e.id = lr.assigned_to_id
  left join users u on u.id = e.user_id
  left join panel_vendors pv on pv.id = lr.panel_advocate_id
  where lr.is_current
    and a.deleted_at is null
    and case p_scope
      when 'mine'       then lr.assigned_to_id = auth_employee_id() and lr.status='pending'
      when 'department' then lr.status = 'pending'
      when 'today'      then lr.created_at >= date_trunc('day', now())
      when 'urgent'     then lr.status='pending'
                             and (lr.target_completion_at < now() or a.priority in ('high','urgent'))
      when 'pending'    then lr.status = 'pending'
      when 'approved'   then lr.status in ('approved','conditional')
      when 'rejected'   then lr.status = 'rejected'
      when 'returned'   then exists (
                               select 1 from domain_events de
                               where de.entity_id = lr.property_id
                                 and de.event_code = 'property.legal_returned')
      when 'correction' then exists (
                               select 1 from deficiencies d
                               where d.legal_review_id = lr.id
                                 and d.status in ('open','sent','in_progress'))
      when 'completed'  then lr.completed_at is not null
      else true
    end
  order by
    (lr.target_completion_at is not null and lr.target_completion_at < now()) desc,
    case a.priority when 'urgent' then 1 when 'high' then 2
                    when 'medium' then 3 else 4 end,
    lr.target_completion_at nulls last
  limit greatest(1, least(p_limit, 200));
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 6. LEGAL DASHBOARD  (Phase 09 Step 13)
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function legal_dashboard(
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
    'pending_cases',      (select count(*) from legal_reviews
                            where is_current and status='pending'),
    'today_approvals',    (select count(*) from legal_reviews
                            where status in ('approved','conditional')
                              and approved_at >= date_trunc('day', now())),
    'today_rejections',   (select count(*) from legal_reviews
                            where status='rejected'
                              and completed_at >= date_trunc('day', now())),
    'overdue',            (select count(*) from legal_reviews
                            where is_current and status='pending'
                              and target_completion_at < now()),
    'avg_processing_days',(select round(avg(
                              extract(epoch from (completed_at - created_at)) / 86400.0), 2)
                            from legal_reviews
                            where completed_at between p_from and p_to),
    'approval_rate',      (select case when count(*)=0 then null
                            else round(100.0 * count(*) filter (
                              where status in ('approved','conditional')) / count(*), 2) end
                            from legal_reviews
                            where status in ('approved','conditional','rejected')
                              and completed_at between p_from and p_to),
    'case_aging',         coalesce((
                            select jsonb_object_agg(bucket, n)
                            from (select case
                                    when extract(epoch from (now()-created_at))/86400 < 1 then '0-1d'
                                    when extract(epoch from (now()-created_at))/86400 < 3 then '1-3d'
                                    when extract(epoch from (now()-created_at))/86400 < 7 then '3-7d'
                                    else '7d+' end as bucket, count(*) n
                                  from legal_reviews
                                  where is_current and status='pending'
                                  group by 1) x), '{}'::jsonb),
    'risk_distribution',  coalesce((
                            select jsonb_object_agg(risk_grade, n)
                            from (select risk_grade, count(*) n from legal_reviews
                                  where is_current and risk_grade is not null
                                    and created_at between p_from and p_to
                                  group by risk_grade) y), '{}'::jsonb),
    'officer_productivity', coalesce((
                            select jsonb_agg(jsonb_build_object(
                              'employee_code', e.employee_code,
                              'name', u.full_name,
                              'reviewed', z.n,
                              'approved', z.approved))
                            from (select reviewed_by, count(*) n,
                                         count(*) filter (where status in ('approved','conditional')) approved
                                  from legal_reviews
                                  where reviewed_by is not null
                                    and reviewed_at between p_from and p_to
                                  group by reviewed_by) z
                            join employees e on e.id = z.reviewed_by
                            join users u on u.id = e.user_id), '[]'::jsonb),
    'advocate_performance', coalesce((
                            select jsonb_agg(jsonb_build_object(
                              'advocate', pv.full_name,
                              'cases', w.n,
                              'avg_days', w.avg_days))
                            from (select panel_advocate_id, count(*) n,
                                         round(avg(extract(epoch from (completed_at - assigned_at))
                                                   / 86400.0), 2) avg_days
                                  from legal_reviews
                                  where panel_advocate_id is not null
                                    and completed_at between p_from and p_to
                                  group by panel_advocate_id) w
                            join panel_vendors pv on pv.id = w.panel_advocate_id), '[]'::jsonb)
  );
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 7. REPORT  (Phase 09 Step 14)
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function report_legal(
  p_from date default (current_date - 30),
  p_to   date default current_date
)
returns table (
  application_number text,
  property_code      text,
  property_type      text,
  city               text,
  customer_name      text,
  risk_grade         legal_risk_grade,
  status             approval_status,
  title_clear        boolean,
  has_litigation     boolean,
  has_existing_mortgage boolean,
  officer            text,
  advocate           text,
  opened_at          timestamptz,
  completed_at       timestamptz,
  turnaround_days    numeric
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select
    a.application_number, p.property_code, pt.name, ci.name,
    trim(coalesce(c.first_name,'') || ' ' || coalesce(c.last_name,'')),
    lr.risk_grade, lr.status, lr.title_clear, lr.has_litigation,
    lr.has_existing_mortgage,
    u.full_name, pv.full_name,
    lr.created_at, lr.completed_at,
    round(extract(epoch from (lr.completed_at - lr.created_at)) / 86400.0, 2)
  from legal_reviews lr
  join applications a on a.id = lr.application_id
  join properties p on p.id = lr.property_id
  join property_types pt on pt.id = p.property_type_id
  join customers c on c.id = a.customer_id
  left join cities ci on ci.id = p.city_id
  left join employees e on e.id = lr.reviewed_by
  left join users u on u.id = e.user_id
  left join panel_vendors pv on pv.id = lr.panel_advocate_id
  where lr.is_current
    and lr.created_at::date between p_from and p_to
  order by lr.created_at desc;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 8. GRANTS
-- ═══════════════════════════════════════════════════════════════════════════

grant execute on function open_legal_review(uuid,uuid,uuid,uuid) to authenticated;
grant execute on function assign_panel_advocate(uuid,uuid,text) to authenticated;
grant execute on function record_legal_scrutiny(uuid,boolean,boolean,smallint,boolean,boolean,boolean,boolean,text,boolean,boolean,boolean,boolean,text,boolean,text,boolean,boolean,boolean,boolean,boolean) to authenticated;
grant execute on function record_legal_opinion(uuid,legal_risk_grade,text,text,uuid) to authenticated;
grant execute on function legal_grade_guidance(legal_risk_grade) to authenticated;
grant execute on function decide_legal(uuid,text,text,text) to authenticated;
grant execute on function legal_queue(text,integer) to authenticated;
grant execute on function legal_dashboard(timestamptz,timestamptz) to authenticated;
grant execute on function report_legal(date,date) to authenticated;
