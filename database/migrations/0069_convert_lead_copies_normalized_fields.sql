-- ═══════════════════════════════════════════════════════════════════════════
-- 0069 — CONVERSION COPIES THE NORMALIZED ONBOARDING FIELDS ONTO THE CUSTOMER
-- ═══════════════════════════════════════════════════════════════════════════
-- 0068 gave `leads.date_of_birth`/`gender` a real, typed home instead of the
-- 0067 JSON capture. This is the other half: `convert_lead_to_application()`
-- (0063) creates the `customers` row and is the one place that can carry
-- those values onto it — `customers.date_of_birth`/`gender` are the exact
-- same types (0006), so this is a straight copy, not a guess, unlike
-- employment/income (still left for a human to classify — see 0068's
-- comment). Everything else in the function is unchanged from 0063.
-- ═══════════════════════════════════════════════════════════════════════════

\set ON_ERROR_STOP on
begin;

create or replace function convert_lead_to_application(
  p_lead_id     uuid,
  p_product_id  uuid,
  p_lender_id   uuid default null,
  p_org_unit_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_lead        leads%rowtype;
  v_customer_id uuid;
  v_org_unit    uuid;
  v_app_id      uuid;
  v_app_number  text;
  v_actor       uuid := coalesce(
                   nullif(current_setting('app.current_user_id', true), '')::uuid,
                   auth_user_id());
begin
  select * into v_lead from leads where id = p_lead_id and deleted_at is null for update;
  if not found then
    raise exception 'Lead not found: %', p_lead_id using errcode = 'P0002';
  end if;

  if not (select has_permission('applications', 'create')) and not (select is_super_admin()) then
    raise exception 'Missing applications.create permission' using errcode = '42501';
  end if;
  if not (select can_access_case(v_lead.assigned_to_id, v_lead.org_unit_id,
                                  v_lead.partner_id, v_lead.customer_id)) then
    raise exception 'Lead is out of your scope' using errcode = '42501';
  end if;

  if v_lead.status in ('closed', 'lost', 'rejected', 'disbursed') then
    raise exception 'Cannot convert a % lead — it is already at a terminal status', v_lead.status
      using errcode = '22023';
  end if;

  if exists (select 1 from applications where lead_id = p_lead_id and deleted_at is null) then
    raise exception 'This lead already has an application' using errcode = '23505';
  end if;

  if v_lead.requested_amount is null or v_lead.requested_amount <= 0 then
    raise exception 'Lead has no requested loan amount — cannot open a file without one'
      using errcode = '22023';
  end if;

  if not exists (
    select 1 from products
    where id = p_product_id and is_active and is_approved and deleted_at is null
  ) then
    raise exception 'Product is not an active, approved product' using errcode = '22023';
  end if;

  -- Resolve or create the customer. Most leads captured by staff or a
  -- partner never got one (leads.customer_id is null until "the enquiry is
  -- converted" per the column's own comment, 0007) — this is that
  -- conversion, using the lead's own captured contact details verbatim, now
  -- including DOB/gender when the lead came through self-onboarding (0068).
  if v_lead.customer_id is not null then
    v_customer_id := v_lead.customer_id;
  else
    insert into customers (
      company_id, customer_code, first_name, last_name, phone, email, pan,
      date_of_birth, gender,
      category, relationship_manager_id, org_unit_id, source_partner_id
    ) values (
      v_lead.company_id, next_business_number(v_lead.company_id, 'customer'),
      v_lead.first_name, v_lead.last_name, v_lead.phone, v_lead.email, v_lead.pan,
      v_lead.date_of_birth, v_lead.gender,
      v_lead.customer_category, v_lead.assigned_to_id, v_lead.org_unit_id, v_lead.partner_id
    )
    returning id into v_customer_id;
  end if;

  v_org_unit := coalesce(p_org_unit_id, v_lead.org_unit_id);
  if v_org_unit is null then
    raise exception 'Lead has no org unit, and none was supplied' using errcode = '22023';
  end if;

  v_app_number := next_business_number(v_lead.company_id, 'application');

  insert into applications (
    company_id, application_number, lead_id, customer_id, product_id, lender_id,
    requested_amount, property_value,
    partner_id, org_unit_id, stage, priority, created_by
  ) values (
    v_lead.company_id, v_app_number, v_lead.id, v_customer_id, p_product_id, p_lender_id,
    v_lead.requested_amount, v_lead.property_value,
    v_lead.partner_id, v_org_unit, 'documents_pending', v_lead.priority, v_actor
  )
  returning id into v_app_id;

  perform emit_event('application.created', 'application', v_app_id,
    jsonb_build_object('application_number', v_app_number, 'lead_id', p_lead_id));

  perform start_workflow('application', v_app_id, 'LOAN_APPLICATION');

  update leads
  set customer_id = v_customer_id,
      converted_at = now(),
      status = 'credit_review'
  where id = p_lead_id;

  perform emit_event(
    'lead.converted', 'lead', p_lead_id,
    jsonb_build_object(
      'application_id', v_app_id,
      'application_number', v_app_number,
      'customer_id', v_customer_id
    )
  );

  return v_app_id;
end;
$$;

grant execute on function convert_lead_to_application(uuid, uuid, uuid, uuid) to authenticated;

commit;
