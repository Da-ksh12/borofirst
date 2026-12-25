-- ═══════════════════════════════════════════════════════════════════════════
-- 19 — LOAN APPLICATION FORM   (run once in Supabase → SQL Editor. Safe to run twice.)
--
--   • The New Application screen now follows the paper Loan Application Form.
--   • This adds a place to keep the whole filled form on the application, and a function that
--     also writes the customer, address, employment, loans and co-applicant parts.
-- Nothing is deleted or changed. (Already run on the live database on 18 Dec 2026.)
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══════════════════════════════════════════════════════════════════════════
-- 0098 — LOAN APPLICATION FORM
-- ═══════════════════════════════════════════════════════════════════════════
-- The paper "Loan Application Form" (applicant, address, employment, assets &
-- liabilities, bank account, loan requirement, co-applicant, references,
-- documents, declaration) is now filled in on the New Application screen.
--
--   • applications.application_form keeps the whole form exactly as filled in,
--     so it can be shown and printed again as the same form.
--   • save_application_form() also writes the parts that have real homes — the
--     customer, current / permanent address, employment and income, declared
--     loans (FOIR), Aadhaar last four digits and the co-applicant — so Credit
--     and Eligibility read real data instead of "Not declared".
--
-- It is a SECURITY DEFINER function because a staff member who may create
-- applications is not necessarily allowed to edit customer child tables; it
-- re-checks permission and the caller's visibility of the file itself.
-- The full Aadhaar number is never stored (Phase 19 §4): any 'aadhaar' key is
-- dropped, only 'aadhaar_last4' is kept.

alter table applications add column if not exists application_form jsonb;

comment on column applications.application_form is
  'The Loan Application Form as filled in (flat key -> value), written by '
  'save_application_form(). Never holds a full Aadhaar number.';

create or replace function save_application_form(p_application_id uuid, p_form jsonb)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_app      applications%rowtype;
  v_form     jsonb := coalesce(p_form, '{}'::jsonb) - 'aadhaar' - 'co_aadhaar';
  v_actor    uuid := auth_user_id();
  v_cust     uuid;
  v_co       uuid;
  v_profile  text;
  v_cat      customer_category;
  v_state    uuid;
  v_months   integer;
  v_gross    numeric;
  v_net      numeric;
  v_first    text;
  v_last     text;
  v_name     text;
  v_pan      text;
  v_cphone   text;
  v_since    timestamptz;
  v_own      text;
  v_pin      text;
  v_pin2     text;

begin
  if not ((select is_super_admin())
          or (select has_permission('applications', 'create'))
          or (select has_permission('applications', 'edit'))) then
    raise exception 'Missing applications.create permission' using errcode = '42501';
  end if;

  select * into v_app from applications where id = p_application_id and deleted_at is null;
  if not found then
    raise exception 'Application not found' using errcode = 'P0002';
  end if;
  if not (select can_access_case(v_app.assigned_to_id, v_app.org_unit_id, v_app.partner_id, v_app.customer_id)) then
    raise exception 'This application is out of your scope' using errcode = '42501';
  end if;

  v_cust  := v_app.customer_id;
  v_since := v_app.created_at;

  -- ── the application itself ────────────────────────────────────────────────
  v_months := coalesce(nullif(v_form->>'tenure_years', '')::numeric, 0)::int * 12
            + coalesce(nullif(v_form->>'tenure_months', '')::numeric, 0)::int;
  update applications
     set application_form = v_form,
         requested_tenure_months = case when v_months > 0 then v_months else requested_tenure_months end,
         loan_purpose = coalesce(nullif(trim(v_form->>'loan_purpose'), ''), loan_purpose),
         property_value = coalesce(nullif(v_form->>'target_property_value', '')::numeric, property_value),
         updated_by = v_actor
   where id = p_application_id;

  -- ── applicant: identity details that have a column ───────────────────────
  v_cat := case v_form->>'occupation_type'
             when 'Salaried' then 'salaried'::customer_category
             when 'Professional' then 'sep'::customer_category
             when 'Self-employed' then 'senp'::customer_category
             when 'Business' then 'senp'::customer_category
             else null end;
  update customers
     set father_or_spouse_name = coalesce(nullif(trim(v_form->>'father_spouse_name'), ''), father_or_spouse_name),
         marital_status = coalesce(case v_form->>'marital_status'
                                     when 'Single' then 'single'::marital_status_type
                                     when 'Married' then 'married'::marital_status_type
                                     else null end, marital_status),
         dependents_count = case
           when nullif(v_form->>'dependants_adults', '') is not null or nullif(v_form->>'dependants_children', '') is not null
           then coalesce(nullif(v_form->>'dependants_adults', '')::int, 0) + coalesce(nullif(v_form->>'dependants_children', '')::int, 0)
           else dependents_count end,
         category = coalesce(v_cat, category),
         updated_by = v_actor
   where id = v_cust;

  -- Aadhaar: last four digits only.
  if coalesce(v_form->>'aadhaar_last4', '') ~ '^[0-9]{4}$' then
    insert into customer_kyc (customer_id, aadhaar_last4, created_by)
    values (v_cust, v_form->>'aadhaar_last4', v_actor)
    on conflict (customer_id) do update set aadhaar_last4 = excluded.aadhaar_last4, updated_at = now();
  end if;

  -- ── addresses ────────────────────────────────────────────────────────────
  v_pin := case when coalesce(v_form->>'pincode', '') ~ '^[1-9][0-9]{5}$' then v_form->>'pincode' end;
  v_state := (select s.id from states s where lower(s.name) = lower(coalesce(v_form->>'state', '')) limit 1);
  v_own := case v_form->>'residence_ownership'
             when 'Self-owned' then 'owned' when 'Rented' then 'rented'
             when 'Parental' then 'parental' when 'Company' then 'company_provided' else null end;
  if nullif(trim(v_form->>'locality'), '') is not null then
    insert into customer_addresses (customer_id, address_type, line1, area, state_id, pincode, ownership, created_by)
    values (v_cust, 'current', trim(v_form->>'locality'), nullif(trim(v_form->>'city_district'), ''), v_state, v_pin, v_own, v_actor)
    on conflict (customer_id, address_type) where deleted_at is null
    do update set line1 = excluded.line1, area = excluded.area, state_id = excluded.state_id,
                  pincode = excluded.pincode, ownership = excluded.ownership, updated_at = now(), updated_by = v_actor;
  end if;
  v_pin2 := case when coalesce(v_form->>'permanent_pin', '') ~ '^[1-9][0-9]{5}$' then v_form->>'permanent_pin' end;
  if nullif(trim(v_form->>'permanent_address'), '') is not null then
    insert into customer_addresses (customer_id, address_type, line1, area, state_id, pincode, created_by)
    values (v_cust, 'permanent', trim(v_form->>'permanent_address'), nullif(trim(v_form->>'permanent_city'), ''),
            (select s.id from states s where lower(s.name) = lower(coalesce(v_form->>'permanent_state', '')) limit 1), v_pin2, v_actor)
    on conflict (customer_id, address_type) where deleted_at is null
    do update set line1 = excluded.line1, area = excluded.area, state_id = excluded.state_id,
                  pincode = excluded.pincode, updated_at = now(), updated_by = v_actor;
  end if;

  -- ── employment & income ──────────────────────────────────────────────────
  v_profile := case v_form->>'occupation_type'
                 when 'Salaried' then 'salaried'
                 when 'Professional' then 'self_employed_professional'
                 when 'Self-employed' then 'self_employed_business'
                 when 'Business' then 'self_employed_business'
                 else null end;
  if v_profile is not null then
    v_gross := nullif(v_form->>'gross_income', '')::numeric;
    v_net   := nullif(v_form->>'net_income', '')::numeric;
    if v_gross is not null and v_net is not null and v_net > v_gross then v_gross := v_net; end if;
    insert into customer_employments (
      customer_id, profile_type, is_current, employer_name, business_name, designation, nature_of_business,
      employer_category, total_experience_months, current_experience_months, business_vintage_months,
      gstin, gross_monthly_income, net_monthly_income, created_by)
    values (
      v_cust, v_profile, true,
      case when v_profile = 'salaried' then nullif(trim(v_form->>'employer_name'), '') end,
      case when v_profile <> 'salaried' then nullif(trim(v_form->>'employer_name'), '') end,
      case when v_profile = 'salaried' then nullif(trim(v_form->>'designation'), '') end,
      case when v_profile <> 'salaried' then nullif(trim(v_form->>'designation'), '') end,
      case v_form->>'sector' when 'Govt' then 'government' when 'PSU' then 'psu' when 'Private' then 'private_ltd' else null end,
      case when nullif(v_form->>'exp_years', '') is not null or nullif(v_form->>'exp_months', '') is not null
           then coalesce(nullif(v_form->>'exp_years', '')::numeric, 0)::int * 12 + coalesce(nullif(v_form->>'exp_months', '')::numeric, 0)::int end,
      case when v_profile = 'salaried' and (nullif(v_form->>'work_since_years', '') is not null or nullif(v_form->>'work_since_months', '') is not null)
           then coalesce(nullif(v_form->>'work_since_years', '')::numeric, 0)::int * 12 + coalesce(nullif(v_form->>'work_since_months', '')::numeric, 0)::int end,
      case when v_profile <> 'salaried' and (nullif(v_form->>'work_since_years', '') is not null or nullif(v_form->>'work_since_months', '') is not null)
           then coalesce(nullif(v_form->>'work_since_years', '')::numeric, 0)::int * 12 + coalesce(nullif(v_form->>'work_since_months', '')::numeric, 0)::int end,
      case when upper(coalesce(v_form->>'gst_number', '')) ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]{3}$' then upper(v_form->>'gst_number') end,
      v_gross, v_net, v_actor)
    on conflict (customer_id) where is_current and deleted_at is null
    do update set profile_type = excluded.profile_type, employer_name = excluded.employer_name,
                  business_name = excluded.business_name, designation = excluded.designation,
                  nature_of_business = excluded.nature_of_business, employer_category = excluded.employer_category,
                  total_experience_months = excluded.total_experience_months,
                  current_experience_months = excluded.current_experience_months,
                  business_vintage_months = excluded.business_vintage_months, gstin = excluded.gstin,
                  gross_monthly_income = excluded.gross_monthly_income, net_monthly_income = excluded.net_monthly_income,
                  updated_at = now(), updated_by = v_actor;
  end if;

  -- ── declared liabilities (they feed FOIR) ────────────────────────────────
  -- Re-saving replaces what this form wrote before (declared rows made since the file was opened).
  delete from customer_liabilities
   where customer_id = v_cust and source = 'declared' and created_at >= v_since and created_by is not distinct from v_actor;
  if nullif(v_form->>'loan1_type', '') is not null or nullif(v_form->>'loan1_outstanding', '') is not null or nullif(v_form->>'loan1_emi', '') is not null then
    insert into customer_liabilities (customer_id, source, loan_type, outstanding_amount, emi_amount, created_by)
    values (v_cust, 'declared', coalesce(nullif(trim(v_form->>'loan1_type'), ''), 'loan'),
            nullif(v_form->>'loan1_outstanding', '')::numeric, nullif(v_form->>'loan1_emi', '')::numeric, v_actor);
  end if;
  if nullif(v_form->>'loan2_lender', '') is not null or nullif(v_form->>'loan2_outstanding', '') is not null or nullif(v_form->>'loan2_emi', '') is not null then
    insert into customer_liabilities (customer_id, source, loan_type, lender_name, outstanding_amount, emi_amount, created_by)
    values (v_cust, 'declared', 'loan', nullif(trim(v_form->>'loan2_lender'), ''),
            nullif(v_form->>'loan2_outstanding', '')::numeric, nullif(v_form->>'loan2_emi', '')::numeric, v_actor);
  end if;
  if nullif(v_form->>'cc_dues', '') is not null or nullif(v_form->>'cc_emi', '') is not null then
    insert into customer_liabilities (customer_id, source, loan_type, outstanding_amount, emi_amount, created_by)
    values (v_cust, 'declared', 'credit_card', nullif(v_form->>'cc_dues', '')::numeric, nullif(v_form->>'cc_emi', '')::numeric, v_actor);
  end if;

  -- ── the primary applicant row ────────────────────────────────────────────
  insert into application_applicants (application_id, customer_id, applicant_role, include_income, sort_order, created_by)
  select p_application_id, v_cust, 'primary', true, 0, v_actor
   where not exists (select 1 from application_applicants where application_id = p_application_id and applicant_role = 'primary')
  on conflict do nothing;

  -- ── co-applicant ─────────────────────────────────────────────────────────
  if v_form->>'has_coapplicant' = 'Yes' and nullif(trim(v_form->>'co_name'), '') is not null then
    v_name := regexp_replace(trim(v_form->>'co_name'), '\s+', ' ', 'g');
    v_first := split_part(v_name, ' ', 1);
    v_last := nullif(trim(substr(v_name, length(v_first) + 1)), '');
    v_pan := nullif(upper(trim(coalesce(v_form->>'co_pan', ''))), '');
    if v_pan is not null and v_pan !~ '^[A-Z]{5}[0-9]{4}[A-Z]$' then v_pan := null; end if;
    v_cphone := regexp_replace(coalesce(v_form->>'co_mobile', ''), '[^0-9]', '', 'g');
    if v_cphone !~ '^[6-9][0-9]{9}$' then
      raise exception 'The co-applicant needs a valid 10-digit mobile number' using errcode = '22023';
    end if;

    if v_pan is not null then
      select id into v_co from customers where pan = v_pan and deleted_at is null limit 1;
    end if;
    if v_co is not null and v_co = v_cust then
      raise exception 'The co-applicant cannot be the same person as the applicant (same PAN)' using errcode = '22023';
    end if;
    if v_co is null then
      insert into customers (company_id, customer_code, first_name, last_name, phone, email, pan, date_of_birth, gender,
                             marital_status, father_or_spouse_name, category, relationship_manager_id, org_unit_id,
                             source_partner_id, created_by)
      values (v_app.company_id, next_business_number(v_app.company_id, 'customer'), v_first, v_last, v_cphone,
              nullif(trim(v_form->>'co_email'), ''), v_pan,
              nullif(v_form->>'co_dob', '')::date,
              case v_form->>'co_gender' when 'Male' then 'male'::gender_type when 'Female' then 'female'::gender_type
                                        when 'Other' then 'other'::gender_type else null end,
              case v_form->>'co_marital' when 'Single' then 'single'::marital_status_type
                                         when 'Married' then 'married'::marital_status_type else null end,
              nullif(trim(v_form->>'co_father_spouse'), ''),
              case v_form->>'co_occupation' when 'Salaried' then 'salaried'::customer_category
                                            when 'Professional' then 'sep'::customer_category
                                            when 'Self-employed' then 'senp'::customer_category
                                            when 'Business' then 'senp'::customer_category else null end,
              v_app.assigned_to_id, v_app.org_unit_id, v_app.partner_id, v_actor)
      returning id into v_co;
    end if;

    v_profile := case v_form->>'co_occupation'
                   when 'Salaried' then 'salaried' when 'Professional' then 'self_employed_professional'
                   when 'Self-employed' then 'self_employed_business' when 'Business' then 'self_employed_business' else null end;
    if v_profile is not null then
      v_gross := nullif(v_form->>'co_net_income', '')::numeric;
      insert into customer_employments (customer_id, profile_type, is_current, employer_name, business_name, net_monthly_income, created_by)
      values (v_co, v_profile, true,
              case when v_profile = 'salaried' then nullif(trim(v_form->>'co_employer'), '') end,
              case when v_profile <> 'salaried' then nullif(trim(v_form->>'co_employer'), '') end,
              v_gross, v_actor)
      on conflict (customer_id) where is_current and deleted_at is null
      do update set profile_type = excluded.profile_type, employer_name = excluded.employer_name,
                    business_name = excluded.business_name, net_monthly_income = excluded.net_monthly_income,
                    updated_at = now(), updated_by = v_actor;
    end if;
    if nullif(trim(v_form->>'co_address'), '') is not null then
      insert into customer_addresses (customer_id, address_type, line1, area, state_id, pincode, created_by)
      values (v_co, 'current', trim(v_form->>'co_address'), nullif(trim(v_form->>'co_city'), ''),
              (select s.id from states s where lower(s.name) = lower(coalesce(v_form->>'co_state', '')) limit 1),
              case when coalesce(v_form->>'co_pin', '') ~ '^[1-9][0-9]{5}$' then v_form->>'co_pin' end, v_actor)
      on conflict (customer_id, address_type) where deleted_at is null
      do update set line1 = excluded.line1, area = excluded.area, state_id = excluded.state_id,
                    pincode = excluded.pincode, updated_at = now(), updated_by = v_actor;
    end if;

    insert into application_applicants (application_id, customer_id, applicant_role, include_income, relationship_to_primary, sort_order, created_by)
    values (p_application_id, v_co, 'co_applicant', true, nullif(trim(v_form->>'co_relationship'), ''), 1, v_actor)
    on conflict (application_id, customer_id)
    do update set relationship_to_primary = excluded.relationship_to_primary, applicant_role = 'co_applicant';
  end if;
end;
$$;

comment on function save_application_form is
  'Stores the Loan Application Form on the application and writes the parts that have real columns '
  '(customer, addresses, employment, declared liabilities, Aadhaar last 4, co-applicant). SECURITY DEFINER; '
  're-checks applications.create/edit and the caller''s scope.';

grant execute on function save_application_form(uuid, jsonb) to authenticated;
