-- Bank Master (migration 0095): per-bank invoicing profile, FOIR / LTV / payout slabs, additional income.
-- Everything is rolled back.   psql -d bf_qa -f database/tests/bank_policy_test.sql
begin;

create or replace function pg_temp.check(p_what text, p_got text, p_want text) returns void language plpgsql as $$
begin
  raise notice '% | % -> % (expected %)%', case when p_got = p_want then 'PASS' else 'FAIL' end, p_what, p_got, p_want,
    case when p_got = p_want then '' else ' [last error: ' || coalesce(current_setting('wt.err', true), '-') || ']' end;
end $$;

create or replace function pg_temp.mk(p_tag text, p_perms text[], p_principal text default 'employee', p_role_code text default null)
returns uuid language plpgsql as $$
declare v_co uuid; v_role uuid; v_user uuid; v_auth uuid := gen_random_uuid();
begin
  select id into v_co from companies where deleted_at is null order by created_at limit 1;
  if p_role_code is not null then select id into v_role from roles where code = p_role_code and deleted_at is null limit 1; end if;
  if v_role is null then
    execute format('insert into roles (company_id, code, name, principal_type, scope_level) values (%L, %L, %L, %L, ''company'') returning id',
                   v_co, coalesce(p_role_code, 'bp_' || p_tag), 'BP ' || p_tag, p_principal) into v_role;
    insert into role_permissions (role_id, permission_id) select v_role, id from permissions where code = any (p_perms);
  end if;
  insert into auth.users (id, email) values (v_auth, p_tag || '@bp.test');
  execute format('insert into users (auth_user_id, full_name, principal_type, status, email) values (%L, %L, %L, ''active'', %L) returning id',
                 v_auth, 'BP ' || p_tag, p_principal, p_tag || '@bp.test') into v_user;
  if p_principal = 'employee' then
    insert into employees (company_id, user_id, employee_code, department_id, org_unit_id, designation_id, joined_on)
    values (v_co, v_user, 'BP-' || p_tag, (select id from departments order by created_at limit 1), (select id from org_units where name = 'Indore Branch'),
            (select id from designations order by created_at limit 1), current_date);
  end if;
  insert into user_roles (user_id, role_id) values (v_user, v_role);
  return v_auth;
end $$;

-- as a person, under the same row rules as the website
create or replace function pg_temp.as_user(p_auth uuid, p_sql text) returns text language plpgsql as $$
declare r text;
begin
  perform set_config('request.jwt.claim.sub', p_auth::text, true);
  set local role authenticated;
  begin execute p_sql; r := 'ok';
  exception when others then r := 'blocked'; perform set_config('wt.err', sqlerrm, false); end;
  reset role;
  return r;
end $$;

create or replace function pg_temp.sees(p_auth uuid, p_sql text) returns text language plpgsql as $$
declare n bigint;
begin
  perform set_config('request.jwt.claim.sub', p_auth::text, true);
  set local role authenticated;
  execute 'select count(*) from (' || p_sql || ') q' into n;
  reset role;
  return n::text;
end $$;

-- the same statement as the owner (so only triggers / constraints can refuse it)
create or replace function pg_temp.owner(p_sql text) returns text language plpgsql as $$
declare r text;
begin
  begin execute p_sql; r := 'ok';
  exception when others then r := 'blocked'; perform set_config('wt.err', sqlerrm, false); end;
  return r;
end $$;

do $$
declare
  v_lender uuid; v_lender2 uuid; v_product uuid; v_policy uuid;
  banker uuid; plain uuid; outsider uuid; biller uuid;
  v_assess uuid; v_policy2 uuid; viewer uuid; v_a1 uuid; v_a2 uuid; v_rows jsonb; v_app uuid; v_disb uuid; v_before numeric; v_after numeric;
begin
  select id into v_lender from lenders where code = 'QAHDFC' and deleted_at is null limit 1;
  select id into v_lender2 from lenders where code = 'IT45998' and deleted_at is null limit 1;
  select p.id into v_product from products p where p.deleted_at is null order by p.code limit 1;

  banker := pg_temp.mk('banker', array['banking.edit']);
  biller := pg_temp.mk('biller', array['financials.edit']);
  plain := pg_temp.mk('plain', array['dashboard.view']);
  viewer := pg_temp.mk('viewer', array['financials.view']);
  outsider := pg_temp.mk('outsider', array['dashboard.view'], 'partner', 'partner');

  -- ── 1. billing offices of a bank ──────────────────────────────────────────
  perform pg_temp.check('banking.edit may add a billing office',
    pg_temp.as_user(banker, format($q$insert into lender_billing_addresses (lender_id, state_code, label, gstin, address) values (%L, '23', 'Bhopal', '23AAACH2702H1Z6', 'Arera Hills, Bhopal 462011')$q$, v_lender)), 'ok');
  select id into v_a1 from lender_billing_addresses where lender_id = v_lender and state_code = '23';
  perform pg_temp.check('the first office of a bank becomes its default', (select is_default::text from lender_billing_addresses where id = v_a1), 'true');
  perform pg_temp.check('a second office (another state) can be added by billing staff',
    pg_temp.as_user(biller, format($q$insert into lender_billing_addresses (lender_id, state_code, label, gstin, address) values (%L, '27', 'Mumbai', '27AAACH2702H1Z2', 'Lower Parel, Mumbai 400013')$q$, v_lender)), 'ok');
  select id into v_a2 from lender_billing_addresses where lender_id = v_lender and state_code = '27';
  perform pg_temp.check('...and is not the default', (select is_default::text from lender_billing_addresses where id = v_a2), 'false');
  update lender_billing_addresses set is_default = true where id = v_a2;
  perform pg_temp.check('making another the default un-defaults the first', (select is_default::text from lender_billing_addresses where id = v_a1), 'false');
  perform pg_temp.check('...only one default per bank', (select count(*)::text from lender_billing_addresses where lender_id = v_lender and is_default and deleted_at is null), '1');
  perform pg_temp.check('a GSTIN that does not start with the state code is refused',
    pg_temp.owner(format($q$insert into lender_billing_addresses (lender_id, state_code, gstin, address) values (%L, '09', '23AAACH2702H1Z6', 'Somewhere in Lucknow')$q$, v_lender)), 'blocked');
  perform pg_temp.check('a malformed GSTIN is refused',
    pg_temp.owner(format($q$insert into lender_billing_addresses (lender_id, state_code, gstin, address) values (%L, '09', '09BAD', 'Somewhere in Lucknow')$q$, v_lender)), 'blocked');
  perform pg_temp.check('the same GSTIN twice for one bank is refused',
    pg_temp.owner(format($q$insert into lender_billing_addresses (lender_id, state_code, gstin, address) values (%L, '23', '23AAACH2702H1Z6', 'Second copy, Bhopal')$q$, v_lender)), 'blocked');
  perform pg_temp.check('an office without a GSTIN is allowed (fill it in later)',
    pg_temp.owner(format($q$insert into lender_billing_addresses (lender_id, state_code, address) values (%L, '09', 'Hazratganj, Lucknow 226001')$q$, v_lender)), 'ok');
  perform pg_temp.check('an empty address is refused',
    pg_temp.owner(format($q$insert into lender_billing_addresses (lender_id, state_code, address) values (%L, '24', ' ')$q$, v_lender)), 'blocked');
  perform pg_temp.check('a person with no banking or billing tick cannot add one',
    pg_temp.as_user(plain, format($q$insert into lender_billing_addresses (lender_id, state_code, address) values (%L, '24', 'Ahmedabad head office')$q$, v_lender)), 'blocked');
  perform pg_temp.check('staff can read the offices', pg_temp.sees(plain, 'select 1 from lender_billing_addresses'), (select count(*)::text from lender_billing_addresses));
  perform pg_temp.check('a partner cannot read them', pg_temp.sees(outsider, 'select 1 from lender_billing_addresses'), '0');
  update lender_billing_addresses set deleted_at = now() where id = v_a2;
  perform pg_temp.check('removing the default office leaves no default (the form picks one)', (select count(*)::text from lender_billing_addresses where lender_id = v_lender and is_default and deleted_at is null), '0');

  -- ── 2. invoice defaults of a bank ─────────────────────────────────────────
  perform pg_temp.check('banking.edit saves the invoice defaults',
    pg_temp.as_user(banker, format($q$insert into lender_invoice_settings (lender_id, gst_rate, sac_code, due_days, reverse_charge, business_unit, partner_code, invoice_note) values (%L, 18, '997159', 45, false, 'HDFC Bank - Home Loans', 'DSA-1234', 'Quote the invoice number')$q$, v_lender)), 'ok');
  perform pg_temp.check('a SAC with letters is refused', pg_temp.owner(format($q$update lender_invoice_settings set sac_code = 'ABCD' where lender_id = %L$q$, v_lender)), 'blocked');
  perform pg_temp.check('a GST rate above 40 is refused', pg_temp.owner(format($q$update lender_invoice_settings set gst_rate = 41 where lender_id = %L$q$, v_lender)), 'blocked');
  perform pg_temp.as_user(plain, format($q$update lender_invoice_settings set due_days = 1 where lender_id = %L$q$, v_lender));
  perform pg_temp.check('a plain staff member cannot change them (the value stays 45)', (select due_days::text from lender_invoice_settings where lender_id = v_lender), '45');
  perform pg_temp.check('a partner cannot read the defaults', pg_temp.sees(outsider, 'select 1 from lender_invoice_settings'), '0');

  -- ── 3. slabs on the policy ────────────────────────────────────────────────
  insert into lender_products (lender_id, product_id, effective_from) values (v_lender, v_product, date '2031-01-01') returning id into v_policy;
  perform pg_temp.check('FOIR slabs with a gap-free, touching layout are accepted',
    pg_temp.owner(format($q$update lender_products set foir_slabs = '[{"from":0,"to":25000,"percent":50,"tenure":180},{"from":25000,"to":50000,"percent":60,"tenure":240},{"from":50000,"to":null,"percent":70,"tenure":300}]' where id = %L$q$, v_policy)), 'ok');
  perform pg_temp.check('slabs given out of order are still checked and accepted',
    pg_temp.owner(format($q$update lender_products set ltv_slabs = '[{"from":3000000,"to":null,"percent":75},{"from":0,"to":3000000,"percent":90,"tenure":240}]' where id = %L$q$, v_policy)), 'ok');
  perform pg_temp.check('overlapping slabs are refused',
    pg_temp.owner(format($q$update lender_products set foir_slabs = '[{"from":0,"to":30000,"percent":50},{"from":25000,"to":50000,"percent":60}]' where id = %L$q$, v_policy)), 'blocked');
  perform pg_temp.check('an open-ended slab in the middle is refused',
    pg_temp.owner(format($q$update lender_products set foir_slabs = '[{"from":0,"to":null,"percent":50},{"from":25000,"to":50000,"percent":60}]' where id = %L$q$, v_policy)), 'blocked');
  perform pg_temp.check('"to" must be above "from"',
    pg_temp.owner(format($q$update lender_products set ltv_slabs = '[{"from":100,"to":100,"percent":80}]' where id = %L$q$, v_policy)), 'blocked');
  perform pg_temp.check('a percent above 100 is refused',
    pg_temp.owner(format($q$update lender_products set ltv_slabs = '[{"from":0,"to":100,"percent":120}]' where id = %L$q$, v_policy)), 'blocked');
  perform pg_temp.check('a slab without a percent is refused',
    pg_temp.owner(format($q$update lender_products set foir_slabs = '[{"from":0,"to":100}]' where id = %L$q$, v_policy)), 'blocked');
  perform pg_temp.check('a tenure with decimals is refused',
    pg_temp.owner(format($q$update lender_products set ltv_slabs = '[{"from":0,"to":100,"percent":80,"tenure":12.5}]' where id = %L$q$, v_policy)), 'blocked');
  perform pg_temp.check('a negative start is refused',
    pg_temp.owner(format($q$update lender_products set ltv_slabs = '[{"from":-5,"to":100,"percent":80}]' where id = %L$q$, v_policy)), 'blocked');
  perform pg_temp.check('additional income: rental at 50% is accepted',
    pg_temp.owner(format($q$update lender_products set additional_income = '[{"type":"Rental income","percent":50},{"type":"Bonus / incentive","percent":100,"note":"2 years proof"}]' where id = %L$q$, v_policy)), 'ok');
  perform pg_temp.check('additional income: the same kind twice is refused',
    pg_temp.owner(format($q$update lender_products set additional_income = '[{"type":"Rental income","percent":50},{"type":"rental income ","percent":40}]' where id = %L$q$, v_policy)), 'blocked');
  perform pg_temp.check('additional income: a percent above 100 is refused',
    pg_temp.owner(format($q$update lender_products set additional_income = '[{"type":"Pension","percent":150}]' where id = %L$q$, v_policy)), 'blocked');
  perform pg_temp.check('additional income: a row without a name is refused',
    pg_temp.owner(format($q$update lender_products set additional_income = '[{"type":"","percent":50}]' where id = %L$q$, v_policy)), 'blocked');

  -- picking a slab
  perform pg_temp.check('income 20,000 -> first FOIR slab (50%)', (policy_slab_pick((select foir_slabs from lender_products where id = v_policy), 20000) ->> 'percent'), '50');
  perform pg_temp.check('income exactly 25,000 -> the higher slab (60%)', (policy_slab_pick((select foir_slabs from lender_products where id = v_policy), 25000) ->> 'percent'), '60');
  perform pg_temp.check('income 90,000 -> the open-ended slab (70%)', (policy_slab_pick((select foir_slabs from lender_products where id = v_policy), 90000) ->> 'percent'), '70');
  perform pg_temp.check('...and its tenure (300 months)', (policy_slab_pick((select foir_slabs from lender_products where id = v_policy), 90000) ->> 'tenure'), '300');
  perform pg_temp.check('amount 2,000,000 -> LTV 90%', (policy_slab_pick((select ltv_slabs from lender_products where id = v_policy), 2000000) ->> 'percent'), '90');
  perform pg_temp.check('amount 5,000,000 -> LTV 75%', (policy_slab_pick((select ltv_slabs from lender_products where id = v_policy), 5000000) ->> 'percent'), '75');
  perform pg_temp.check('no slabs -> nothing picked', coalesce(policy_slab_pick('[]'::jsonb, 100)::text, 'none'), 'none');
  perform pg_temp.check('no income -> nothing picked', coalesce(policy_slab_pick((select foir_slabs from lender_products where id = v_policy), null)::text, 'none'), 'none');

  -- ── 4. payout slabs (staff only) ──────────────────────────────────────────
  perform pg_temp.check('banking.edit saves payout slabs',
    pg_temp.as_user(banker, format($q$insert into lender_policy_payout (lender_product_id, slabs) values (%L, '[{"from":0,"to":2500000,"percent":0.8},{"from":2500000,"to":null,"percent":1}]')$q$, v_policy)), 'ok');
  perform pg_temp.as_user(plain, format($q$update lender_policy_payout set slabs = '[]' where lender_product_id = %L$q$, v_policy));
  perform pg_temp.check('a plain staff member cannot change them (still 2 slabs)', (select jsonb_array_length(slabs)::text from lender_policy_payout where lender_product_id = v_policy), '2');
  perform pg_temp.check('a fixed amount instead of a percent is allowed',
    pg_temp.owner(format($q$update lender_policy_payout set slabs = '[{"from":0,"to":1000000,"fixed":5000}]' where lender_product_id = %L$q$, v_policy)), 'ok');
  perform pg_temp.check('a payout slab with neither is refused',
    pg_temp.owner(format($q$update lender_policy_payout set slabs = '[{"from":0,"to":1000000}]' where lender_product_id = %L$q$, v_policy)), 'blocked');
  perform pg_temp.check('overlapping payout slabs are refused',
    pg_temp.owner(format($q$update lender_policy_payout set slabs = '[{"from":0,"to":3000000,"percent":1},{"from":2000000,"to":null,"percent":2}]' where lender_product_id = %L$q$, v_policy)), 'blocked');
  update lender_policy_payout set slabs = '[{"from":0,"to":2500000,"percent":0.8},{"from":2500000,"to":null,"percent":1}]' where lender_product_id = v_policy;
  perform pg_temp.check('a partner cannot read the payout slabs', pg_temp.sees(outsider, 'select 1 from lender_policy_payout'), '0');
  perform pg_temp.check('staff can', pg_temp.sees(plain, 'select 1 from lender_policy_payout'), '1');
  insert into lender_products (lender_id, product_id, effective_from) values (v_lender, v_product, date '2032-01-01') returning id into v_policy2;
  insert into lender_policy_payout (lender_product_id, slabs) values (v_policy2, '[{"from":0,"to":null,"percent":1}]');
  delete from lender_products where id = v_policy2;
  perform pg_temp.check('deleting a policy deletes its payout slabs', (select count(*)::text from lender_policy_payout where lender_product_id = v_policy2), '0');

  -- ── 5. the payout slab feeds the invoice rate ─────────────────────────────
  select d.id, d.application_id into v_disb, v_app from disbursements d
   where d.lender_id = v_lender and d.deleted_at is null order by d.disbursed_on limit 1;
  -- the demo disbursements are already on invoices; free this one (rolled back with everything else)
  if v_disb is not null then
    begin
      perform set_config('app.allow_invoice_edit', 'on', true);
      delete from invoice_lines where disbursement_id = v_disb;
    exception when others then v_disb := null; raise notice 'SKIP | could not free a disbursement: %', sqlerrm; end;
  end if;
  if v_disb is not null then
    select p.id into v_product from applications a join products p on p.id = a.product_id where a.id = v_app;
    update lender_products set product_id = v_product where id = v_policy;
    update lender_products set effective_from = date '2019-06-01' where id = v_policy;
    update lender_policy_payout set slabs = '[{"from":0,"to":100,"percent":9},{"from":100,"to":null,"percent":0.65}]' where lender_product_id = v_policy;
    perform set_config('request.jwt.claim.sub', viewer::text, true);
    perform pg_temp.check('the invoice rate follows the payout slab for the loan amount',
      (select rate_percent::text from invoiceable_disbursements(v_lender, date '2000-01-01', date '2100-01-01') where disbursement_id = v_disb), '0.65');
    update lender_policy_payout set slabs = '[{"from":0,"to":null,"fixed":7500}]' where lender_product_id = v_policy;
    perform pg_temp.check('a fixed payout slab fills the fixed amount',
      (select fixed_amount::text from invoiceable_disbursements(v_lender, date '2000-01-01', date '2100-01-01') where disbursement_id = v_disb), '7500');
    perform pg_temp.check('...and leaves the percent empty',
      coalesce((select rate_percent::text from invoiceable_disbursements(v_lender, date '2000-01-01', date '2100-01-01') where disbursement_id = v_disb), 'none'), 'none');
    update lender_policy_payout set slabs = '[]' where lender_product_id = v_policy;
    select rate_percent into v_after from invoiceable_disbursements(v_lender, date '2000-01-01', date '2100-01-01') where disbursement_id = v_disb;
    perform pg_temp.check('with no slabs the rate comes from the commission rule as before (no slab value)', (v_after is distinct from 0.65 and v_after is distinct from 9)::text, 'true');
    perform set_config('request.jwt.claim.sub', '', true);
  end if;

  -- ── 6. matching uses the slabs ────────────────────────────────────────────
  select ca.application_id, ca.id, a.product_id into v_app, v_assess, v_product from credit_assessments ca join applications a on a.id = ca.application_id where ca.is_current limit 1;
  if v_app is not null then
    update lender_products set is_active = false where id = v_policy;   -- one policy per bank and product, so the result is clear
    update credit_assessments set total_monthly_income = 40000, foir_percent = 55, ltv_percent = 70 where id = v_assess;
    update applications set requested_amount = 5000000 where id = v_app;
    insert into lender_products (lender_id, product_id, effective_from, max_foir_percent, max_ltv_percent, max_tenure_months, max_amount)
    values (v_lender, v_product, date '2019-01-01', 50, 60, 360, 90000000) returning id into v_policy2;
    perform recommend_lenders(v_app);
    perform pg_temp.check('with only the single maximums (FOIR 50, LTV 60) the file is not eligible',
      (select eligibility::text from lender_recommendations where credit_assessment_id = v_assess and lender_id = v_lender), 'ineligible');
    update lender_products set foir_slabs = '[{"from":0,"to":30000,"percent":40,"tenure":120},{"from":30000,"to":null,"percent":60,"tenure":240}]',
                               ltv_slabs = '[{"from":0,"to":3000000,"percent":90,"tenure":300},{"from":3000000,"to":null,"percent":75,"tenure":200}]' where id = v_policy2;
    perform recommend_lenders(v_app);
    perform pg_temp.check('with slabs (income 40,000 -> FOIR 60; amount 50 lakh -> LTV 75) the same file is eligible',
      (select eligibility::text from lender_recommendations where credit_assessment_id = v_assess and lender_id = v_lender), 'eligible');
    perform pg_temp.check('...and the indicative tenure is the shortest slab tenure (200 months)',
      (select indicative_tenure_months::text from lender_recommendations where credit_assessment_id = v_assess and lender_id = v_lender), '200');
    update lender_products set ltv_slabs = '[{"from":0,"to":3000000,"percent":90},{"from":3000000,"to":null,"percent":65}]' where id = v_policy2;
    perform recommend_lenders(v_app);
    perform pg_temp.check('a stricter LTV slab (65 < 70 assessed) lowers the match to conditional',
      (select eligibility::text from lender_recommendations where credit_assessment_id = v_assess and lender_id = v_lender), 'conditional');
  end if;

  perform pg_temp.check('lender matching now reads the slabs',
    (position('policy_slab_pick' in pg_get_functiondef('public.recommend_lenders(uuid)'::regprocedure)) > 0)::text, 'true');
  perform pg_temp.check('...and still keeps its staff-only check',
    (position('assert_staff' in pg_get_functiondef('public.recommend_lenders(uuid)'::regprocedure)) > 0)::text, 'true');
end $$;

rollback;
