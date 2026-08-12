-- ═══════════════════════════════════════════════════════════════════════════
-- 0042 — PROPERTY MANAGEMENT, SEARCH & PHASE 09 CONFIGURATION
-- Phase 09 · Steps 4, 10, 11, 12
-- ═══════════════════════════════════════════════════════════════════════════
-- `emit_event()` raises EVENT_TYPE_UNKNOWN on an unregistered code, and
-- `change_status()` raises on an unregistered transition. Every event and every
-- status move introduced by 0039–0041 must be catalogued here, or the Legal,
-- Technical and Deficiency engines fail at runtime rather than at build time.
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══════════════════════════════════════════════════════════════════════════
-- 1. PROPERTY MANAGEMENT  (Phase 09 Step 4)
-- ═══════════════════════════════════════════════════════════════════════════

-- Duplicate detection runs BEFORE insert, because the same collateral pledged
-- twice is a fraud signal, not a data-entry annoyance. Ref: Phase 8/9 risk
-- controls, "blacklisted / duplicate property database".
create or replace function find_duplicate_properties(
  p_registration_number text default null,
  p_survey_number       text default null,
  p_state_id            uuid default null,
  p_address_line1       text default null,
  p_pincode             char(6) default null
)
returns table (
  property_id     uuid,
  property_code   text,
  match_basis     text,
  confidence      text,
  address         text,
  is_blacklisted  boolean,
  linked_applications bigint
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  with candidates as (
    -- A registration number is unique in the sub-registrar's records, so an
    -- exact match is the same property, not a similar one.
    select p.id, p.property_code, 'registration_number'::text as basis,
           'exact'::text as conf, p.address_line1, p.is_blacklisted
    from properties p
    where p.deleted_at is null
      and p_registration_number is not null
      and p.registration_number = p_registration_number

    union
    select p.id, p.property_code, 'survey_number', 'exact',
           p.address_line1, p.is_blacklisted
    from properties p
    where p.deleted_at is null
      and p_survey_number is not null and p_state_id is not null
      and p.survey_number = p_survey_number
      and p.state_id = p_state_id

    union
    -- Fuzzy address match within a pincode. Trigram similarity, so
    -- "12/A MG Road" and "12-A, M.G. Road" collide as they should.
    select p.id, p.property_code, 'address_similarity', 'probable',
           p.address_line1, p.is_blacklisted
    from properties p
    where p.deleted_at is null
      and p_address_line1 is not null and p_pincode is not null
      and p.pincode = p_pincode
      and similarity(p.address_line1, p_address_line1) > 0.6
  )
  select c.id, c.property_code, c.basis, c.conf, c.address_line1, c.is_blacklisted,
         (select count(*) from application_properties ap where ap.property_id = c.id)
  from candidates c
  order by case c.conf when 'exact' then 1 else 2 end, c.property_code;
$$;

create or replace function register_property(
  p_property_type_code text,
  p_address_line1      text,
  p_city_id            uuid default null,
  p_state_id           uuid default null,
  p_pincode            char(6) default null,
  p_ownership_type     property_ownership_type default null,
  p_stage              property_stage default null,
  p_survey_number      text default null,
  p_plot_number        text default null,
  p_registration_number text default null,
  p_plot_area_sqft     numeric default null,
  p_builtup_area_sqft  numeric default null,
  p_carpet_area_sqft   numeric default null,
  p_age_years          smallint default null,
  p_occupancy          occupancy_status default null,
  p_builder_name       text default null,
  p_project_name       text default null,
  p_allow_duplicate    boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_id      uuid;
  v_company uuid;
  v_type    uuid;
  v_code    text;
  v_dupes   jsonb;
  v_black   integer;
begin
  if not (has_permission('properties','create') or has_permission('applications','edit')) then
    perform log_authorization_denial('api','missing_permission',null,
                                     'properties.create',null,'property',null);
    perform raise_business_error('PERMISSION_DENIED','properties.create is required');
  end if;

  select id into v_type from property_types
   where code = p_property_type_code and is_active;
  if v_type is null then
    perform raise_business_error('VALIDATION',
      format('Unknown property type: %s', p_property_type_code));
  end if;

  select id into v_company from companies where deleted_at is null
  order by created_at limit 1;

  select jsonb_agg(to_jsonb(d)) into v_dupes
  from find_duplicate_properties(p_registration_number, p_survey_number,
                                 p_state_id, p_address_line1, p_pincode) d;

  if v_dupes is not null then
    select count(*) into v_black
    from find_duplicate_properties(p_registration_number, p_survey_number,
                                   p_state_id, p_address_line1, p_pincode) d
    where d.is_blacklisted;

    -- A blacklisted match is never overridable from here. Clearing it is a
    -- separate, permissioned act.
    if v_black > 0 then
      perform raise_business_error('DUPLICATE_RECORD',
        'This property matches a blacklisted property and cannot be registered');
    end if;
    if not p_allow_duplicate then
      perform raise_business_error('DUPLICATE_RECORD',
        format('Matches %s existing property record(s). Review before proceeding.',
               jsonb_array_length(v_dupes)));
    end if;
  end if;

  select 'PROP-' || lpad((count(*) + 1)::text, 6, '0') into v_code
  from properties where company_id = v_company;

  insert into properties (
    company_id, property_code, property_type_id, ownership_type, stage,
    address_line1, city_id, state_id, pincode,
    survey_number, plot_number, registration_number,
    plot_area_sqft, builtup_area_sqft, carpet_area_sqft,
    age_years, occupancy, builder_name, project_name, created_by
  ) values (
    v_company, v_code, v_type, p_ownership_type, p_stage,
    p_address_line1, p_city_id, p_state_id, p_pincode,
    p_survey_number, p_plot_number, p_registration_number,
    p_plot_area_sqft, p_builtup_area_sqft, p_carpet_area_sqft,
    p_age_years, p_occupancy, p_builder_name, p_project_name, auth_user_id()
  )
  returning id into v_id;

  perform emit_event('property.registered','property',v_id,
    jsonb_build_object(
      'property_code', v_code, 'address', p_address_line1,
      'property_type', p_property_type_code,
      'duplicate_matches', coalesce(v_dupes, '[]'::jsonb)));

  return v_id;
end;
$$;

create or replace function link_property_to_application(
  p_application_id uuid,
  p_property_id    uuid,
  p_role           text default 'primary_collateral',
  p_declared_value numeric default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_id uuid; v_code text; v_black boolean;
begin
  if not has_permission('applications','edit') then
    perform raise_business_error('PERMISSION_DENIED','applications.edit is required');
  end if;

  select property_code, is_blacklisted into v_code, v_black
  from properties where id = p_property_id and deleted_at is null;
  if not found then
    perform raise_business_error('INVALID_ASSIGNMENT','Unknown property');
  end if;
  if v_black then
    perform raise_business_error('VALIDATION',
      'A blacklisted property cannot be pledged as collateral');
  end if;

  insert into application_properties (application_id, property_id, role,
                                      declared_value, created_by)
  values (p_application_id, p_property_id, p_role, p_declared_value, auth_user_id())
  on conflict (application_id, property_id) do update
    set role = excluded.role,
        declared_value = coalesce(excluded.declared_value,
                                  application_properties.declared_value)
  returning id into v_id;

  perform emit_event('property.linked','application',p_application_id,
    jsonb_build_object('property_id', p_property_id, 'property_code', v_code,
                       'role', p_role, 'declared_value', p_declared_value));
  return v_id;
end;
$$;

create or replace function blacklist_property(
  p_property_id uuid,
  p_reason      text,
  p_blacklist   boolean default true
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_open integer; v_code text;
begin
  -- Blacklisting invalidates collateral across every file that uses it, so it
  -- sits with approval authority, not with whoever can edit a property.
  if not (has_permission('properties','approve') or is_super_admin()) then
    perform log_authorization_denial('api','missing_permission',null,
                                     'properties.approve',null,'property',p_property_id);
    perform raise_business_error('PERMISSION_DENIED',
      'properties.approve is required to change blacklist status');
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    perform raise_business_error('REASON_REQUIRED','A reason is mandatory');
  end if;

  update properties
     set is_blacklisted = p_blacklist,
         blacklist_reason = case when p_blacklist then p_reason else null end,
         updated_by = auth_user_id(), updated_at = now()
   where id = p_property_id and deleted_at is null
  returning property_code into v_code;
  if v_code is null then
    perform raise_business_error('INVALID_ASSIGNMENT','Unknown property');
  end if;

  -- Live files secured by this property must be surfaced, not silently left.
  select count(*) into v_open
  from application_properties ap
  join applications a on a.id = ap.application_id
  where ap.property_id = p_property_id
    and a.stage not in ('rejected','cancelled','closed','fully_disbursed',
                        'commission_processed','customer_handover');

  perform emit_event(
    case when p_blacklist then 'property.blacklisted' else 'property.blacklist_cleared' end,
    'property', p_property_id,
    jsonb_build_object('property_code', v_code, 'reason', p_reason,
                       'affected_open_applications', v_open));
end;
$$;

-- ── Property 360 (Phase 09 Step 4: complete property record) ───────────────
create or replace function property_detail(p_property_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    'property', to_jsonb(p) - 'company_id',
    'property_type', pt.name,
    'city', ct.name, 'state', st.name,
    'owners', coalesce((select jsonb_agg(jsonb_build_object(
                  'name', o.owner_name, 'share_percent', o.share_percent,
                  'is_applicant', o.is_applicant) order by o.owner_name)
                from property_owners o where o.property_id = p.id), '[]'::jsonb),
    'applications', coalesce((select jsonb_agg(jsonb_build_object(
                  'application_id', a.id, 'number', a.application_number,
                  'stage', a.stage, 'role', ap.role,
                  'declared_value', ap.declared_value) order by a.created_at desc)
                from application_properties ap
                join applications a on a.id = ap.application_id
                where ap.property_id = p.id), '[]'::jsonb),
    'legal_reviews', coalesce((select jsonb_agg(jsonb_build_object(
                  'id', lr.id, 'status', lr.status, 'risk_grade', lr.risk_grade,
                  'version', lr.version, 'is_current', lr.is_current)
                  order by lr.version desc)
                from legal_reviews lr where lr.property_id = p.id), '[]'::jsonb),
    'technical_reviews', coalesce((select jsonb_agg(jsonb_build_object(
                  'id', tr.id, 'status', tr.status, 'risk_grade', tr.risk_grade,
                  'version', tr.version, 'is_current', tr.is_current,
                  'market_value', tr.market_value)
                  order by tr.version desc)
                from technical_reviews tr where tr.property_id = p.id), '[]'::jsonb),
    'documents', coalesce((select jsonb_agg(jsonb_build_object(
                  'id', d.id, 'title', d.title, 'status', d.status,
                  'type', dt.name) order by d.created_at)
                from documents d
                join document_types dt on dt.id = d.document_type_id
                where d.property_id = p.id and d.deleted_at is null), '[]'::jsonb)
  )
  from properties p
  join property_types pt on pt.id = p.property_type_id
  left join cities ct on ct.id = p.city_id
  left join states st on st.id = p.state_id
  where p.id = p_property_id and p.deleted_at is null;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 2. SEARCH & FILTER  (Phase 09 Step 12)
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function search_properties(
  p_query          text default null,
  p_property_type  text default null,
  p_city_id        uuid default null,
  p_state_id       uuid default null,
  p_pincode        char(6) default null,
  p_stage          property_stage default null,
  p_blacklisted    boolean default null,
  p_legal_status   text default null,
  p_technical_status text default null,
  p_limit          integer default 50
)
returns table (
  property_id      uuid,
  property_code    text,
  property_type    text,
  address          text,
  city             text,
  pincode          char(6),
  stage            property_stage,
  is_blacklisted   boolean,
  legal_status     text,
  legal_grade      legal_risk_grade,
  technical_status text,
  technical_grade  technical_risk_grade,
  market_value     numeric,
  applications     bigint
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select
    p.id, p.property_code, pt.name, p.address_line1, ct.name, p.pincode,
    p.stage, p.is_blacklisted,
    lr.status::text, lr.risk_grade,
    tr.status::text, tr.risk_grade,
    -- Valuation lives on the technical review itself; there is no separate
    -- valuations table.
    tr.market_value,
    (select count(*) from application_properties ap where ap.property_id = p.id)
  from properties p
  join property_types pt on pt.id = p.property_type_id
  left join cities ct on ct.id = p.city_id
  left join legal_reviews lr on lr.property_id = p.id and lr.is_current
  left join technical_reviews tr on tr.property_id = p.id and tr.is_current
  where p.deleted_at is null
    and (p_query is null
         or p.property_code ilike '%' || p_query || '%'
         or p.address_line1 ilike '%' || p_query || '%'
         or p.survey_number = p_query
         or p.registration_number = p_query
         or p.project_name ilike '%' || p_query || '%')
    and (p_property_type is null or pt.code = p_property_type)
    and (p_city_id is null or p.city_id = p_city_id)
    and (p_state_id is null or p.state_id = p_state_id)
    and (p_pincode is null or p.pincode = p_pincode)
    and (p_stage is null or p.stage = p_stage)
    and (p_blacklisted is null or p.is_blacklisted = p_blacklisted)
    and (p_legal_status is null or lr.status::text = p_legal_status)
    and (p_technical_status is null or tr.status::text = p_technical_status)
  order by p.property_code
  limit greatest(1, least(p_limit, 200));
$$;

-- Combined verification queue (Phase 09 Step 7) — Legal and Technical in one
-- list, because a coordinator works the file, not the department.
create or replace function verification_queue(
  p_scope text default 'pending',
  p_limit integer default 50
)
returns table (
  review_type        text,
  review_id          uuid,
  application_id     uuid,
  application_number text,
  customer_name      text,
  property_code      text,
  status             text,
  risk_grade         text,
  assigned_to        text,
  panel_member       text,
  sla_due_at         timestamptz,
  is_overdue         boolean,
  open_deficiencies  bigint,
  days_pending       numeric
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  with legal as (
    select 'legal'::text rt, lr.id rid, lr.application_id, lr.property_id,
           lr.status::text st, lr.risk_grade::text rg, lr.assigned_to_id emp,
           lr.panel_advocate_id panel, lr.target_completion_at due, lr.created_at
    from legal_reviews lr where lr.is_current
  ),
  technical as (
    select 'technical'::text, tr.id, tr.application_id, tr.property_id,
           tr.status::text, tr.risk_grade::text, tr.assigned_to_id,
           tr.panel_valuer_id, tr.target_completion_at, tr.created_at
    from technical_reviews tr where tr.is_current
  ),
  merged as (select * from legal union all select * from technical)
  select
    m.rt, m.rid, m.application_id, a.application_number,
    trim(coalesce(c.first_name,'') || ' ' || coalesce(c.last_name,'')),
    p.property_code, m.st, m.rg,
    u.full_name, pm.full_name, m.due,
    (m.due is not null and m.due < now()
     and m.st not in ('approved','rejected')),
    (select count(*) from deficiencies d
      where d.application_id = m.application_id and d.deleted_at is null
        and d.is_blocking and d.status in ('open','sent','in_progress')),
    round(extract(epoch from (now() - m.created_at)) / 86400.0, 2)
  from merged m
  join applications a on a.id = m.application_id
  join customers c on c.id = a.customer_id
  left join properties p on p.id = m.property_id
  left join employees e on e.id = m.emp
  left join users u on u.id = e.user_id
  left join panel_vendors pm on pm.id = m.panel
  where case p_scope
    when 'pending'   then m.st not in ('approved','rejected')
    when 'mine'      then m.emp = auth_employee_id()
                          and m.st not in ('approved','rejected')
    when 'unassigned'then m.emp is null and m.st not in ('approved','rejected')
    when 'overdue'   then m.due < now() and m.st not in ('approved','rejected')
    when 'legal'     then m.rt = 'legal' and m.st not in ('approved','rejected')
    when 'technical' then m.rt = 'technical' and m.st not in ('approved','rejected')
    when 'completed' then m.st in ('approved','rejected')
    else true
  end
  order by
    (m.due is not null and m.due < now()) desc,
    m.due nulls last, m.created_at
  limit greatest(1, least(p_limit, 200));
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 3. EVENT TYPES emitted by Phase 09  (0039, 0040, 0041, this file)
-- ═══════════════════════════════════════════════════════════════════════════

insert into event_types (
  code, name, domain, entity_type,
  writes_timeline, timeline_template, timeline_icon, timeline_severity, is_broadcast
) values
  -- Legal (0039)
  ('property.legal_review_opened', 'Legal review opened', 'legal', 'application',
   true, 'Legal verification started', 'Scale', 'info', true),
  ('property.advocate_assigned', 'Advocate assigned', 'legal', 'application',
   true, 'Panel advocate {advocate_name} assigned', 'UserCheck', 'info', true),
  ('property.legal_scrutiny_recorded', 'Title scrutiny recorded', 'legal', 'application',
   true, 'Title scrutiny completed', 'FileSearch', 'info', true),
  ('property.legal_opinion_recorded', 'Legal opinion recorded', 'legal', 'application',
   true, 'Legal opinion issued - risk grade {risk_grade}', 'Gavel', 'info', true),
  ('property.legal_returned', 'Legal review returned', 'legal', 'application',
   true, 'Legal returned the file: {notes}', 'Undo2', 'warning', true),
  ('property.legal_held', 'Legal review on hold', 'legal', 'application',
   true, 'Legal put the file on hold: {notes}', 'PauseCircle', 'warning', true),

  -- Technical (0040)
  ('property.technical_review_opened', 'Technical review opened', 'technical', 'application',
   true, 'Technical verification started', 'Ruler', 'info', true),
  ('property.valuer_assigned', 'Valuer assigned', 'technical', 'application',
   true, 'Panel valuer {valuer_name} assigned', 'UserCheck', 'info', true),
  ('property.site_visit_scheduled', 'Site visit scheduled', 'technical', 'application',
   true, 'Site visit scheduled for {scheduled_at}', 'CalendarClock', 'info', true),
  ('property.inspection_completed', 'Site inspection completed', 'technical', 'application',
   true, 'Site inspection completed', 'ClipboardCheck', 'info', true),
  ('property.valuation_completed', 'Valuation completed', 'technical', 'application',
   true, 'Valuation completed - market value {market_value}', 'IndianRupee', 'info', true),
  ('property.technical_returned', 'Technical review returned', 'technical', 'application',
   true, 'Technical returned the file: {notes}', 'Undo2', 'warning', true),
  ('property.technical_held', 'Technical review on hold', 'technical', 'application',
   true, 'Technical put the file on hold: {notes}', 'PauseCircle', 'warning', true),

  -- Property management (this file). Property master data is owned by
  -- Operations; `event_types_domain` has no 'property' domain, and the Legal
  -- and Technical domains describe the verification of a property, not its
  -- registration.
  ('property.registered', 'Property registered', 'operations', 'property',
   true, 'Property {property_code} registered', 'Home', 'info', false),
  ('property.linked', 'Property linked to application', 'operations', 'application',
   true, 'Property {property_code} pledged as {role}', 'Link', 'info', true),
  ('property.blacklisted', 'Property blacklisted', 'operations', 'property',
   true, 'Property {property_code} blacklisted: {reason}', 'Ban', 'error', true),
  ('property.blacklist_cleared', 'Property blacklist cleared', 'operations', 'property',
   true, 'Blacklist cleared on {property_code}', 'CircleCheck', 'success', true),

  -- Document verification (0041)
  ('document.review_started', 'Document review started', 'document', 'document',
   false, null, null, null, false),
  ('document.correction_requested', 'Document correction requested', 'document', 'document',
   true, 'Correction requested on {document_type}: {notes}', 'PenLine', 'warning', true),

  -- Deficiencies (0041)
  ('deficiency.raised', 'Deficiency raised', 'document', 'application',
   true, 'Deficiency {deficiency_number} raised: {title}', 'AlertTriangle', 'warning', true),
  ('deficiency.correction_requested', 'Correction request sent', 'document', 'application',
   true, '{count} deficiency correction(s) sent to the customer', 'Send', 'warning', true),
  ('deficiency.resolved', 'Deficiency resolved', 'document', 'application',
   true, 'Deficiency {deficiency_number} resolved', 'CheckCircle2', 'success', true),
  ('deficiency.waived', 'Deficiency waived', 'document', 'application',
   true, 'Deficiency {deficiency_number} waived: {reason}', 'ShieldOff', 'warning', true),
  ('deficiency.escalated', 'Deficiency escalated', 'document', 'application',
   true, 'Deficiency {deficiency_number} overdue by {overdue_hours}h', 'TrendingUp', 'error', true)
on conflict (code) do update
  set name = excluded.name,
      writes_timeline = excluded.writes_timeline,
      timeline_template = excluded.timeline_template,
      timeline_icon = excluded.timeline_icon,
      timeline_severity = excluded.timeline_severity;

-- ═══════════════════════════════════════════════════════════════════════════
-- 4. NOTIFICATION RULES  (Phase 09 Step 11)
-- ═══════════════════════════════════════════════════════════════════════════
-- Ref: Phase 09 Step 11 — Legal team, Technical team, Assigned employee,
--      Customer, Partner, Management.

insert into notification_rules (
  code, name, event_pattern,
  notify_actor, notify_assignee, notify_assignee_manager,
  notify_entity_customer, notify_entity_partner,
  notify_role_codes, notify_payload_path,
  notify_pending_approvers, notify_requester,
  channels, priority
) values
  -- Panel members are external; they are told by e-mail, not in-app.
  ('legal_advocate_assigned', 'Advocate assigned to a file',
   'property.advocate_assigned', false, true, false, false, false,
   null, null, false, false, '{in_app,email}', 'high'),

  ('tech_valuer_assigned', 'Valuer assigned to a file',
   'property.valuer_assigned', false, true, false, false, false,
   null, null, false, false, '{in_app,email}', 'high'),

  -- The customer must be at the property for the visit, so they and the
  -- sourcing partner both need it.
  ('site_visit_scheduled', 'Site visit scheduled',
   'property.site_visit_scheduled', false, true, false, true, true,
   null, null, false, false, '{in_app,email,sms}', 'high'),

  ('legal_cleared', 'Legal verification cleared',
   'application.legal_approved', false, true, false, false, true,
   null, null, false, false, '{in_app}', 'high'),

  ('legal_declined', 'Legal verification failed',
   'application.legal_rejected', false, true, true, true, true,
   null, null, false, false, '{in_app,email}', 'urgent'),

  ('legal_returned', 'Legal returned the file',
   'property.legal_returned', false, true, false, false, false,
   null, null, false, false, '{in_app}', 'high'),

  ('technical_cleared', 'Technical verification cleared',
   'application.technical_approved', false, true, false, false, true,
   null, null, false, false, '{in_app}', 'high'),

  ('technical_declined', 'Technical verification failed',
   'application.technical_rejected', false, true, true, true, true,
   null, null, false, false, '{in_app,email}', 'urgent'),

  ('technical_returned', 'Technical returned the file',
   'property.technical_returned', false, true, false, false, false,
   null, null, false, false, '{in_app}', 'high'),

  ('valuation_done', 'Valuation completed',
   'property.valuation_completed', false, true, true, false, false,
   null, null, false, false, '{in_app}', 'medium'),

  -- A blacklisting affects every open file on that property, so it goes to
  -- management by role rather than to one assignee.
  ('property_blacklisted', 'Property blacklisted',
   'property.blacklisted', false, false, false, false, false,
   '{head_credit,head_operations,coo}', null, false, false,
   '{in_app,email}', 'urgent'),

  ('deficiency_raised_n', 'Deficiency raised',
   'deficiency.raised', false, true, false, false, false,
   null, null, false, false, '{in_app}', 'medium'),

  ('deficiency_sent', 'Correction request sent to customer',
   'deficiency.correction_requested', false, true, false, true, true,
   null, null, false, false, '{in_app,email,sms}', 'high'),

  -- Escalation also goes to Operations by ROLE, not only to the assignee. An
  -- escalation that reaches nobody because the file happens to be unowned is
  -- the one case where the mechanism must not depend on assignment.
  ('deficiency_overdue', 'Deficiency overdue',
   'deficiency.escalated', false, true, true, false, false,
   '{head_operations}', null, false, false, '{in_app,email}', 'urgent'),

  ('document_correction', 'Document correction required',
   'document.correction_requested', false, true, false, true, false,
   null, null, false, false, '{in_app,email}', 'high')
on conflict (code) do nothing;

-- ═══════════════════════════════════════════════════════════════════════════
-- 5. STATUS TRANSITIONS
-- ═══════════════════════════════════════════════════════════════════════════
-- The `document` domain gains the correction_required state added in 0041.

insert into status_transitions (status_domain, from_status, to_status,
                                requires_reason, is_terminal, sort_order)
values
  ('document', 'uploaded',            'correction_required', true,  false, 44),
  ('document', 'under_review',        'correction_required', true,  false, 45),
  ('document', 'correction_required', 'uploaded',            false, false, 51),
  ('document', 'correction_required', 'rejected',            true,  false, 52),
  ('document', 'correction_required', 'approved',            false, false, 53)
on conflict do nothing;

-- ═══════════════════════════════════════════════════════════════════════════
-- 6. BUSINESS ERROR CODES
-- ═══════════════════════════════════════════════════════════════════════════
-- `raise_business_error()` refuses an unregistered code, so a gap in this table
-- turns a handled business rule into an internal error. Phase 06 registered
-- twenty codes but neither a plain field-validation failure nor a duplicate
-- record — both of which the property module needs.

insert into business_error_codes (code, http_status, sqlstate, user_message,
                                  developer_hint, category, is_retryable)
values
  ('VALIDATION', 422, '22023',
   'Some of the details supplied are not valid.',
   'A field-level precondition failed. The message carries the specific field.',
   'validation', false),
  ('DUPLICATE_RECORD', 409, '23505',
   'A matching record already exists.',
   'find_duplicate_properties() matched an existing row. Review before overriding.',
   'validation', false)
on conflict (code) do nothing;

-- ═══════════════════════════════════════════════════════════════════════════
-- 7. TASK TYPES for the verification departments
-- ═══════════════════════════════════════════════════════════════════════════

insert into task_types (code, name, description, default_priority, default_sla_hours)
values
  ('legal_scrutiny',    'Legal title scrutiny',
   'Examine the title chain, encumbrance and approvals for the property.', 'high', 48),
  ('technical_valuation','Technical valuation',
   'Inspect the property, capture photographs and produce a valuation.', 'high', 48),
  ('site_visit',        'Conduct site visit',
   'Attend the property and complete the inspection checklist.', 'high', 24),
  ('collect_document',  'Collect document',
   'Obtain a missing or corrected document from the customer.', 'medium', 48)
on conflict (code) do nothing;

-- ═══════════════════════════════════════════════════════════════════════════
-- 8. REASON CODES for verification outcomes
-- ═══════════════════════════════════════════════════════════════════════════
-- Ref: Phase 9 §Legal Risk Assessment and §Technical Risk Assessment. The
-- documents describe grades and outcomes but never enumerate reasons; these are
-- the minimum set implied by the scrutiny checklist. Flagged as MB-23 for
-- client confirmation.

insert into reason_codes (reason_type, code, name, description, requires_note, sort_order)
values
  ('rejection','TITLE_DEFECT','Defective title',
   'The title chain is broken, disputed or unmarketable.', true, 200),
  ('rejection','ENCUMBRANCE','Subsisting encumbrance',
   'The EC discloses a charge that has not been released.', true, 201),
  ('rejection','LITIGATION','Property under litigation',
   'The property is the subject of pending proceedings.', true, 202),
  ('rejection','UNAPPROVED_CONSTRUCTION','Unapproved construction',
   'Construction deviates from the sanctioned plan beyond tolerance.', true, 203),
  ('rejection','NON_MARKETABLE','Non-marketable property',
   'Location, access or nature makes the property unsaleable.', true, 204),
  ('rejection','VALUATION_SHORTFALL','Valuation shortfall',
   'Assessed value does not support the requested loan at policy LTV.', true, 205),
  ('rejection','BLACKLISTED_PROPERTY','Blacklisted property',
   'The property appears on the blacklist.', true, 206),
  ('query','DOC_MISSING','Document not received',
   'A mandatory document has not been provided.', false, 210),
  ('query','DOC_ILLEGIBLE','Document unreadable',
   'The copy provided cannot be read.', false, 211),
  ('query','DOC_EXPIRED','Document expired',
   'The document provided is out of date.', false, 212),
  ('hold','AWAITING_ADVOCATE','Awaiting panel advocate',
   'Held pending the panel advocate report.', false, 220),
  ('hold','AWAITING_VALUER','Awaiting panel valuer',
   'Held pending the panel valuer report.', false, 221)
on conflict (reason_type, code) do nothing;

-- ═══════════════════════════════════════════════════════════════════════════
-- 9. GRANTS
-- ═══════════════════════════════════════════════════════════════════════════

grant execute on function find_duplicate_properties(text,text,uuid,text,char) to authenticated;
grant execute on function register_property(text,text,uuid,uuid,char,property_ownership_type,property_stage,text,text,text,numeric,numeric,numeric,smallint,occupancy_status,text,text,boolean) to authenticated;
grant execute on function link_property_to_application(uuid,uuid,text,numeric) to authenticated;
grant execute on function blacklist_property(uuid,text,boolean) to authenticated;
grant execute on function property_detail(uuid) to authenticated;
grant execute on function search_properties(text,text,uuid,uuid,char,property_stage,boolean,text,text,integer) to authenticated;
grant execute on function verification_queue(text,integer) to authenticated;

-- ═══════════════════════════════════════════════════════════════════════════
-- 10. INTEGRITY ASSERTION
-- ═══════════════════════════════════════════════════════════════════════════
-- Phase 06's E20 finding: a notification rule that resolves to nobody is valid
-- SQL and useless behaviour. Phase 08 added the same guard for its events. The
-- equivalent here is stricter: assert that every event code emitted by the
-- Phase 09 engines is registered, because an unregistered code is a runtime
-- failure, not a silent one.

do $$
declare
  v_missing text[];
begin
  select array_agg(code order by code) into v_missing
  from (values
    ('property.legal_review_opened'),('property.advocate_assigned'),
    ('property.legal_scrutiny_recorded'),('property.legal_opinion_recorded'),
    ('property.legal_returned'),('property.legal_held'),
    ('property.technical_review_opened'),('property.valuer_assigned'),
    ('property.site_visit_scheduled'),('property.inspection_completed'),
    ('property.valuation_completed'),('property.technical_returned'),
    ('property.technical_held'),
    ('property.registered'),('property.linked'),
    ('property.blacklisted'),('property.blacklist_cleared'),
    ('document.verified'),('document.rejected'),
    ('document.review_started'),('document.correction_requested'),
    ('deficiency.raised'),('deficiency.correction_requested'),
    ('deficiency.resolved'),('deficiency.waived'),('deficiency.escalated'),
    ('application.legal_approved'),('application.legal_rejected'),
    ('application.technical_approved'),('application.technical_rejected')
  ) as required(code)
  where not exists (select 1 from event_types et where et.code = required.code);

  if v_missing is not null then
    raise exception 'Phase 09 event types not registered: %', array_to_string(v_missing, ', ');
  end if;

  -- Every rule added by this file must resolve to at least one recipient
  -- channel, or it is dead configuration.
  select array_agg(code order by code) into v_missing
  from notification_rules
  where code in ('legal_advocate_assigned','tech_valuer_assigned','site_visit_scheduled',
                 'legal_cleared','legal_declined','legal_returned','technical_cleared',
                 'technical_declined','technical_returned','valuation_done',
                 'property_blacklisted','deficiency_raised_n','deficiency_sent',
                 'deficiency_overdue','document_correction')
    and not (notify_actor or notify_assignee or notify_assignee_manager
             or notify_entity_customer or notify_entity_partner
             or notify_pending_approvers or notify_requester
             or notify_role_codes is not null or notify_payload_path is not null);

  if v_missing is not null then
    raise exception 'Notification rules with no recipients: %', array_to_string(v_missing, ', ');
  end if;

  raise notice 'Phase 09 configuration verified.';
end;
$$;
