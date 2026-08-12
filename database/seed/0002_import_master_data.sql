-- ═══════════════════════════════════════════════════════════════════════════
-- MASTER DATA IMPORT  (BUG-03)
-- ═══════════════════════════════════════════════════════════════════════════
-- Loads the eight CSV templates in docs/templates/ into their tables.
--
-- The templates address rows by human-readable CODE (`HDFC`, `HL-SAL`, `MP`)
-- because nobody can be asked to type a UUID into a spreadsheet. This script
-- resolves those codes to foreign keys and FAILS LOUDLY on an unresolvable
-- one rather than inserting a null and silently orphaning the row.
--
-- ── Order matters ────────────────────────────────────────────────────────────
--   01 categories → 02 products → 03 lenders → 04 lender_products
--   → 05 commission rules → 06 slabs;  07 geography → 08 pincodes
--
-- ── Usage ────────────────────────────────────────────────────────────────────
--   psql "$CONN" -v ON_ERROR_STOP=1 -v dir=/f/borofirst/docs/templates \
--        -f database/seed/0002_import_master_data.sql
--
-- Re-running is safe: every insert is keyed on the natural code and updates
-- rather than duplicates.
--
-- ── What this script will NOT do ─────────────────────────────────────────────
-- It does not invent a single value. If 05_commission_rules.csv is empty, zero
-- commission rules are created and the engine keeps refusing to pay — which is
-- the designed behaviour, asserted by test F1. Commission rates have been
-- pending client confirmation since Phase 02 (MB-01); an empty file here is an
-- accurate representation of that, not a failure of this script.
-- ═══════════════════════════════════════════════════════════════════════════

\set ON_ERROR_STOP on

begin;

-- ── Staging ─────────────────────────────────────────────────────────────────
-- Text columns throughout: a malformed number in the CSV should surface as a
-- named cast failure on a known row, not abort the COPY with a byte offset.
create temp table stg_categories (
  code text, name text, is_secured text, requires_property text, sort_order text
) on commit drop;

create temp table stg_products (
  category_code text, code text, name text, description text,
  min_amount text, max_amount text, min_tenure_months text, max_tenure_months text,
  requires_legal_review text, requires_technical_review text,
  requires_property text, requires_insurance text
) on commit drop;

create temp table stg_lenders (
  code text, name text, legal_name text, lender_type text, website text,
  login_portal_url text, is_empanelled text, empanelled_on text,
  agreement_valid_till text, default_payout_cycle_days text
) on commit drop;

create temp table stg_lender_products (
  lender_code text, product_code text, min_amount text, max_amount text,
  min_tenure_months text, max_tenure_months text, max_ltv_percent text,
  max_foir_percent text, min_cibil_score text, min_age_years text,
  max_age_years text, min_business_vintage_months text, interest_rate_min text,
  interest_rate_max text, processing_fee_percent text, processing_fee_min text,
  processing_fee_max text, legal_charges text, technical_charges text,
  login_to_sanction_tat_days text, sanction_to_disbursement_tat_days text,
  requires_legal_review text, requires_technical_review text,
  effective_from text, effective_to text
) on commit drop;

create temp table stg_rules (
  code text, name text, rule_kind text, calc_type text, base text,
  trigger_event text, lender_code text, product_code text, partner_tier text,
  rate_percent text, fixed_amount text, min_payout text, max_payout text,
  priority text, effective_from text, effective_to text, notes text
) on commit drop;

create temp table stg_slabs (
  rule_code text, from_amount text, to_amount text, rate_percent text,
  fixed_amount text, is_cliff text, sort_order text
) on commit drop;

create temp table stg_geo (
  state_code text, district_code text, district_name text,
  city_name text, city_tier text
) on commit drop;

create temp table stg_pincodes (
  pincode text, state_code text, city_name text, area_name text,
  is_serviceable text, is_high_risk text, high_risk_reason text
) on commit drop;

-- ── Loading the CSVs ────────────────────────────────────────────────────────
-- These paths are RELATIVE and resolve against the working directory of the
-- psql CLIENT, not the server. psql performs no variable interpolation inside
-- \copy, so the directory cannot be passed as a variable — run from the
-- template directory:
--
--   cd docs/templates
--   psql "$CONN" -v ON_ERROR_STOP=1 -f ../../database/seed/0002_import_master_data.sql
--
\copy stg_categories      from '01_product_categories.csv'         with (format csv, header true)
\copy stg_products        from '02_products.csv'                   with (format csv, header true)
\copy stg_lenders         from '03_lenders.csv'                    with (format csv, header true)
\copy stg_lender_products from '04_lender_products.csv'            with (format csv, header true)
\copy stg_rules           from '05_commission_rules.csv'           with (format csv, header true)
\copy stg_slabs           from '06_commission_rule_slabs.csv'      with (format csv, header true)
\copy stg_geo             from '07_geography_districts_cities.csv' with (format csv, header true)
\copy stg_pincodes        from '08_pincodes.csv'                   with (format csv, header true)

-- Drop the guidance rows. `#` is the template's comment marker; a blank first
-- column is a trailing newline. Neither is data.
delete from stg_categories      where code is null        or code like '#%';
delete from stg_products        where code is null        or category_code like '#%';
delete from stg_lenders         where code is null        or code like '#%';
delete from stg_lender_products where lender_code is null or lender_code like '#%';
delete from stg_rules           where code is null        or code like '#%';
delete from stg_slabs           where rule_code is null   or rule_code like '#%';
delete from stg_geo             where state_code is null  or state_code like '#%';
delete from stg_pincodes        where pincode is null     or pincode like '#%';

-- ── Helpers ─────────────────────────────────────────────────────────────────
-- Empty string and whitespace both mean "not supplied"; a spreadsheet export
-- cannot distinguish them and neither should the load.
create or replace function pg_temp.nz(t text) returns text
  language sql immutable as $$ select nullif(btrim(coalesce(t,'')), '') $$;

create or replace function pg_temp.nb(t text) returns boolean
  language sql immutable as $$ select pg_temp.nz(t)::boolean $$;

create or replace function pg_temp.nn(t text) returns numeric
  language sql immutable as $$ select pg_temp.nz(t)::numeric $$;

create or replace function pg_temp.ni(t text) returns integer
  language sql immutable as $$ select pg_temp.nz(t)::integer $$;

create or replace function pg_temp.nd(t text) returns date
  language sql immutable as $$ select pg_temp.nz(t)::date $$;

-- ── 01 · Product categories ─────────────────────────────────────────────────
insert into product_categories (code, name, is_secured, requires_property, sort_order)
select pg_temp.nz(code), pg_temp.nz(name),
       coalesce(pg_temp.nb(is_secured), false),
       coalesce(pg_temp.nb(requires_property), false),
       coalesce(pg_temp.ni(sort_order), 0)
  from stg_categories
on conflict (code) do update
   set name = excluded.name,
       is_secured = excluded.is_secured,
       requires_property = excluded.requires_property,
       sort_order = excluded.sort_order,
       updated_at = now();

-- ── 02 · Products ───────────────────────────────────────────────────────────
do $$
declare v_bad text;
begin
  select string_agg(distinct category_code, ', ') into v_bad
    from stg_products s
   where not exists (select 1 from product_categories c
                      where c.code = pg_temp.nz(s.category_code));
  if v_bad is not null then
    raise exception 'Unknown category_code in 02_products.csv: %', v_bad;
  end if;
end $$;

insert into products (
  category_id, code, name, description, min_amount, max_amount,
  min_tenure_months, max_tenure_months, requires_legal_review,
  requires_technical_review, requires_property, requires_insurance)
select c.id, pg_temp.nz(s.code), pg_temp.nz(s.name), pg_temp.nz(s.description),
       pg_temp.nn(s.min_amount), pg_temp.nn(s.max_amount),
       pg_temp.ni(s.min_tenure_months), pg_temp.ni(s.max_tenure_months),
       coalesce(pg_temp.nb(s.requires_legal_review), false),
       coalesce(pg_temp.nb(s.requires_technical_review), false),
       coalesce(pg_temp.nb(s.requires_property), false),
       coalesce(pg_temp.nb(s.requires_insurance), false)
  from stg_products s
  join product_categories c on c.code = pg_temp.nz(s.category_code)
on conflict (code) where deleted_at is null do update
   set category_id = excluded.category_id,
       name = excluded.name,
       description = excluded.description,
       min_amount = excluded.min_amount,
       max_amount = excluded.max_amount,
       min_tenure_months = excluded.min_tenure_months,
       max_tenure_months = excluded.max_tenure_months,
       requires_legal_review = excluded.requires_legal_review,
       requires_technical_review = excluded.requires_technical_review,
       requires_property = excluded.requires_property,
       requires_insurance = excluded.requires_insurance,
       updated_at = now();

-- ── 03 · Lenders ────────────────────────────────────────────────────────────
insert into lenders (
  code, name, legal_name, lender_type, website, login_portal_url,
  is_empanelled, empanelled_on, agreement_valid_till, default_payout_cycle_days)
select pg_temp.nz(code), pg_temp.nz(name), pg_temp.nz(legal_name),
       pg_temp.nz(lender_type)::lender_type, pg_temp.nz(website),
       pg_temp.nz(login_portal_url),
       coalesce(pg_temp.nb(is_empanelled), false),
       pg_temp.nd(empanelled_on), pg_temp.nd(agreement_valid_till),
       pg_temp.ni(default_payout_cycle_days)::smallint
  from stg_lenders
on conflict (code) where deleted_at is null do update
   set name = excluded.name,
       legal_name = excluded.legal_name,
       lender_type = excluded.lender_type,
       website = excluded.website,
       login_portal_url = excluded.login_portal_url,
       is_empanelled = excluded.is_empanelled,
       empanelled_on = excluded.empanelled_on,
       agreement_valid_till = excluded.agreement_valid_till,
       default_payout_cycle_days = excluded.default_payout_cycle_days,
       updated_at = now();

-- ── 04 · Lender products ────────────────────────────────────────────────────
do $$
declare v_bad text;
begin
  select string_agg(format('%s/%s', lender_code, product_code), ', ')
    into v_bad
    from stg_lender_products s
   where not exists (select 1 from lenders l  where l.code = pg_temp.nz(s.lender_code))
      or not exists (select 1 from products p where p.code = pg_temp.nz(s.product_code));
  if v_bad is not null then
    raise exception 'Unknown lender_code/product_code in 04_lender_products.csv: %', v_bad;
  end if;
end $$;

insert into lender_products (
  lender_id, product_id, min_amount, max_amount, min_tenure_months,
  max_tenure_months, max_ltv_percent, max_foir_percent, min_cibil_score,
  min_age_years, max_age_years, min_business_vintage_months,
  interest_rate_min, interest_rate_max, processing_fee_percent,
  processing_fee_min, processing_fee_max, legal_charges, technical_charges,
  login_to_sanction_tat_days, sanction_to_disbursement_tat_days,
  requires_legal_review, requires_technical_review, effective_from, effective_to)
select l.id, p.id,
       pg_temp.nn(s.min_amount), pg_temp.nn(s.max_amount),
       pg_temp.ni(s.min_tenure_months), pg_temp.ni(s.max_tenure_months),
       pg_temp.nn(s.max_ltv_percent), pg_temp.nn(s.max_foir_percent),
       pg_temp.ni(s.min_cibil_score),
       pg_temp.ni(s.min_age_years)::smallint,
       pg_temp.ni(s.max_age_years)::smallint,
       pg_temp.ni(s.min_business_vintage_months),
       pg_temp.nn(s.interest_rate_min), pg_temp.nn(s.interest_rate_max),
       pg_temp.nn(s.processing_fee_percent), pg_temp.nn(s.processing_fee_min),
       pg_temp.nn(s.processing_fee_max), pg_temp.nn(s.legal_charges),
       pg_temp.nn(s.technical_charges),
       pg_temp.ni(s.login_to_sanction_tat_days)::smallint,
       pg_temp.ni(s.sanction_to_disbursement_tat_days)::smallint,
       coalesce(pg_temp.nb(s.requires_legal_review), false),
       coalesce(pg_temp.nb(s.requires_technical_review), false),
       coalesce(pg_temp.nd(s.effective_from), current_date),
       pg_temp.nd(s.effective_to)
  from stg_lender_products s
  join lenders  l on l.code = pg_temp.nz(s.lender_code)
  join products p on p.code = pg_temp.nz(s.product_code)
 where not exists (
   select 1 from lender_products x
    where x.lender_id = l.id and x.product_id = p.id
      and x.effective_from = coalesce(pg_temp.nd(s.effective_from), current_date));

-- ── 05 · Commission rules ───────────────────────────────────────────────────
-- These are the values that must NEVER be invented. Every one comes from the
-- client's file or the table stays empty.
do $$
declare v_bad text;
begin
  select string_agg(distinct lender_code, ', ') into v_bad
    from stg_rules s
   where pg_temp.nz(s.lender_code) is not null
     and not exists (select 1 from lenders l where l.code = pg_temp.nz(s.lender_code));
  if v_bad is not null then
    raise exception 'Unknown lender_code in 05_commission_rules.csv: %', v_bad;
  end if;

  select string_agg(distinct product_code, ', ') into v_bad
    from stg_rules s
   where pg_temp.nz(s.product_code) is not null
     and not exists (select 1 from products p where p.code = pg_temp.nz(s.product_code));
  if v_bad is not null then
    raise exception 'Unknown product_code in 05_commission_rules.csv: %', v_bad;
  end if;
end $$;

insert into commission_rules (
  company_id, code, name, rule_kind, calc_type, base, trigger_event,
  lender_id, product_id, partner_tier, rate_percent, fixed_amount,
  min_payout, max_payout, priority, effective_from, effective_to, notes)
select (select id from companies order by created_at limit 1),
       pg_temp.nz(s.code), pg_temp.nz(s.name), pg_temp.nz(s.rule_kind),
       pg_temp.nz(s.calc_type)::commission_calc_type,
       pg_temp.nz(s.base), pg_temp.nz(s.trigger_event),
       l.id, p.id,
       pg_temp.nz(s.partner_tier)::partner_tier,
       pg_temp.nn(s.rate_percent), pg_temp.nn(s.fixed_amount),
       pg_temp.nn(s.min_payout), pg_temp.nn(s.max_payout),
       coalesce(pg_temp.ni(s.priority), 0),
       coalesce(pg_temp.nd(s.effective_from), current_date),
       pg_temp.nd(s.effective_to), pg_temp.nz(s.notes)
  from stg_rules s
  left join lenders  l on l.code = pg_temp.nz(s.lender_code)
  left join products p on p.code = pg_temp.nz(s.product_code)
on conflict (company_id, code) do update
   set name = excluded.name,
       rule_kind = excluded.rule_kind,
       calc_type = excluded.calc_type,
       base = excluded.base,
       trigger_event = excluded.trigger_event,
       lender_id = excluded.lender_id,
       product_id = excluded.product_id,
       partner_tier = excluded.partner_tier,
       rate_percent = excluded.rate_percent,
       fixed_amount = excluded.fixed_amount,
       min_payout = excluded.min_payout,
       max_payout = excluded.max_payout,
       priority = excluded.priority,
       effective_from = excluded.effective_from,
       effective_to = excluded.effective_to,
       notes = excluded.notes,
       updated_at = now();

-- ── 06 · Slabs ──────────────────────────────────────────────────────────────
do $$
declare v_bad text;
begin
  select string_agg(distinct rule_code, ', ') into v_bad
    from stg_slabs s
   where not exists (select 1 from commission_rules r where r.code = pg_temp.nz(s.rule_code));
  if v_bad is not null then
    raise exception 'Unknown rule_code in 06_commission_rule_slabs.csv: %', v_bad;
  end if;
end $$;

-- Slabs are replaced wholesale per rule. A partial update would leave an
-- orphaned band silently altering every future calculation.
delete from commission_rule_slabs
 where commission_rule_id in (
   select r.id from commission_rules r
    join stg_slabs s on s.rule_code = r.code);

insert into commission_rule_slabs (
  commission_rule_id, from_amount, to_amount, rate_percent, fixed_amount,
  is_cliff, sort_order)
select r.id, pg_temp.nn(s.from_amount), pg_temp.nn(s.to_amount),
       pg_temp.nn(s.rate_percent), pg_temp.nn(s.fixed_amount),
       coalesce(pg_temp.nb(s.is_cliff), false),
       coalesce(pg_temp.ni(s.sort_order), 0)
  from stg_slabs s
  join commission_rules r on r.code = pg_temp.nz(s.rule_code);

-- ── 07 · Districts and cities ───────────────────────────────────────────────
do $$
declare v_bad text;
begin
  select string_agg(distinct state_code, ', ') into v_bad
    from stg_geo s
   where not exists (select 1 from states st where st.code = pg_temp.nz(s.state_code));
  if v_bad is not null then
    raise exception 'Unknown state_code in 07_geography: %', v_bad;
  end if;
end $$;

insert into districts (state_id, code, name)
select distinct st.id, pg_temp.nz(s.district_code), pg_temp.nz(s.district_name)
  from stg_geo s
  join states st on st.code = pg_temp.nz(s.state_code)
 where not exists (
   select 1 from districts d
    where d.state_id = st.id and d.name = pg_temp.nz(s.district_name));

insert into cities (district_id, name, tier)
select d.id, pg_temp.nz(s.city_name), pg_temp.ni(s.city_tier)::smallint
  from stg_geo s
  join states st on st.code = pg_temp.nz(s.state_code)
  join districts d on d.state_id = st.id and d.name = pg_temp.nz(s.district_name)
 where pg_temp.nz(s.city_name) is not null
   and not exists (
     select 1 from cities c
      where c.district_id = d.id and c.name = pg_temp.nz(s.city_name));

-- ── 08 · Pincodes ───────────────────────────────────────────────────────────
do $$
declare v_bad text;
begin
  select string_agg(format('%s (%s/%s)', pincode, state_code, city_name), ', ')
    into v_bad
    from stg_pincodes s
   where not exists (
     select 1 from cities c
       join districts d on d.id = c.district_id
       join states st on st.id = d.state_id
      where st.code = pg_temp.nz(s.state_code)
        and c.name = pg_temp.nz(s.city_name));
  if v_bad is not null then
    raise exception 'Unknown state/city in 08_pincodes.csv: %  (load 07 first)', v_bad;
  end if;
end $$;

insert into pincodes (pincode, city_id, area_name, is_serviceable, is_high_risk, high_risk_reason)
select pg_temp.nz(s.pincode), c.id, pg_temp.nz(s.area_name),
       coalesce(pg_temp.nb(s.is_serviceable), true),
       coalesce(pg_temp.nb(s.is_high_risk), false),
       pg_temp.nz(s.high_risk_reason)
  from stg_pincodes s
  join states st on st.code = pg_temp.nz(s.state_code)
  join districts d on d.state_id = st.id
  join cities c on c.district_id = d.id and c.name = pg_temp.nz(s.city_name)
on conflict (pincode, coalesce(area_name, '')) do update
   set city_id = excluded.city_id,
       area_name = excluded.area_name,
       is_serviceable = excluded.is_serviceable,
       is_high_risk = excluded.is_high_risk,
       high_risk_reason = excluded.high_risk_reason,
       updated_at = now();

-- ── Report ──────────────────────────────────────────────────────────────────
do $$
begin
  raise notice 'Master data after import:';
  raise notice '  product_categories    %', (select count(*) from product_categories);
  raise notice '  products              %', (select count(*) from products);
  raise notice '  lenders               %', (select count(*) from lenders);
  raise notice '  lender_products       %', (select count(*) from lender_products);
  raise notice '  commission_rules      %', (select count(*) from commission_rules);
  raise notice '  commission_rule_slabs %', (select count(*) from commission_rule_slabs);
  raise notice '  states / districts / cities / pincodes  % / % / % / %',
    (select count(*) from states), (select count(*) from districts),
    (select count(*) from cities), (select count(*) from pincodes);

  if (select count(*) from commission_rules) = 0 then
    raise warning
      'ZERO commission rules. The engine will refuse to calculate any payout '
      '(test F1 asserts exactly this). Rates are pending client confirmation — '
      'open as MB-01 since Phase 02.';
  end if;
end $$;

commit;
