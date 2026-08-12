-- ═══════════════════════════════════════════════════════════════════════════
-- 0040 — PROPERTY TECHNICAL DEPARTMENT
-- Phase 09 · Steps 3, 8
-- ═══════════════════════════════════════════════════════════════════════════
-- Ref: Phase 9 "Property Technical Department"
--
-- Documented workflow:
--   Legal Clearance -> Technical File Received -> Panel Valuer Assigned
--   -> Site Visit Scheduled -> Property Inspection -> Measurement Verification
--   -> Photographs & GPS Capture -> Valuation Report
--   -> Technical Risk Assessment -> Technical Approval -> Banking
--
-- `technical_reviews` and `technical_review_photos` (Phase 04) already carry
-- every documented field.
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══════════════════════════════════════════════════════════════════════════
-- 1. OPEN A TECHNICAL REVIEW  (Phase 9: "Valuer Assignment - Same Day")
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function open_technical_review(
  p_application_id uuid,
  p_property_id    uuid,
  p_officer_id     uuid default null,
  p_valuer_id      uuid default null,
  p_is_reinspection boolean default false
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
  if not has_permission('technical','edit') then
    perform log_authorization_denial('api','missing_permission',null,'technical.edit',
                                     null,'application',p_application_id);
    perform raise_business_error('PERMISSION_DENIED','technical.edit is required');
  end if;

  if not exists (select 1 from application_properties
                 where application_id=p_application_id and property_id=p_property_id) then
    perform raise_business_error('INVALID_ASSIGNMENT',
      'That property is not attached to this application');
  end if;

  select id into v_company from companies where deleted_at is null
  order by created_at limit 1;
  select id into v_dept from departments where code='TECHNICAL' and company_id=v_company;

  select coalesce(max(version),0)+1 into v_version
  from technical_reviews
  where application_id=p_application_id and property_id=p_property_id;

  update technical_reviews set is_current = false
   where application_id=p_application_id and property_id=p_property_id and is_current;

  insert into technical_reviews (
    application_id, property_id, version, is_current, is_reinspection,
    assigned_to_id, panel_valuer_id, assigned_at,
    status, target_completion_at, created_by
  ) values (
    p_application_id, p_property_id, v_version, true, p_is_reinspection,
    p_officer_id, p_valuer_id,
    case when p_officer_id is not null or p_valuer_id is not null then now() end,
    'pending',
    -- Phase 9: site visit 1-2 days + report within 48h + review 1 day.
    add_working_days(now(), 3, v_company),
    coalesce(nullif(current_setting('app.current_user_id',true),'')::uuid, auth_user_id())
  )
  returning id into v_id;

  perform create_task(
    format('Technical inspection: %s',
           (select property_code from properties where id=p_property_id)),
    'generic', 'Site visit, measurement, photographs and valuation.',
    'application', p_application_id,
    p_officer_id, case when p_officer_id is null then v_dept end,
    'high', add_working_days(now(), 3, v_company), null, true);

  perform emit_event('property.technical_review_opened','property',p_property_id,
    jsonb_build_object(
      'review_id', v_id, 'version', v_version,
      'application_id', p_application_id,
      'is_reinspection', p_is_reinspection,
      'officer_id', p_officer_id, 'valuer_id', p_valuer_id),
    null, 'application', p_application_id);

  return v_id;
end;
$$;

create or replace function assign_panel_valuer(
  p_review_id uuid,
  p_valuer_id uuid,
  p_notes     text default null
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_rev technical_reviews%rowtype; v_vendor panel_vendors%rowtype;
begin
  if not has_permission('technical','edit') then
    perform raise_business_error('PERMISSION_DENIED','technical.edit is required');
  end if;

  select * into v_rev from technical_reviews where id=p_review_id;
  if not found then
    perform raise_business_error('INVALID_ASSIGNMENT','Unknown technical review');
  end if;

  select * into v_vendor from panel_vendors where id=p_valuer_id and deleted_at is null;
  if not found or v_vendor.vendor_type not in ('valuer','agency') then
    perform raise_business_error('INVALID_ASSIGNMENT',
      'That panel vendor is not an empanelled valuer');
  end if;
  if not v_vendor.is_active then
    perform raise_business_error('INVALID_ASSIGNMENT','Valuer is not active');
  end if;
  if v_vendor.empanelment_valid_till is not null
     and v_vendor.empanelment_valid_till < current_date then
    perform raise_business_error('INVALID_ASSIGNMENT',
      format('Valuer empanelment expired on %s', v_vendor.empanelment_valid_till));
  end if;

  update technical_reviews
     set panel_valuer_id = p_valuer_id, assigned_at = coalesce(assigned_at, now())
   where id = p_review_id;

  perform emit_event('property.valuer_assigned','property',v_rev.property_id,
    jsonb_build_object('review_id', p_review_id, 'valuer_id', p_valuer_id,
                       'valuer_name', v_vendor.full_name, 'notes', p_notes),
    null, 'application', v_rev.application_id);
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 2. SITE VISIT  (Phase 9: "Site Visit Scheduled" -> "Property Inspection")
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function schedule_site_visit(
  p_review_id uuid,
  p_scheduled_at timestamptz,
  p_notes text default null
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_rev technical_reviews%rowtype;
begin
  if not has_permission('technical','edit') then
    perform raise_business_error('PERMISSION_DENIED','technical.edit is required');
  end if;
  if p_scheduled_at < now() - interval '1 day' then
    perform raise_business_error('VALIDATION','Site visit cannot be scheduled in the past');
  end if;

  select * into v_rev from technical_reviews where id=p_review_id;
  if not found then
    perform raise_business_error('INVALID_ASSIGNMENT','Unknown technical review');
  end if;
  if v_rev.panel_valuer_id is null and v_rev.assigned_to_id is null then
    perform raise_business_error('WORKFLOW_BLOCKED',
      'Assign a valuer or officer before scheduling the visit');
  end if;

  update technical_reviews
     set site_visit_scheduled_at = p_scheduled_at
   where id = p_review_id;

  perform emit_event('property.site_visit_scheduled','property',v_rev.property_id,
    jsonb_build_object('review_id', p_review_id,
                       'scheduled_at', p_scheduled_at, 'notes', p_notes),
    null, 'application', v_rev.application_id);
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 3. RECORD INSPECTION  (Phase 9 §Technical Inspection Checklist)
-- ═══════════════════════════════════════════════════════════════════════════
-- Every parameter is a documented checklist item.

create or replace function record_site_inspection(
  p_review_id uuid,
  -- Site verification
  p_visit_latitude      numeric default null,
  p_visit_longitude     numeric default null,
  p_address_matched     boolean default null,
  p_road_access         boolean default null,
  p_access_road_width_ft numeric default null,
  p_encroachment_observed boolean default null,
  -- Measurements
  p_plot_area_sqft      numeric default null,
  p_builtup_area_sqft   numeric default null,
  p_carpet_area_sqft    numeric default null,
  p_construction_stage_percent numeric default null,
  -- Construction quality
  p_quality_foundation  quality_rating default null,
  p_quality_rcc         quality_rating default null,
  p_quality_brickwork   quality_rating default null,
  p_quality_roofing     quality_rating default null,
  p_quality_flooring    quality_rating default null,
  p_electrical_status   utility_status default null,
  p_plumbing_status     utility_status default null,
  -- Usage, neighbourhood, marketability
  p_occupancy           occupancy_status default null,
  p_neighbourhood       neighbourhood_grade default null,
  p_demand_rating       quality_rating default null,
  p_resale_potential    quality_rating default null,
  p_rental_potential    quality_rating default null
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_rev technical_reviews%rowtype;
begin
  if not has_permission('technical','edit') then
    perform raise_business_error('PERMISSION_DENIED','technical.edit is required');
  end if;

  select * into v_rev from technical_reviews where id=p_review_id for update;
  if not found then
    perform raise_business_error('INVALID_ASSIGNMENT','Unknown technical review');
  end if;
  if v_rev.status <> 'pending' then
    perform raise_business_error('APPROVAL_CLOSED',
      format('This review is already %s', v_rev.status));
  end if;

  update technical_reviews set
    site_visit_at              = coalesce(site_visit_at, now()),
    visit_latitude             = coalesce(p_visit_latitude, visit_latitude),
    visit_longitude            = coalesce(p_visit_longitude, visit_longitude),
    address_matched            = coalesce(p_address_matched, address_matched),
    road_access                = coalesce(p_road_access, road_access),
    access_road_width_ft       = coalesce(p_access_road_width_ft, access_road_width_ft),
    encroachment_observed      = coalesce(p_encroachment_observed, encroachment_observed),
    measured_plot_area_sqft    = coalesce(p_plot_area_sqft, measured_plot_area_sqft),
    measured_builtup_area_sqft = coalesce(p_builtup_area_sqft, measured_builtup_area_sqft),
    measured_carpet_area_sqft  = coalesce(p_carpet_area_sqft, measured_carpet_area_sqft),
    construction_stage_percent = coalesce(p_construction_stage_percent, construction_stage_percent),
    quality_foundation         = coalesce(p_quality_foundation, quality_foundation),
    quality_rcc                = coalesce(p_quality_rcc, quality_rcc),
    quality_brickwork          = coalesce(p_quality_brickwork, quality_brickwork),
    quality_roofing            = coalesce(p_quality_roofing, quality_roofing),
    quality_flooring           = coalesce(p_quality_flooring, quality_flooring),
    electrical_status          = coalesce(p_electrical_status, electrical_status),
    plumbing_status            = coalesce(p_plumbing_status, plumbing_status),
    occupancy                  = coalesce(p_occupancy, occupancy),
    neighbourhood              = coalesce(p_neighbourhood, neighbourhood),
    demand_rating              = coalesce(p_demand_rating, demand_rating),
    resale_potential           = coalesce(p_resale_potential, resale_potential),
    rental_potential           = coalesce(p_rental_potential, rental_potential),
    reviewed_by                = auth_employee_id(),
    reviewed_at                = now()
  where id = p_review_id;

  perform emit_event('property.inspection_completed','property',v_rev.property_id,
    jsonb_build_object(
      'review_id', p_review_id,
      'address_matched', p_address_matched,
      'encroachment_observed', p_encroachment_observed,
      'construction_stage_percent', p_construction_stage_percent),
    null, 'application', v_rev.application_id);
end;
$$;

-- ── Mandatory photographs (Phase 9 §Photographic Evidence) ─────────────────
-- Twelve angles are listed as mandatory.

create or replace function required_inspection_photos()
returns text[]
language sql
immutable
as $$
  select array[
    'front_elevation','rear_view','left_side','right_side',
    'interior','kitchen','bedroom','hall','staircase','terrace',
    'road_access','neighbourhood'];
$$;

create or replace function add_inspection_photo(
  p_review_id  uuid,
  p_photo_type text,
  p_storage_path text,
  p_document_id uuid default null,
  p_latitude   numeric default null,
  p_longitude  numeric default null,
  p_captured_at timestamptz default now()
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_id uuid; v_rev technical_reviews%rowtype;
begin
  if not has_permission('technical','edit') then
    perform raise_business_error('PERMISSION_DENIED','technical.edit is required');
  end if;

  select * into v_rev from technical_reviews where id=p_review_id;
  if not found then
    perform raise_business_error('INVALID_ASSIGNMENT','Unknown technical review');
  end if;

  insert into technical_review_photos (
    technical_review_id, photo_type, document_id, storage_path,
    captured_at, latitude, longitude, created_by
  ) values (
    p_review_id, p_photo_type, p_document_id, p_storage_path,
    p_captured_at, p_latitude, p_longitude,
    coalesce(nullif(current_setting('app.current_user_id',true),'')::uuid, auth_user_id())
  )
  returning id into v_id;

  return v_id;
end;
$$;

-- Which mandatory angles are still missing.
create or replace function missing_inspection_photos(p_review_id uuid)
returns text[]
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce(array_agg(t), '{}')
  from unnest(required_inspection_photos()) as t
  where not exists (
    select 1 from technical_review_photos p
    where p.technical_review_id = p_review_id and p.photo_type = t);
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 4. VALUATION  (Phase 9 §Property Valuation)
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function record_valuation(
  p_review_id        uuid,
  p_market_value     numeric,
  p_circle_rate_value numeric default null,
  p_land_value       numeric default null,
  p_construction_value numeric default null,
  p_distress_value   numeric default null,
  p_forced_sale_value numeric default null,
  p_insurance_value  numeric default null,
  p_eligible_value   numeric default null,
  p_report_document_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_rev  technical_reviews%rowtype;
  v_app  applications%rowtype;
  v_ltv  numeric;
begin
  if not has_permission('technical','edit') then
    perform raise_business_error('PERMISSION_DENIED','technical.edit is required');
  end if;
  if p_market_value is null or p_market_value <= 0 then
    perform raise_business_error('VALIDATION','Market value is required and must be positive');
  end if;
  -- Phase 04 CHECK also enforces this; failing here gives a usable message.
  if p_distress_value is not null and p_distress_value > p_market_value then
    perform raise_business_error('VALIDATION',
      'Distress value cannot exceed market value');
  end if;

  select * into v_rev from technical_reviews where id=p_review_id for update;
  if not found then
    perform raise_business_error('INVALID_ASSIGNMENT','Unknown technical review');
  end if;
  if v_rev.site_visit_at is null then
    perform raise_business_error('WORKFLOW_BLOCKED',
      'Record the site inspection before the valuation');
  end if;

  select * into v_app from applications where id = v_rev.application_id;

  update technical_reviews set
    circle_rate_value  = p_circle_rate_value,
    land_value         = p_land_value,
    construction_value = p_construction_value,
    market_value       = p_market_value,
    distress_value     = p_distress_value,
    forced_sale_value  = p_forced_sale_value,
    insurance_value    = p_insurance_value,
    eligible_value     = coalesce(p_eligible_value, p_market_value),
    report_document_id = coalesce(p_report_document_id, report_document_id)
  where id = p_review_id;

  -- Phase 9 §LTV Calculation: Market Value -> Eligible Property Value ->
  -- Requested Loan -> LTV. Reuses the Phase 08 function; not reimplemented.
  v_ltv := compute_ltv(v_app.requested_amount,
                       coalesce(p_eligible_value, p_market_value));

  -- The valuation is the authoritative property value from here on, so the
  -- application's declared figure is corrected to it.
  update applications
     set property_value = coalesce(p_eligible_value, p_market_value)
   where id = v_rev.application_id;

  perform emit_event('property.valuation_completed','property',v_rev.property_id,
    jsonb_build_object(
      'review_id', p_review_id,
      'market_value', p_market_value,
      'eligible_value', coalesce(p_eligible_value, p_market_value),
      'distress_value', p_distress_value,
      'recomputed_ltv_percent', v_ltv),
    null, 'application', v_rev.application_id);

  return jsonb_build_object(
    'market_value', p_market_value,
    'eligible_value', coalesce(p_eligible_value, p_market_value),
    'ltv_percent', v_ltv);
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 5. TECHNICAL DECISION  (Phase 9 §Technical Risk Grade)
-- ═══════════════════════════════════════════════════════════════════════════
--   T1 Excellent Property      -> Approve
--   T2 Minor Observations      -> Conditional Approval
--   T3 Moderate Technical Risk -> Hold
--   T4 High Technical Risk     -> Reject
-- Advisory, as with Legal: returned to the caller, never auto-applied.

create or replace function technical_grade_guidance(p_grade technical_risk_grade)
returns text
language sql
immutable
as $$
  select case p_grade
    when 'T1' then 'approve'
    when 'T2' then 'approve_with_conditions'
    when 'T3' then 'hold'
    when 'T4' then 'reject'
  end;
$$;

create or replace function decide_technical(
  p_review_id   uuid,
  p_decision    text,      -- approve | approve_with_conditions | reject | return | hold
  p_risk_grade  technical_risk_grade default null,
  p_notes       text default null,
  p_conditions  text default null,
  p_reason_code text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_rev    technical_reviews%rowtype;
  v_inst   uuid;
  v_reason uuid;
  v_status approval_status;
  v_res    jsonb := '{}'::jsonb;
  v_perm   text;
  v_missing text[];
  v_open_def integer;
begin
  if p_decision not in ('approve','approve_with_conditions','reject','return','hold') then
    perform raise_business_error('INVALID_STATUS_TRANSITION',
      format('Unknown technical decision: %s', p_decision));
  end if;

  v_perm := case when p_decision in ('approve','approve_with_conditions') then 'approve'
                 when p_decision = 'reject' then 'reject'
                 else 'edit' end;
  if not has_permission('technical', v_perm) then
    perform log_authorization_denial('api','missing_permission',null,
      'technical.' || v_perm, null, 'technical_review', p_review_id);
    perform raise_business_error('PERMISSION_DENIED',
      format('technical.%s is required', v_perm));
  end if;

  select * into v_rev from technical_reviews where id=p_review_id for update;
  if not found then
    perform raise_business_error('INVALID_ASSIGNMENT','Unknown technical review');
  end if;
  if v_rev.status <> 'pending' then
    perform raise_business_error('APPROVAL_CLOSED',
      format('This review is already %s', v_rev.status));
  end if;

  if p_decision in ('reject','return','hold')
     and (p_notes is null or btrim(p_notes) = '') then
    perform raise_business_error('REASON_REQUIRED',
      format('A note is required to %s a technical review', p_decision));
  end if;

  -- Approval preconditions. Phase 9 makes the site visit, valuation and the
  -- twelve photographs mandatory, so approving without them is refused rather
  -- than left to a checklist somebody may skip.
  if p_decision like 'approve%' then
    if v_rev.site_visit_at is null then
      perform raise_business_error('WORKFLOW_BLOCKED',
        'Cannot approve before the site inspection is recorded');
    end if;
    if v_rev.market_value is null then
      perform raise_business_error('WORKFLOW_BLOCKED',
        'Cannot approve before the valuation is recorded');
    end if;

    v_missing := missing_inspection_photos(p_review_id);
    if array_length(v_missing, 1) > 0 then
      perform raise_business_error('WORKFLOW_BLOCKED',
        format('Mandatory photographs missing: %s', array_to_string(v_missing, ', ')));
    end if;

    select count(*) into v_open_def from deficiencies
     where technical_review_id = p_review_id
       and is_blocking and deleted_at is null
       and status in ('open','sent','in_progress');
    if v_open_def > 0 then
      perform raise_business_error('WORKFLOW_BLOCKED',
        format('%s blocking deficiency(ies) are still open', v_open_def));
    end if;
  end if;

  if p_decision = 'approve_with_conditions'
     and coalesce(p_conditions, v_rev.conditions) is null then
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
        'A rejection reason code is required to decline on technical grounds');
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

  update technical_reviews
     set risk_grade = coalesce(p_risk_grade, risk_grade),
         conditions = coalesce(p_conditions, conditions),
         risk_observations = coalesce(p_notes, risk_observations),
         status = v_status,
         approved_by = case when p_decision like 'approve%' then auth_employee_id() end,
         approved_at = case when p_decision like 'approve%' then now() end,
         rejection_reason_id = case when p_decision='reject' then v_reason end,
         completed_at = case when p_decision like 'approve%' or p_decision='reject'
                             then now() end
   where id = p_review_id;

  update tasks
     set status='completed', completed_at=now(), completion_notes=p_notes
   where entity_type='application' and entity_id=v_rev.application_id
     and status in ('open','in_progress')
     and title like 'Technical inspection:%';

  select id into v_inst from workflow_instances
   where entity_type='application' and entity_id=v_rev.application_id and status='active';

  if v_inst is not null then
    if p_decision like 'approve%' then
      v_res := advance_workflow(v_inst, 'login_ready', 'forward', p_notes);
    elsif p_decision = 'reject' then
      v_res := advance_workflow(v_inst, 'rejected', 'reject', p_notes);
    elsif p_decision = 'return' then
      v_res := advance_workflow(v_inst, 'operations_review', 'backward', p_notes);
    end if;
  end if;

  perform emit_event(
    case p_decision
      when 'reject' then 'application.technical_rejected'
      when 'return' then 'property.technical_returned'
      when 'hold'   then 'property.technical_held'
      else 'application.technical_approved' end,
    'application', v_rev.application_id,
    jsonb_build_object(
      'review_id', p_review_id,
      'property_id', v_rev.property_id,
      'risk_grade', coalesce(p_risk_grade, v_rev.risk_grade),
      'decision', p_decision,
      'market_value', v_rev.market_value,
      'reason', p_notes));

  return v_res || jsonb_build_object('decision', p_decision, 'status', v_status);
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 6. TECHNICAL QUEUE
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function technical_queue(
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
  valuer_name        text,
  site_visit_scheduled_at timestamptz,
  site_visit_at      timestamptz,
  market_value       numeric,
  risk_grade         technical_risk_grade,
  status             approval_status,
  photos_missing     integer,
  target_completion_at timestamptz,
  is_overdue         boolean,
  is_reinspection    boolean,
  created_at         timestamptz
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select
    tr.id, a.id, a.application_number,
    p.id, p.property_code, pt.name,
    trim(coalesce(c.first_name,'') || ' ' || coalesce(c.last_name,'')),
    u.full_name, pv.full_name,
    tr.site_visit_scheduled_at, tr.site_visit_at,
    tr.market_value, tr.risk_grade, tr.status,
    coalesce(array_length(missing_inspection_photos(tr.id), 1), 0),
    tr.target_completion_at,
    (tr.target_completion_at is not null and tr.target_completion_at < now()
     and tr.completed_at is null),
    tr.is_reinspection,
    tr.created_at
  from technical_reviews tr
  join applications a on a.id = tr.application_id
  join properties p on p.id = tr.property_id
  join property_types pt on pt.id = p.property_type_id
  join customers c on c.id = a.customer_id
  left join employees e on e.id = tr.assigned_to_id
  left join users u on u.id = e.user_id
  left join panel_vendors pv on pv.id = tr.panel_valuer_id
  where tr.is_current
    and a.deleted_at is null
    and case p_scope
      when 'mine'              then tr.assigned_to_id = auth_employee_id() and tr.status='pending'
      when 'department'        then tr.status = 'pending'
      when 'pending_inspection' then tr.status='pending' and tr.site_visit_at is null
      when 'pending_valuation' then tr.status='pending' and tr.site_visit_at is not null
                                    and tr.market_value is null
      when 'pending_report'    then tr.status='pending' and tr.market_value is not null
      when 'scheduled'         then tr.site_visit_scheduled_at is not null and tr.site_visit_at is null
      when 'urgent'            then tr.status='pending'
                                    and (tr.target_completion_at < now()
                                         or a.priority in ('high','urgent'))
      when 'approved'          then tr.status in ('approved','conditional')
      when 'rejected'          then tr.status = 'rejected'
      when 'reinspection'      then tr.is_reinspection
      when 'correction'        then exists (
                                     select 1 from deficiencies d
                                     where d.technical_review_id = tr.id
                                       and d.status in ('open','sent','in_progress'))
      when 'completed'         then tr.completed_at is not null
      else true
    end
  order by
    (tr.target_completion_at is not null and tr.target_completion_at < now()) desc,
    tr.site_visit_scheduled_at nulls last,
    tr.created_at
  limit greatest(1, least(p_limit, 200));
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 7. TECHNICAL DASHBOARD
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function technical_dashboard(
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
    'pending_inspections', (select count(*) from technical_reviews
                             where is_current and status='pending' and site_visit_at is null),
    'completed_visits',    (select count(*) from technical_reviews
                             where site_visit_at between p_from and p_to),
    'pending_valuation',   (select count(*) from technical_reviews
                             where is_current and status='pending'
                               and site_visit_at is not null and market_value is null),
    'valuation_reports',   (select count(*) from technical_reviews
                             where market_value is not null
                               and reviewed_at between p_from and p_to),
    'rejected_properties', (select count(*) from technical_reviews
                             where status='rejected' and completed_at between p_from and p_to),
    'overdue',             (select count(*) from technical_reviews
                             where is_current and status='pending'
                               and target_completion_at < now()),
    'reinspections',       (select count(*) from technical_reviews
                             where is_reinspection and created_at between p_from and p_to),
    'avg_inspection_days', (select round(avg(
                              extract(epoch from (site_visit_at - assigned_at)) / 86400.0), 2)
                             from technical_reviews
                             where site_visit_at between p_from and p_to
                               and assigned_at is not null),
    'avg_total_days',      (select round(avg(
                              extract(epoch from (completed_at - created_at)) / 86400.0), 2)
                             from technical_reviews
                             where completed_at between p_from and p_to),
    'risk_distribution',   coalesce((
                             select jsonb_object_agg(risk_grade, n)
                             from (select risk_grade, count(*) n from technical_reviews
                                   where is_current and risk_grade is not null
                                     and created_at between p_from and p_to
                                   group by risk_grade) x), '{}'::jsonb),
    'valuer_performance',  coalesce((
                             select jsonb_agg(jsonb_build_object(
                               'valuer', pv.full_name,
                               'inspections', y.n,
                               'avg_days_to_visit', y.avg_days))
                             from (select panel_valuer_id, count(*) n,
                                          round(avg(extract(epoch from (site_visit_at - assigned_at))
                                                    / 86400.0), 2) avg_days
                                   from technical_reviews
                                   where panel_valuer_id is not null
                                     and site_visit_at between p_from and p_to
                                   group by panel_valuer_id) y
                             join panel_vendors pv on pv.id = y.panel_valuer_id), '[]'::jsonb)
  );
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 8. REPORTS
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function report_technical(
  p_from date default (current_date - 30),
  p_to   date default current_date
)
returns table (
  application_number text,
  property_code      text,
  property_type      text,
  city               text,
  customer_name      text,
  site_visit_at      timestamptz,
  market_value       numeric,
  distress_value     numeric,
  eligible_value     numeric,
  ltv_percent        numeric,
  risk_grade         technical_risk_grade,
  status             approval_status,
  officer            text,
  valuer             text,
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
    tr.site_visit_at, tr.market_value, tr.distress_value, tr.eligible_value,
    compute_ltv(a.requested_amount, coalesce(tr.eligible_value, tr.market_value)),
    tr.risk_grade, tr.status,
    u.full_name, pv.full_name,
    round(extract(epoch from (tr.completed_at - tr.created_at)) / 86400.0, 2)
  from technical_reviews tr
  join applications a on a.id = tr.application_id
  join properties p on p.id = tr.property_id
  join property_types pt on pt.id = p.property_type_id
  join customers c on c.id = a.customer_id
  left join cities ci on ci.id = p.city_id
  left join employees e on e.id = tr.reviewed_by
  left join users u on u.id = e.user_id
  left join panel_vendors pv on pv.id = tr.panel_valuer_id
  where tr.is_current and tr.created_at::date between p_from and p_to
  order by tr.created_at desc;
$$;

-- Inspection report: visit logistics and completeness.
create or replace function report_inspections(
  p_from date default (current_date - 30),
  p_to   date default current_date
)
returns table (
  application_number text,
  property_code      text,
  valuer             text,
  scheduled_at       timestamptz,
  visited_at         timestamptz,
  days_to_visit      numeric,
  address_matched    boolean,
  encroachment       boolean,
  photos_captured    bigint,
  photos_missing     integer,
  construction_stage_percent numeric,
  is_reinspection    boolean
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select
    a.application_number, p.property_code, pv.full_name,
    tr.site_visit_scheduled_at, tr.site_visit_at,
    round(extract(epoch from (tr.site_visit_at - tr.assigned_at)) / 86400.0, 2),
    tr.address_matched, tr.encroachment_observed,
    (select count(*) from technical_review_photos ph where ph.technical_review_id = tr.id),
    coalesce(array_length(missing_inspection_photos(tr.id), 1), 0),
    tr.construction_stage_percent, tr.is_reinspection
  from technical_reviews tr
  join applications a on a.id = tr.application_id
  join properties p on p.id = tr.property_id
  left join panel_vendors pv on pv.id = tr.panel_valuer_id
  where tr.is_current and tr.created_at::date between p_from and p_to
  order by tr.site_visit_at desc nulls last;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 9. GRANTS
-- ═══════════════════════════════════════════════════════════════════════════

grant execute on function open_technical_review(uuid,uuid,uuid,uuid,boolean) to authenticated;
grant execute on function assign_panel_valuer(uuid,uuid,text) to authenticated;
grant execute on function schedule_site_visit(uuid,timestamptz,text) to authenticated;
grant execute on function record_site_inspection(uuid,numeric,numeric,boolean,boolean,numeric,boolean,numeric,numeric,numeric,numeric,quality_rating,quality_rating,quality_rating,quality_rating,quality_rating,utility_status,utility_status,occupancy_status,neighbourhood_grade,quality_rating,quality_rating,quality_rating) to authenticated;
grant execute on function required_inspection_photos() to authenticated;
grant execute on function add_inspection_photo(uuid,text,text,uuid,numeric,numeric,timestamptz) to authenticated;
grant execute on function missing_inspection_photos(uuid) to authenticated;
grant execute on function record_valuation(uuid,numeric,numeric,numeric,numeric,numeric,numeric,numeric,numeric,uuid) to authenticated;
grant execute on function technical_grade_guidance(technical_risk_grade) to authenticated;
grant execute on function decide_technical(uuid,text,technical_risk_grade,text,text,text) to authenticated;
grant execute on function technical_queue(text,integer) to authenticated;
grant execute on function technical_dashboard(timestamptz,timestamptz) to authenticated;
grant execute on function report_technical(date,date) to authenticated;
grant execute on function report_inspections(date,date) to authenticated;
