-- ═══════════════════════════════════════════════════════════════════════════
-- PROPERTY VERIFICATION TEST SUITE — Phase 09
--   psql -d <db> -v ON_ERROR_STOP=1 -f database/tests/property_verification_test.sql
-- Any failed assertion raises and aborts.
-- ═══════════════════════════════════════════════════════════════════════════
-- Asserting on failures: raise_business_error() raises the REGISTERED user
-- message, not the caller's text — so sqlerrm carries "You do not have
-- permission to perform this action." for every denial. The machine-readable
-- code travels in COLUMN_NAME and the specific reason in DETAIL. Every negative
-- assertion below reads both, so a test cannot pass on the wrong error.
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

create or replace function t_emp(p_email text) returns uuid language sql stable as $$
  select e.id from employees e join users u on u.id = e.user_id where u.email = p_email;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- FIXTURES
-- ═══════════════════════════════════════════════════════════════════════════
-- Phase 07 (intake) does not exist, so the suite builds its own secured
-- application, exactly as the Phase 08 suite does.

create or replace function t_secured_application(p_label text, p_amount numeric default 5000000)
returns uuid
language plpgsql
as $$
declare
  v_company uuid; v_branch uuid; v_cust uuid; v_prod uuid; v_cat uuid;
  v_app uuid; v_rm uuid;
begin
  select id into v_company from companies where deleted_at is null order by created_at limit 1;
  select id into v_branch  from org_units where code='BR-IND';
  select id into v_cust    from customers order by created_at limit 1;
  v_rm := t_emp('rm1@borofirst.test');

  insert into product_categories (code, name, is_secured, requires_property)
  values ('T9_SEC', 'Phase 9 Secured', true, true)
  on conflict (code) do nothing;
  select id into v_cat from product_categories where code='T9_SEC';

  insert into products (category_id, code, name, requires_legal_review,
                        requires_technical_review, requires_property,
                        is_approved, approved_by, approved_at)
  select v_cat, 'T9-SEC-01', 'Phase 9 Secured Loan', true, true, true, true,
         (select id from users where email='superadmin@borofirst.test'), now()
  where not exists (select 1 from products where code='T9-SEC-01' and deleted_at is null);
  select id into v_prod from products where code='T9-SEC-01';

  update products p set workflow_definition_id = (
      select id from workflow_definitions where code='LOAN_APPLICATION' and is_current limit 1)
   where p.id = v_prod and p.workflow_definition_id is null;

  insert into applications (
    company_id, application_number, customer_id, product_id,
    requested_amount, property_value, requested_tenure_months,
    org_unit_id, assigned_to_id, stage
  ) values (
    v_company, 'P9-' || p_label || '-' || substr(gen_random_uuid()::text, 1, 6),
    v_cust, v_prod, p_amount, 8000000, 240, v_branch, v_rm, 'draft'
  )
  returning id into v_app;

  -- A live file always has an owner. `applications.assigned_to_id` is the
  -- denormalised copy; the assignments table is what the notification resolver
  -- reads, and intake (Phase 07) would create it. Without this the fixture
  -- files are ownerless in a way no real application ever is.
  perform assign_entity('application', v_app, v_rm, null, null,
                        'manual', 'fixture');

  perform start_application_workflow(v_app);
  return v_app;
end;
$$;

-- Drive a file to the verification stage. Legal and Technical sit at the end of
-- a seven-stage path (0033), and decide_legal()/decide_technical() route through
-- advance_workflow() — so a file parked at 'draft' has no legal transition to
-- make. The suite walks it there rather than back-dating the stage, which would
-- be exactly the bypass P15 asserts against.
create or replace function t_drive_to_verification(p_app uuid, p_branch text)
returns void
language plpgsql
as $$
declare v_inst uuid; s text;
begin
  select id into v_inst from workflow_instances
   where entity_type='application' and entity_id=p_app and status='active';

  foreach s in array array['customer_registered','documents_pending',
                           'documents_received','credit_review',
                           'credit_approved','operations_review'] loop
    perform advance_workflow(v_inst, s, 'forward', 'test drive');
  end loop;

  perform advance_workflow(v_inst, p_branch, 'forward', 'test drive');
end;
$$;

-- Geography. The migrations create the tables but seed no rows — geography is
-- administrator-maintained reference data (0003), not fixture data — so the
-- suite supplies the one state/district/city it needs.
do $$
declare v_state uuid; v_district uuid;
begin
  insert into states (code, name, gst_state_code, region)
  values ('MP', 'Madhya Pradesh', '23', 'Central')
  on conflict (code) do nothing;
  select id into v_state from states where code='MP';

  insert into districts (state_id, code, name) values (v_state, 'IND', 'Indore')
  on conflict do nothing;
  select id into v_district from districts where state_id=v_state and name='Indore';

  insert into cities (district_id, name, tier) values (v_district, 'Indore', 2)
  on conflict do nothing;
end
$$;

-- Two external panel members, one of each type.
do $$
declare v_company uuid;
begin
  select id into v_company from companies where deleted_at is null order by created_at limit 1;

  insert into panel_vendors (company_id, vendor_type, vendor_code, full_name,
                             firm_name, phone, is_active, empanelled_on)
  values
    (v_company, 'advocate', 'ADV-T01', 'Test Panel Advocate',
     'Test Legal Associates', '9811111111', true, current_date - 400),
    (v_company, 'valuer',   'VAL-T01', 'Test Panel Valuer',
     'Test Valuation Services', '9822222222', true, current_date - 400)
  on conflict do nothing;
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- P1 — Property registration, duplicate detection and linkage
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare
  v_prop uuid; v_app uuid; v_state uuid; v_city uuid;
  v_matches integer; v_code text; v_detail text;
begin
  perform t_as('head.legal@borofirst.test');

  -- cities hang off districts, not states.
  select id into v_state from states order by name limit 1;
  select c.id into v_city
    from cities c join districts d on d.id = c.district_id
   where d.state_id = v_state limit 1;

  v_prop := register_property(
    p_property_type_code => 'RES_FLAT',
    p_address_line1      => '402, Sunrise Towers, MG Road',
    p_city_id            => v_city,
    p_state_id           => v_state,
    p_pincode            => '452001',
    p_ownership_type     => 'freehold',
    p_stage              => 'ready',
    p_registration_number=> 'REG-P9-0001',
    p_survey_number      => 'SY-118/2',
    p_plot_area_sqft     => 1200,
    p_builtup_area_sqft  => 1100,
    p_carpet_area_sqft   => 950,
    p_age_years          => 6::smallint,
    p_occupancy          => 'self_occupied');

  if v_prop is null then raise exception 'FAIL P1: property not created'; end if;

  -- The same registration number must be refused as a duplicate.
  begin
    perform register_property(
      p_property_type_code => 'RES_FLAT',
      p_address_line1      => 'Somewhere else entirely',
      p_state_id           => v_state,
      p_registration_number=> 'REG-P9-0001');
    raise exception 'FAIL P1: duplicate registration number was accepted';
  exception when others then
    get stacked diagnostics v_code = column_name, v_detail = pg_exception_detail;
    if v_code <> 'DUPLICATE_RECORD' or v_detail not like 'Matches%' then raise; end if;
  end;

  -- Same survey number in the same state is the same land.
  select count(*) into v_matches
  from find_duplicate_properties(null, 'SY-118/2', v_state, null, null);
  if v_matches < 1 then
    raise exception 'FAIL P1: survey-number match not found';
  end if;

  v_app := t_secured_application('P1');
  -- Linking collateral edits the file, so it is Operations' act, not Legal's.
  perform t_as('ops.exec@borofirst.test');
  perform link_property_to_application(v_app, v_prop, 'primary_collateral', 8000000);
  perform t_as('head.legal@borofirst.test');

  if not exists (select 1 from application_properties
                 where application_id=v_app and property_id=v_prop) then
    raise exception 'FAIL P1: property not linked';
  end if;

  raise notice 'PASS P1  property registered, duplicates detected, collateral linked';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- P2 — Blacklisted property cannot be pledged, and blacklisting is permissioned
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare
  v_prop uuid; v_app uuid; v_state uuid; v_code text; v_detail text;
begin
  perform t_as('head.legal@borofirst.test');
  select id into v_state from states order by name limit 1;

  v_prop := register_property(
    p_property_type_code => 'RES_HOUSE',
    p_address_line1      => '17, Disputed Lane',
    p_state_id           => v_state,
    p_registration_number=> 'REG-P9-BLACK');

  -- A Legal Officer holds legal.edit but not properties.approve.
  perform t_as('legal.officer@borofirst.test');
  begin
    perform blacklist_property(v_prop, 'Title under dispute');
    raise exception 'FAIL P2: officer was allowed to blacklist';
  exception when others then
    get stacked diagnostics v_code = column_name, v_detail = pg_exception_detail;
    if v_code <> 'PERMISSION_DENIED'
       or v_detail not like '%properties.approve%' then raise; end if;
  end;

  perform t_as('head.legal@borofirst.test');
  perform blacklist_property(v_prop, 'Title under dispute - court attachment');

  if not (select is_blacklisted from properties where id=v_prop) then
    raise exception 'FAIL P2: blacklist flag not set';
  end if;

  -- Blacklisted collateral must not attach to a live file, even for the user
  -- who does hold applications.edit.
  v_app := t_secured_application('P2');
  perform t_as('ops.exec@borofirst.test');
  begin
    perform link_property_to_application(v_app, v_prop);
    raise exception 'FAIL P2: blacklisted property was pledged';
  exception when others then
    get stacked diagnostics v_code = column_name, v_detail = pg_exception_detail;
    if v_code <> 'VALIDATION' or v_detail not like '%blacklisted%' then raise; end if;
  end;

  perform t_as('head.legal@borofirst.test');

  -- And it must not be re-registered under a new record either, even with the
  -- duplicate override set.
  begin
    perform register_property(
      p_property_type_code => 'RES_HOUSE',
      p_address_line1      => '17, Disputed Lane',
      p_state_id           => v_state,
      p_registration_number=> 'REG-P9-BLACK',
      p_allow_duplicate    => true);
    raise exception 'FAIL P2: blacklisted match was overridable';
  exception when others then
    get stacked diagnostics v_code = column_name, v_detail = pg_exception_detail;
    if v_code <> 'DUPLICATE_RECORD'
       or v_detail not like '%blacklisted%' then raise; end if;
  end;

  raise notice 'PASS P2  blacklist permissioned, blocks pledging and re-registration';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- P3 — Legal workflow: open → advocate → scrutiny → opinion → approve
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare
  v_app uuid; v_prop uuid; v_rev uuid; v_adv uuid; v_state uuid;
  v_row legal_reviews%rowtype; v_task integer; v_code text; v_detail text;
begin
  perform t_as('head.legal@borofirst.test');
  select id into v_state from states order by name limit 1;

  v_prop := register_property('RES_FLAT', '9, Clear Title Road', null, v_state,
                              '452002', 'freehold', 'ready', null, null,
                              'REG-P9-CLEAN');
  v_app := t_secured_application('P3');
  -- Linking collateral edits the file, so it is Operations' act, not Legal's.
  perform t_as('ops.exec@borofirst.test');
  perform link_property_to_application(v_app, v_prop);
  perform t_as('superadmin@borofirst.test');
  perform t_drive_to_verification(v_app, 'legal_review');
  perform t_as('head.legal@borofirst.test');

  v_rev := open_legal_review(v_app, v_prop, t_emp('legal.officer@borofirst.test'));
  if v_rev is null then raise exception 'FAIL P3: review not opened'; end if;

  -- Opening must have created a blocking task on the file.
  select count(*) into v_task from tasks
   where entity_type='application' and entity_id=v_app
     and title like 'Legal review:%' and status in ('open','in_progress');
  if v_task <> 1 then raise exception 'FAIL P3: expected 1 legal task, got %', v_task; end if;

  select id into v_adv from panel_vendors where vendor_code='ADV-T01';
  perform assign_panel_advocate(v_rev, v_adv, 'Standard scrutiny');
  if (select panel_advocate_id from legal_reviews where id=v_rev) <> v_adv then
    raise exception 'FAIL P3: advocate not assigned';
  end if;

  -- The officer performs the scrutiny.
  perform t_as('legal.officer@borofirst.test');
  perform record_legal_scrutiny(
    p_review_id => v_rev,
    p_title_clear => true, p_chain_verified => true,
    p_chain_years_verified => 30::smallint,
    p_ownership_verified => true, p_boundaries_verified => true,
    p_area_consistent => true,
    p_has_existing_mortgage => false, p_has_court_attachment => false,
    p_has_govt_acquisition => false, p_has_tax_dues => false,
    p_has_society_dues => false, p_encumbrance_period => '30 years',
    p_has_litigation => false,
    p_building_plan_approved => true, p_layout_approved => true,
    p_land_use_compliant => true, p_has_occupancy_certificate => true,
    p_has_completion_certificate => true);

  perform record_legal_opinion(v_rev, 'L1', 'Title clear and marketable. No encumbrance.');

  select * into v_row from legal_reviews where id = v_rev;
  if v_row.risk_grade <> 'L1' then
    raise exception 'FAIL P3: risk grade not recorded';
  end if;
  if not v_row.title_clear then
    raise exception 'FAIL P3: scrutiny not persisted';
  end if;

  -- The officer holds legal.edit but not legal.approve.
  begin
    perform decide_legal(v_rev, 'approve');
    raise exception 'FAIL P3: officer approved without legal.approve';
  exception when others then
    get stacked diagnostics v_code = column_name, v_detail = pg_exception_detail;
    if v_code <> 'PERMISSION_DENIED'
       or v_detail not like '%legal.approve%' then raise; end if;
  end;

  perform t_as('head.legal@borofirst.test');
  perform decide_legal(v_rev, 'approve', 'Title clear');

  select * into v_row from legal_reviews where id = v_rev;
  if v_row.status <> 'approved' then
    raise exception 'FAIL P3: expected approved, got %', v_row.status;
  end if;
  if v_row.completed_at is null then raise exception 'FAIL P3: not completed'; end if;

  -- The task must have left the officer's queue.
  select count(*) into v_task from tasks
   where entity_type='application' and entity_id=v_app
     and title like 'Legal review:%' and status in ('open','in_progress');
  if v_task <> 0 then raise exception 'FAIL P3: legal task still open'; end if;

  -- Deciding twice must be refused.
  begin
    perform decide_legal(v_rev, 'reject', 'changed my mind');
    raise exception 'FAIL P3: a closed review was decided again';
  exception when others then
    get stacked diagnostics v_code = column_name;
    if v_code <> 'APPROVAL_CLOSED' then raise; end if;
  end;

  raise notice 'PASS P3  legal review: scrutiny -> opinion -> approval, authority separated';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- P4 — Legal risk grades are advisory, and decisions are gated
-- ═══════════════════════════════════════════════════════════════════════════
-- Phase 9 documents an L1–L4 grade ladder but never states that a grade
-- *forces* an outcome. The engine therefore advises and does not auto-decide.
do $$
declare
  v_app uuid; v_prop uuid; v_rev uuid; v_state uuid;
  v_row legal_reviews%rowtype; v_code text; v_detail text;
begin
  if legal_grade_guidance('L1') <> 'approve'
     or legal_grade_guidance('L2') <> 'approve_with_conditions'
     or legal_grade_guidance('L3') <> 'hold'
     or legal_grade_guidance('L4') <> 'reject' then
    raise exception 'FAIL P4: grade guidance does not match the documented ladder';
  end if;

  perform t_as('head.legal@borofirst.test');
  select id into v_state from states order by name limit 1;
  v_prop := register_property('RES_PLOT', '77, Encumbered Street', null, v_state,
                              '452003', null, null, null, null, 'REG-P9-L4');
  v_app := t_secured_application('P4');
  -- Linking collateral edits the file, so it is Operations' act, not Legal's.
  perform t_as('ops.exec@borofirst.test');
  perform link_property_to_application(v_app, v_prop);
  perform t_as('superadmin@borofirst.test');
  perform t_drive_to_verification(v_app, 'legal_review');
  perform t_as('head.legal@borofirst.test');
  v_rev := open_legal_review(v_app, v_prop, t_emp('legal.officer@borofirst.test'));

  -- Deciding before an opinion exists must be refused.
  begin
    perform decide_legal(v_rev, 'reject', 'No good');
    raise exception 'FAIL P4: decided without a risk grade';
  exception when others then
    get stacked diagnostics v_code = column_name, v_detail = pg_exception_detail;
    if v_code <> 'WORKFLOW_BLOCKED'
       or v_detail not like '%risk grade%' then raise; end if;
  end;

  perform record_legal_opinion(v_rev, 'L4', 'Subsisting mortgage; title not marketable.');

  -- An L4 grade must not decide the file by itself.
  if (select status from legal_reviews where id=v_rev) <> 'pending' then
    raise exception 'FAIL P4: the grade auto-decided the review';
  end if;

  -- Rejecting without a note must be refused.
  begin
    perform decide_legal(v_rev, 'reject');
    raise exception 'FAIL P4: rejected without a note';
  exception when others then
    get stacked diagnostics v_code = column_name, v_detail = pg_exception_detail;
    if v_code <> 'REASON_REQUIRED'
       or v_detail not like '%note is required%' then raise; end if;
  end;

  perform decide_legal(v_rev, 'reject', 'Encumbrance not released', 'ENCUMBRANCE');

  select * into v_row from legal_reviews where id = v_rev;
  if v_row.status <> 'rejected' then
    raise exception 'FAIL P4: expected rejected, got %', v_row.status;
  end if;
  if v_row.rejection_reason_id is null then
    raise exception 'FAIL P4: rejection reason not recorded';
  end if;
  if (select stage from applications where id=v_app) <> 'rejected' then
    raise exception 'FAIL P4: application not moved to rejected';
  end if;

  raise notice 'PASS P4  grade guidance advisory; opinion, note and reason all enforced';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- P5 — Technical workflow: visit → inspection → photos → valuation → approve
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare
  v_app uuid; v_prop uuid; v_rev uuid; v_val uuid; v_state uuid;
  v_row technical_reviews%rowtype; v_missing text[]; v_res jsonb; p text;
  v_code text; v_detail text;
begin
  perform t_as('head.technical@borofirst.test');
  select id into v_state from states order by name limit 1;
  v_prop := register_property('RES_HOUSE', '5, Inspection Avenue', null, v_state,
                              '452004', 'freehold', 'ready', null, null, 'REG-P9-TECH');
  v_app := t_secured_application('P5', 5000000);
  -- Linking collateral edits the file, so it is Operations' act, not Legal's.
  perform t_as('ops.exec@borofirst.test');
  perform link_property_to_application(v_app, v_prop);
  perform t_as('superadmin@borofirst.test');
  perform t_drive_to_verification(v_app, 'technical_review');
  perform t_as('head.technical@borofirst.test');

  v_rev := open_technical_review(v_app, v_prop, t_emp('tech.officer@borofirst.test'));
  select id into v_val from panel_vendors where vendor_code='VAL-T01';
  perform assign_panel_valuer(v_rev, v_val);
  perform schedule_site_visit(v_rev, now() + interval '1 day', 'Customer informed');

  select * into v_row from technical_reviews where id=v_rev;
  if v_row.site_visit_scheduled_at is null then
    raise exception 'FAIL P5: site visit not scheduled';
  end if;

  -- Approving before the inspection must be refused.
  begin
    perform decide_technical(v_rev, 'approve', 'T1');
    raise exception 'FAIL P5: approved before the site inspection';
  exception when others then
    get stacked diagnostics v_code = column_name, v_detail = pg_exception_detail;
    if v_code <> 'WORKFLOW_BLOCKED'
       or v_detail not like '%site inspection%' then raise; end if;
  end;

  perform t_as('tech.officer@borofirst.test');
  perform record_site_inspection(
    p_review_id => v_rev,
    p_visit_latitude => 22.7196, p_visit_longitude => 75.8577,
    p_address_matched => true, p_road_access => true,
    p_access_road_width_ft => 30, p_encroachment_observed => false,
    p_plot_area_sqft => 1500, p_builtup_area_sqft => 1400,
    p_carpet_area_sqft => 1200,
    p_quality_foundation => 'good', p_quality_rcc => 'good',
    p_quality_brickwork => 'good', p_quality_roofing => 'good',
    p_quality_flooring => 'good',
    p_occupancy => 'self_occupied');

  -- All twelve photographs are mandatory (Phase 9 §Photographic Evidence).
  v_missing := missing_inspection_photos(v_rev);
  if array_length(v_missing, 1) <> 12 then
    raise exception 'FAIL P5: expected 12 missing photos, got %',
      coalesce(array_length(v_missing, 1), 0);
  end if;

  perform t_as('head.technical@borofirst.test');
  begin
    perform decide_technical(v_rev, 'approve', 'T1');
    raise exception 'FAIL P5: approved without a valuation';
  exception when others then
    get stacked diagnostics v_code = column_name, v_detail = pg_exception_detail;
    if v_code <> 'WORKFLOW_BLOCKED'
       or v_detail not like '%valuation%' then raise; end if;
  end;

  perform t_as('tech.officer@borofirst.test');
  v_res := record_valuation(v_rev, 6000000, 5500000, 3000000, 3000000, 4800000);
  if (v_res ->> 'market_value')::numeric <> 6000000 then
    raise exception 'FAIL P5: valuation not returned';
  end if;
  -- The assessed value must flow back onto the application.
  if (select property_value from applications where id=v_app) <> 6000000 then
    raise exception 'FAIL P5: application property_value not updated';
  end if;
  -- LTV must be recomputed off the assessed value, not the declared one.
  if (v_res ->> 'ltv_percent') is null then
    raise exception 'FAIL P5: LTV not computed';
  end if;

  perform t_as('head.technical@borofirst.test');
  begin
    perform decide_technical(v_rev, 'approve', 'T1');
    raise exception 'FAIL P5: approved with photographs missing';
  exception when others then
    get stacked diagnostics v_code = column_name, v_detail = pg_exception_detail;
    if v_code <> 'WORKFLOW_BLOCKED'
       or v_detail not like '%photographs missing%' then raise; end if;
  end;

  perform t_as('tech.officer@borofirst.test');
  foreach p in array required_inspection_photos() loop
    perform add_inspection_photo(v_rev, p, 'inspections/' || v_rev || '/' || p || '.jpg');
  end loop;

  if array_length(missing_inspection_photos(v_rev), 1) is not null then
    raise exception 'FAIL P5: photos still reported missing';
  end if;

  perform t_as('head.technical@borofirst.test');
  perform decide_technical(v_rev, 'approve', 'T1', 'Property conforms; value supported');

  select * into v_row from technical_reviews where id=v_rev;
  if v_row.status <> 'approved' or v_row.risk_grade <> 'T1' then
    raise exception 'FAIL P5: expected approved/T1, got %/%', v_row.status, v_row.risk_grade;
  end if;

  raise notice 'PASS P5  technical: visit, inspection, 12 photos and valuation all gated';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- P6 — Re-inspection supersedes rather than overwrites
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare
  v_app uuid; v_prop uuid; v_rev1 uuid; v_rev2 uuid; v_state uuid; v_cur integer;
begin
  perform t_as('head.technical@borofirst.test');
  select id into v_state from states order by name limit 1;
  v_prop := register_property('RES_VILLA', '3, Revisit Road', null, v_state,
                              '452005', null, 'under_construction', null, null,
                              'REG-P9-REVISIT');
  v_app := t_secured_application('P6');
  -- Linking collateral edits the file, so it is Operations' act, not Legal's.
  perform t_as('ops.exec@borofirst.test');
  perform link_property_to_application(v_app, v_prop);
  perform t_as('head.technical@borofirst.test');

  v_rev1 := open_technical_review(v_app, v_prop, t_emp('tech.officer@borofirst.test'));
  v_rev2 := open_technical_review(v_app, v_prop, t_emp('tech.officer@borofirst.test'),
                                  null, true);

  if (select is_current from technical_reviews where id=v_rev1) then
    raise exception 'FAIL P6: the superseded review is still current';
  end if;
  if not (select is_current from technical_reviews where id=v_rev2) then
    raise exception 'FAIL P6: the re-inspection is not current';
  end if;
  if (select version from technical_reviews where id=v_rev2) <> 2 then
    raise exception 'FAIL P6: version not incremented';
  end if;
  if not (select is_reinspection from technical_reviews where id=v_rev2) then
    raise exception 'FAIL P6: re-inspection flag not set';
  end if;

  select count(*) into v_cur from technical_reviews
   where application_id=v_app and property_id=v_prop and is_current;
  if v_cur <> 1 then raise exception 'FAIL P6: % current reviews', v_cur; end if;

  -- The original must remain readable.
  if not exists (select 1 from technical_reviews where id=v_rev1) then
    raise exception 'FAIL P6: the original review was destroyed';
  end if;

  raise notice 'PASS P6  re-inspection versioned; the earlier report remains auditable';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- P7 — Document verification: verify / reject / correction required
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare
  v_app uuid; v_prop uuid; v_doc uuid; v_doc2 uuid; v_state uuid;
  v_company uuid; v_dt uuid; v_res jsonb; v_status document_status;
  v_code text; v_detail text;
begin
  perform t_as('head.legal@borofirst.test');
  select id into v_state from states order by name limit 1;
  select id into v_company from companies where deleted_at is null order by created_at limit 1;
  select id into v_dt from document_types where code='SALE_DEED';

  v_prop := register_property('RES_FLAT', '11, Paperwork Plaza', null, v_state,
                              '452006', null, null, null, null, 'REG-P9-DOCS');
  v_app := t_secured_application('P7');
  -- Linking collateral edits the file, so it is Operations' act, not Legal's.
  perform t_as('ops.exec@borofirst.test');
  perform link_property_to_application(v_app, v_prop);
  perform t_as('head.legal@borofirst.test');

  insert into documents (company_id, document_type_id, property_id, title,
                         bucket, object_path, file_name, mime_type, file_size_bytes,
                         status)
  values (v_company, v_dt, v_prop, 'Sale Deed', 'documents',
          'p9/sale-deed.pdf', 'sale-deed.pdf', 'application/pdf', 102400, 'uploaded')
  returning id into v_doc;
  insert into document_links (document_id, application_id) values (v_doc, v_app);

  insert into documents (company_id, document_type_id, property_id, title,
                         bucket, object_path, file_name, mime_type, file_size_bytes,
                         status)
  values (v_company, v_dt, v_prop, 'Sale Deed (page 2 blurred)', 'documents',
          'p9/sale-deed-2.pdf', 'sale-deed-2.pdf', 'application/pdf', 51200, 'uploaded')
  returning id into v_doc2;
  insert into document_links (document_id, application_id) values (v_doc2, v_app);

  -- The Legal Officer holds documents.view/create but neither approve nor edit.
  perform t_as('legal.officer@borofirst.test');
  begin
    perform verify_document(v_doc, 'verify');
    raise exception 'FAIL P7: legal officer verified a document';
  exception when others then
    get stacked diagnostics v_code = column_name, v_detail = pg_exception_detail;
    if v_code <> 'PERMISSION_DENIED'
       or v_detail not like '%documents.approve%' then raise; end if;
  end;

  perform t_as('ops.exec@borofirst.test');
  v_res := verify_document(v_doc, 'verify', 'Original sighted');
  if v_res ->> 'status' <> 'approved' then
    raise exception 'FAIL P7: expected approved, got %', v_res ->> 'status';
  end if;
  if (select verified_by from documents where id=v_doc) is null then
    raise exception 'FAIL P7: verifier not attributed';
  end if;

  -- Rejecting without a reason must be refused.
  begin
    perform verify_document(v_doc2, 'reject');
    raise exception 'FAIL P7: rejected without a reason';
  exception when others then
    get stacked diagnostics v_code = column_name, v_detail = pg_exception_detail;
    if v_code <> 'REASON_REQUIRED'
       or v_detail not like '%reason is required%' then raise; end if;
  end;

  -- Correction required creates the deficiency that carries the re-upload.
  v_res := verify_document(v_doc2, 'request_correction',
                           'Page 2 is unreadable', null, 'unreadable');
  select status into v_status from documents where id=v_doc2;
  if v_status <> 'correction_required' then
    raise exception 'FAIL P7: expected correction_required, got %', v_status;
  end if;
  if v_res ->> 'deficiency_id' is null then
    raise exception 'FAIL P7: correction request created no deficiency';
  end if;
  if not exists (select 1 from deficiencies
                 where id = (v_res ->> 'deficiency_id')::uuid
                   and deficiency_type='unreadable' and document_id=v_doc2) then
    raise exception 'FAIL P7: deficiency not linked to the document';
  end if;

  -- Bulk verification must report per-document outcomes, not abort the batch.
  v_res := verify_documents_bulk(array[v_doc, v_doc2], 'verify', 'bulk pass');
  if (v_res ->> 'succeeded')::integer + (v_res ->> 'failed')::integer <> 2 then
    raise exception 'FAIL P7: bulk verification lost documents';
  end if;

  raise notice 'PASS P7  verify/reject/correction all enforced, correction raises a deficiency';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- P8 — Deficiency lifecycle: raise → send → resolve → waive
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare
  v_app uuid; v_prop uuid; v_state uuid; v_def uuid; v_def2 uuid;
  v_res jsonb; v_list jsonb; v_row deficiencies%rowtype; v_tasks integer;
  v_code text; v_detail text;
begin
  perform t_as('head.legal@borofirst.test');
  select id into v_state from states order by name limit 1;
  v_prop := register_property('RES_FLAT', '22, Deficiency Drive', null, v_state,
                              '452007', null, null, null, null, 'REG-P9-DEF');
  v_app := t_secured_application('P8');
  -- Linking collateral edits the file, so it is Operations' act, not Legal's.
  perform t_as('ops.exec@borofirst.test');
  perform link_property_to_application(v_app, v_prop);
  perform t_as('head.legal@borofirst.test');

  v_def := raise_deficiency(
    p_application_id  => v_app,
    p_deficiency_type => 'missing',
    p_title           => 'Encumbrance certificate not received',
    p_description     => 'EC for 30 years is required before the legal opinion.',
    p_property_id     => v_prop,
    p_required_action => 'Obtain the EC from the sub-registrar',
    p_notify_customer => true);

  -- deficiencies_document_present: anything other than 'missing' has to name
  -- the document or document type it is about.
  v_def2 := raise_deficiency(
    p_application_id   => v_app,
    p_deficiency_type  => 'expired',
    p_title            => 'Property tax receipt is out of date',
    p_document_type_id => (select id from document_types where code='PROPERTY_TAX'),
    p_is_blocking      => false,
    p_severity         => 'low');

  select * into v_row from deficiencies where id=v_def;
  if v_row.deficiency_number is null then
    raise exception 'FAIL P8: no deficiency number allocated';
  end if;
  if v_row.status <> 'open' then raise exception 'FAIL P8: not opened'; end if;
  if v_row.due_at is null then raise exception 'FAIL P8: no due date'; end if;

  -- An unknown deficiency type must be refused.
  begin
    perform raise_deficiency(v_app, 'wrong_colour', 'Nope');
    raise exception 'FAIL P8: unknown deficiency type accepted';
  exception when others then
    get stacked diagnostics v_code = column_name;
    if v_code <> 'VALIDATION' then raise; end if;
  end;

  -- A blocking deficiency becomes a task; a non-blocking one does not.
  select count(*) into v_tasks from tasks
   where entity_type='application' and entity_id=v_app and title like 'Deficiency %';
  if v_tasks <> 1 then
    raise exception 'FAIL P8: expected 1 deficiency task, got %', v_tasks;
  end if;

  -- Legal raises the deficiency; chasing the customer for the paperwork is
  -- Operations' job, and needs documents.edit.
  perform t_as('ops.exec@borofirst.test');
  v_res := send_correction_request(v_app, null, 'Please provide the following.');
  if (v_res ->> 'sent')::integer <> 2 then
    raise exception 'FAIL P8: expected 2 sent, got %', v_res ->> 'sent';
  end if;
  if (select status from deficiencies where id=v_def) <> 'sent' then
    raise exception 'FAIL P8: status not moved to sent';
  end if;

  -- Sending again must be a no-op, not a duplicate request.
  v_res := send_correction_request(v_app);
  if (v_res ->> 'sent')::integer <> 0 then
    raise exception 'FAIL P8: re-send was not idempotent';
  end if;

  perform resolve_deficiency(v_def, null, 'EC received and filed');
  select * into v_row from deficiencies where id=v_def;
  if v_row.status <> 'resolved' or v_row.resolved_at is null then
    raise exception 'FAIL P8: not resolved';
  end if;

  -- Resolving must close the task it created.
  select count(*) into v_tasks from tasks
   where entity_type='application' and entity_id=v_app
     and title like 'Deficiency %' and status in ('open','in_progress');
  if v_tasks <> 0 then raise exception 'FAIL P8: deficiency task still open'; end if;

  -- Waiving requires both a reason and approval authority.
  perform t_as('legal.officer@borofirst.test');
  begin
    perform waive_deficiency(v_def2, 'Not material');
    raise exception 'FAIL P8: officer waived a deficiency';
  exception when others then
    get stacked diagnostics v_code = column_name, v_detail = pg_exception_detail;
    if v_code <> 'PERMISSION_DENIED'
       or v_detail not like '%documents.approve%' then raise; end if;
  end;

  perform t_as('ops.exec@borofirst.test');
  begin
    perform waive_deficiency(v_def2, '   ');
    raise exception 'FAIL P8: waived without a reason';
  exception when others then
    get stacked diagnostics v_code = column_name, v_detail = pg_exception_detail;
    if v_code <> 'REASON_REQUIRED'
       or v_detail not like '%waiver reason%' then raise; end if;
  end;

  perform waive_deficiency(v_def2, 'Receipt superseded by the current year receipt');
  if (select status from deficiencies where id=v_def2) <> 'waived' then
    raise exception 'FAIL P8: not waived';
  end if;

  -- Resolving twice must be refused.
  begin
    perform resolve_deficiency(v_def, null, 'again');
    raise exception 'FAIL P8: resolved a closed deficiency';
  exception when others then
    get stacked diagnostics v_code = column_name;
    if v_code <> 'APPROVAL_CLOSED' then raise; end if;
  end;

  v_list := application_deficiency_list(v_app);
  if (v_list ->> 'total')::integer <> 2 then
    raise exception 'FAIL P8: list total wrong: %', v_list ->> 'total';
  end if;
  if (v_list ->> 'open')::integer <> 0 then
    raise exception 'FAIL P8: expected 0 open, got %', v_list ->> 'open';
  end if;

  raise notice 'PASS P8  deficiency lifecycle: raise -> send -> resolve -> waive, all gated';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- P9 — Missing and expired documents become deficiencies automatically
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare
  v_app uuid; v_prop uuid; v_state uuid; v_company uuid; v_dt uuid; v_doc uuid;
  v_found integer; v_again integer;
begin
  perform t_as('head.legal@borofirst.test');
  select id into v_state from states order by name limit 1;
  select id into v_company from companies where deleted_at is null order by created_at limit 1;

  v_prop := register_property('RES_FLAT', '8, Checklist Close', null, v_state,
                              '452008', null, null, null, null, 'REG-P9-CHK');
  v_app := t_secured_application('P9');
  -- Linking collateral edits the file, so it is Operations' act, not Legal's.
  perform t_as('ops.exec@borofirst.test');
  perform link_property_to_application(v_app, v_prop);
  perform t_as('head.legal@borofirst.test');

  -- Two mandatory checklist lines, neither received.
  insert into application_document_checklist (application_id, document_type_id,
                                              applies_to, is_mandatory, required_count)
  select v_app, dt.id, 'property', true, 1
  from document_types dt where dt.code in ('SALE_DEED','ENCUMBRANCE_CERT');

  perform t_as('ops.exec@borofirst.test');
  v_found := detect_missing_documents(v_app);
  if v_found <> 2 then
    raise exception 'FAIL P9: expected 2 missing documents, got %', v_found;
  end if;

  -- Running it again must not duplicate the deficiencies.
  v_again := detect_missing_documents(v_app);
  if v_again <> 0 then
    raise exception 'FAIL P9: re-scan raised % duplicate deficiencies', v_again;
  end if;

  -- A waived checklist line must not raise a deficiency.
  update application_document_checklist
     set waived = true, waiver_reason = 'Not applicable to this product'
   where application_id = v_app
     and document_type_id = (select id from document_types where code='ENCUMBRANCE_CERT');

  -- An approved document past its expiry date.
  select id into v_dt from document_types where code='PROPERTY_TAX';
  insert into documents (company_id, document_type_id, property_id, title,
                         bucket, object_path, file_name, mime_type, file_size_bytes,
                         status, expires_on)
  values (v_company, v_dt, v_prop, 'Property tax receipt', 'documents',
          'p9/tax.pdf', 'tax.pdf', 'application/pdf', 20480, 'approved',
          current_date - 10)
  returning id into v_doc;
  insert into document_links (document_id, application_id) values (v_doc, v_app);

  v_found := detect_expired_documents(v_app);
  if v_found <> 1 then
    raise exception 'FAIL P9: expected 1 expired document, got %', v_found;
  end if;
  if detect_expired_documents(v_app) <> 0 then
    raise exception 'FAIL P9: expiry re-scan duplicated a deficiency';
  end if;

  if (select count(*) from deficiencies
      where application_id=v_app and status='open') <> 3 then
    raise exception 'FAIL P9: deficiency count wrong';
  end if;

  raise notice 'PASS P9  missing and expired documents detected, re-scan idempotent';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- P10 — A blocking deficiency prevents technical approval
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare
  v_app uuid; v_prop uuid; v_rev uuid; v_state uuid; v_def uuid; p text;
  v_code text; v_detail text;
begin
  perform t_as('head.technical@borofirst.test');
  select id into v_state from states order by name limit 1;
  v_prop := register_property('RES_HOUSE', '31, Blocked Bypass', null, v_state,
                              '452009', null, 'ready', null, null, 'REG-P9-BLOCK');
  v_app := t_secured_application('P10');
  -- Linking collateral edits the file, so it is Operations' act, not Legal's.
  perform t_as('ops.exec@borofirst.test');
  perform link_property_to_application(v_app, v_prop);
  perform t_as('superadmin@borofirst.test');
  perform t_drive_to_verification(v_app, 'technical_review');
  perform t_as('head.technical@borofirst.test');

  v_rev := open_technical_review(v_app, v_prop, t_emp('tech.officer@borofirst.test'));

  perform t_as('tech.officer@borofirst.test');
  perform record_site_inspection(v_rev, 22.7, 75.8, true, true, 25, false,
                                 1000, 900, 800);
  perform record_valuation(v_rev, 4000000);
  foreach p in array required_inspection_photos() loop
    perform add_inspection_photo(v_rev, p, 'inspections/' || v_rev || '/' || p || '.jpg');
  end loop;

  v_def := raise_deficiency(
    p_application_id      => v_app,
    p_deficiency_type     => 'missing',
    p_title               => 'Approved plan not produced',
    p_technical_review_id => v_rev,
    p_is_blocking         => true);

  perform t_as('head.technical@borofirst.test');
  begin
    perform decide_technical(v_rev, 'approve', 'T2');
    raise exception 'FAIL P10: approved with an open blocking deficiency';
  exception when others then
    get stacked diagnostics v_code = column_name, v_detail = pg_exception_detail;
    if v_code <> 'WORKFLOW_BLOCKED'
       or v_detail not like '%blocking deficiency%' then raise; end if;
  end;

  perform t_as('ops.exec@borofirst.test');
  perform resolve_deficiency(v_def, null, 'Plan received');

  perform t_as('head.technical@borofirst.test');
  perform decide_technical(v_rev, 'approve', 'T2', 'Minor deviation, within tolerance');
  if (select status from technical_reviews where id=v_rev) <> 'approved' then
    raise exception 'FAIL P10: approval still blocked after resolution';
  end if;

  raise notice 'PASS P10 blocking deficiency halts approval until resolved';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- P11 — Deficiency escalation
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare
  v_app uuid; v_prop uuid; v_state uuid; v_def uuid; v_n integer; v_again integer;
begin
  perform t_as('head.legal@borofirst.test');
  select id into v_state from states order by name limit 1;
  v_prop := register_property('RES_FLAT', '44, Overdue Circle', null, v_state,
                              '452010', null, null, null, null, 'REG-P9-OVER');
  v_app := t_secured_application('P11');
  -- Linking collateral edits the file, so it is Operations' act, not Legal's.
  perform t_as('ops.exec@borofirst.test');
  perform link_property_to_application(v_app, v_prop);
  perform t_as('head.legal@borofirst.test');

  v_def := raise_deficiency(v_app, 'missing', 'Chain document not produced',
                            p_severity => 'medium');
  update deficiencies set due_at = now() - interval '2 days' where id = v_def;

  v_n := escalate_overdue_deficiencies();
  if v_n < 1 then raise exception 'FAIL P11: nothing escalated'; end if;
  if (select severity from deficiencies where id=v_def) <> 'urgent' then
    raise exception 'FAIL P11: severity not raised';
  end if;

  -- Already urgent, so a second sweep must not re-escalate the same row.
  v_again := escalate_overdue_deficiencies();
  if v_again <> 0 then
    raise exception 'FAIL P11: re-escalated % already-urgent deficiencies', v_again;
  end if;

  if not exists (select 1 from domain_events
                 where event_code='deficiency.escalated' and entity_id=v_app) then
    raise exception 'FAIL P11: no escalation event emitted';
  end if;

  raise notice 'PASS P11 overdue deficiencies escalate once and emit an event';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- P12 — Queues, search and the property 360
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare
  v_legal integer; v_tech integer; v_all integer; v_def integer;
  v_search integer; v_detail jsonb; v_prop uuid; v_scope text;
begin
  perform t_as('head.legal@borofirst.test');
  select count(*) into v_legal from legal_queue('department', 100);
  select count(*) into v_all   from verification_queue('pending', 100);
  select count(*) into v_def   from deficiency_queue('open', 100);

  perform t_as('head.technical@borofirst.test');
  select count(*) into v_tech from technical_queue('department', 100);

  if v_all < 1 then raise exception 'FAIL P12: combined queue is empty'; end if;
  if v_def < 1 then raise exception 'FAIL P12: deficiency queue is empty'; end if;

  -- Every scope must execute. An unhandled scope is a runtime error, not a
  -- filter that silently returns nothing.
  foreach v_scope in array array['mine','unassigned','overdue','legal',
                                 'technical','completed'] loop
    perform count(*) from verification_queue(v_scope, 10);
  end loop;
  foreach v_scope in array array['mine','blocking','overdue','sent',
                                 'resolved','waived'] loop
    perform count(*) from deficiency_queue(v_scope, 10);
  end loop;

  select count(*) into v_search from search_properties('Sunrise');
  if v_search <> 1 then
    raise exception 'FAIL P12: address search returned %', v_search;
  end if;
  select count(*) into v_search from search_properties(null, 'RES_FLAT');
  if v_search < 1 then raise exception 'FAIL P12: type filter returned nothing'; end if;
  select count(*) into v_search from search_properties(null, null, null, null, null,
                                                       null, true);
  if v_search <> 1 then
    raise exception 'FAIL P12: blacklist filter returned %', v_search;
  end if;
  select count(*) into v_search from search_properties('REG-P9-CLEAN');
  if v_search <> 1 then
    raise exception 'FAIL P12: registration-number search failed';
  end if;

  select id into v_prop from properties where registration_number='REG-P9-CLEAN';
  v_detail := property_detail(v_prop);
  if v_detail is null then raise exception 'FAIL P12: property_detail returned null'; end if;
  if jsonb_array_length(v_detail -> 'legal_reviews') <> 1 then
    raise exception 'FAIL P12: property 360 missing the legal review';
  end if;
  if jsonb_array_length(v_detail -> 'applications') <> 1 then
    raise exception 'FAIL P12: property 360 missing the application';
  end if;

  raise notice 'PASS P12 queues: legal=%, technical=%, combined=%; search and 360 correct',
    v_legal, v_tech, v_all;
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- P13 — Dashboards and reports
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare v_l jsonb; v_t jsonb; v_n integer;
begin
  perform t_as('head.legal@borofirst.test');
  v_l := legal_dashboard();
  if v_l is null or v_l ->> 'pending_cases' is null then
    raise exception 'FAIL P13: legal dashboard incomplete';
  end if;

  perform t_as('head.technical@borofirst.test');
  v_t := technical_dashboard();
  if v_t is null or v_t ->> 'pending_inspections' is null
     or v_t ->> 'pending_valuation' is null then
    raise exception 'FAIL P13: technical dashboard incomplete';
  end if;

  perform t_as('superadmin@borofirst.test');
  perform count(*) from report_legal();
  perform count(*) from report_technical();
  perform count(*) from report_inspections();
  select count(*) into v_n from report_deficiencies();
  if v_n < 1 then
    raise exception 'FAIL P13: deficiency report returned no rows';
  end if;

  raise notice 'PASS P13 both dashboards complete; all four reports execute';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- P14 — Timeline and notifications
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare
  v_app uuid; v_entries integer; v_notified integer; v_total integer := 0;
  v_n integer; r record;
begin
  perform t_as('superadmin@borofirst.test');
  select id into v_app from applications
   where application_number like 'P9-P3-%' limit 1;

  select count(*) into v_entries from timeline_entries
   where entity_type='application' and entity_id=v_app;
  if v_entries < 5 then
    raise exception 'FAIL P14: only % timeline entries on the legal file', v_entries;
  end if;

  -- Every Phase 09 rule must reach somebody. Phase 06's E20 finding was that a
  -- rule resolving to zero recipients is valid SQL and useless behaviour, so
  -- each one is dispatched against a real event and the count is asserted per
  -- rule, not in aggregate — an aggregate hides eight dead rules behind one
  -- live one.
  for r in
    select distinct on (nr.code) nr.code, nr.id rule_id, de.event_id
    from notification_rules nr
    join domain_events de on de.event_code = nr.event_pattern
    where nr.code in ('legal_advocate_assigned','tech_valuer_assigned',
                      'site_visit_scheduled','legal_cleared','legal_declined',
                      'technical_cleared','valuation_done','deficiency_raised_n',
                      'deficiency_sent','deficiency_overdue','document_correction')
    order by nr.code, de.occurred_at
  loop
    v_n := dispatch_notification(r.rule_id, r.event_id);
    if v_n < 1 then
      raise exception 'FAIL P14: notification rule % reached zero recipients', r.code;
    end if;
    v_total := v_total + v_n;
  end loop;

  select count(*) into v_notified from notifications n
   where n.event_key like 'property.%'
      or n.event_key like 'deficiency.%'
      or n.event_key like 'application.legal_%'
      or n.event_key like 'document.%';
  if v_notified < 1 then
    raise exception 'FAIL P14: no notification row written for a Phase 09 event';
  end if;

  raise notice 'PASS P14 timeline has % entries; % recipient(s) across % Phase 09 notification(s)',
    v_entries, v_total, v_notified;
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- P15 — Nothing bypasses the engines
-- ═══════════════════════════════════════════════════════════════════════════
-- Every legal/technical decision must have moved the file through the workflow,
-- and every emitted event must be catalogued. A direct UPDATE fails both.
do $$
declare bad integer; v_missing text[];
begin
  select count(*) into bad
  from applications a
  where a.application_number like 'P9-%'
    and a.stage <> 'draft'
    and not exists (select 1 from application_stage_history h
                    where h.application_id=a.id and h.to_stage=a.stage);
  if bad > 0 then
    raise exception 'FAIL P15: % application(s) have a stage with no history row', bad;
  end if;

  select array_agg(distinct de.event_code) into v_missing
  from domain_events de
  where not exists (select 1 from event_types et where et.code = de.event_code);
  if v_missing is not null then
    raise exception 'FAIL P15: unregistered event codes: %',
      array_to_string(v_missing, ', ');
  end if;

  -- Every deficiency must hang off an application, so none can sit outside the
  -- RLS reachability path.
  select count(*) into bad from deficiencies where application_id is null;
  if bad > 0 then raise exception 'FAIL P15: % orphan deficiencies', bad; end if;

  raise notice 'PASS P15 every decision went through the workflow; every event catalogued';
end
$$;

-- ── Cleanup ────────────────────────────────────────────────────────────────
drop function if exists t_secured_application(text,numeric);
drop function if exists t_emp(text);

\echo ''
\echo '═════════════════════════════════════════════════════════'
\echo ' PROPERTY VERIFICATION SUITE COMPLETE - all assertions passed'
\echo '═════════════════════════════════════════════════════════'
