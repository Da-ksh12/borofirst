-- ═══════════════════════════════════════════════════════════════════════════
-- 0063 — CONVERT A LEAD INTO A REAL LOAN APPLICATION
-- ═══════════════════════════════════════════════════════════════════════════
-- The gap found while tracing the real pipeline this session: nowhere in
-- this codebase — not a button, not a trigger — ever created an
-- `applications` row. Leads carried a CRM status label all the way to
-- "Disbursed" without the credit assessment / banking submission /
-- disbursement engine (fully built and tested since Phases 06/08) ever
-- being involved. This function is the bridge.
--
-- Mirrors the existing pattern this schema already uses everywhere else —
-- SECURITY DEFINER replicating the RLS check it bypasses (same shape as
-- reassign_lead, 0055), real numbering via next_business_number() (already
-- seeded with 'application'/'customer' series — never used until now), and a
-- real workflow instance via start_workflow() against LOAN_APPLICATION, the
-- 27-stage definition already approved and sitting idle.
--
-- Deliberately does NOT set current_department_id or assigned_to_id to a
-- guessed value, and does NOT call assign_entity() itself. 0036 already
-- wires workflow_instances → applications sync for every OTHER stage
-- transition (sync_application_on_workflow_start /
-- sync_application_from_workflow), which cascades into
-- application_stage_history → auto_assign_on_stage_entry, which parks the
-- file on its new department's QUEUE and clears any individual owner ("an
-- individual claims it" — that trigger's own comment). Setting those columns
-- here would just be silently overwritten the instant start_workflow() runs
-- below — confirmed live, not assumed. A freshly converted application goes
-- through the exact same on-ramp every other stage transition does.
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

  -- Same two-part check reassign_lead() (0055) already established for
  -- writing a lead: the caller must hold the real permission the RLS policy
  -- on `applications` actually checks, AND be able to reach this specific
  -- lead as it exists right now — a SECURITY DEFINER function bypasses RLS,
  -- so it must replicate what RLS would have enforced, not skip it.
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
  -- conversion, using the lead's own captured contact details verbatim.
  if v_lead.customer_id is not null then
    v_customer_id := v_lead.customer_id;
  else
    insert into customers (
      company_id, customer_code, first_name, last_name, phone, email, pan,
      category, relationship_manager_id, org_unit_id, source_partner_id
    ) values (
      v_lead.company_id, next_business_number(v_lead.company_id, 'customer'),
      v_lead.first_name, v_lead.last_name, v_lead.phone, v_lead.email, v_lead.pan,
      v_lead.customer_category, v_lead.assigned_to_id, v_lead.org_unit_id, v_lead.partner_id
    )
    returning id into v_customer_id;
  end if;

  v_org_unit := coalesce(p_org_unit_id, v_lead.org_unit_id);
  if v_org_unit is null then
    raise exception 'Lead has no org unit, and none was supplied' using errcode = '22023';
  end if;

  v_app_number := next_business_number(v_lead.company_id, 'application');

  -- stage is set to a value that is NOT LOAN_APPLICATION's real initial
  -- stage (confirmed: that workflow's initial stage is 'draft' itself) —
  -- purely so that when start_workflow() runs below, its sync trigger sees
  -- stage genuinely CHANGE and fires the history write + queue routing
  -- cascade. Using the true initial value here would make that change a
  -- no-op and leave the application undepartmented. current_department_id
  -- and assigned_to_id are left unset — that same cascade sets them.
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

  -- `application.created` (0032) has been a registered event type since the
  -- engine seed, and never once fired — nothing created an application to
  -- fire it from. This is that first real emission.
  perform emit_event('application.created', 'application', v_app_id,
    jsonb_build_object('application_number', v_app_number, 'lead_id', p_lead_id));

  -- Starts the real, already-approved 27-stage workflow. Its own AFTER
  -- INSERT trigger (sync_application_on_workflow_start, 0036) immediately
  -- moves this application onto LOAN_APPLICATION's actual initial stage and
  -- department, and routes it onto that department's queue.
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

comment on function convert_lead_to_application is
  'Creates a real applications row (and a customer, if the lead did not '
  'already have one) from a qualified lead and starts the LOAN_APPLICATION '
  'workflow, which routes it onto its real initial department''s queue. The '
  'bridge between the CRM half of Borofirst and the credit/banking/'
  'disbursement engine, which nothing called before this — found and closed '
  'in the Stabilization Sprint.';

grant execute on function convert_lead_to_application(uuid, uuid, uuid, uuid) to authenticated;

commit;
