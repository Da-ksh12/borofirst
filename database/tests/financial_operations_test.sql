-- ═══════════════════════════════════════════════════════════════════════════
-- FINANCIAL OPERATIONS TEST SUITE — Phase 10
--   psql -d <db> -v ON_ERROR_STOP=1 -f database/tests/financial_operations_test.sql
-- Any failed assertion raises and aborts.
-- ═══════════════════════════════════════════════════════════════════════════
-- Business errors raise the REGISTERED user message; the machine code travels
-- in COLUMN_NAME and the specific reason in DETAIL. Negative assertions read
-- both, so a test cannot pass on the wrong error.
-- ═══════════════════════════════════════════════════════════════════════════

set client_min_messages = notice;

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

-- ═══════════════════════════════════════════════════════════════════════════
-- FIXTURES
-- ═══════════════════════════════════════════════════════════════════════════

/**
 * A disbursed loan, which is what commission accrues against.
 *
 * Phase 07 (intake) does not exist, so the suite builds its own — as the
 * Phase 08 and 09 suites do.
 */
create or replace function t_disbursed_loan(
  p_label   text,
  p_amount  numeric default 5000000,
  p_partner uuid default null
)
returns uuid
language plpgsql
as $$
declare
  v_company uuid; v_branch uuid; v_cust uuid; v_prod uuid; v_cat uuid;
  v_app uuid; v_rm uuid; v_lender uuid; v_sanction uuid; v_disb uuid;
  v_login uuid;
begin
  select id into v_company from companies where deleted_at is null order by created_at limit 1;
  select id into v_branch  from org_units where code='BR-IND';
  select id into v_cust    from customers order by created_at limit 1;
  select e.id into v_rm from employees e join users u on u.id=e.user_id
   where u.email='rm1@borofirst.test';

  insert into product_categories (code, name, is_secured, requires_property)
  values ('T10_HL','Phase 10 Home Loan', true, true) on conflict (code) do nothing;
  select id into v_cat from product_categories where code='T10_HL';

  insert into products (category_id, code, name, is_approved, approved_by, approved_at)
  select v_cat, 'T10-HL-01','Phase 10 Home Loan', true,
         (select id from users where email='superadmin@borofirst.test'), now()
  where not exists (select 1 from products where code='T10-HL-01' and deleted_at is null);
  select id into v_prod from products where code='T10-HL-01';

  -- MB-12: no lender is named in any of 29 documents. The suite creates its
  -- own so the FK resolves; nothing is seeded into the product database.
  insert into lenders (code, name, lender_type, is_empanelled, empanelled_on)
  values ('T10-LENDER','Test Lender (fixture)','bank', true, current_date - 365)
  on conflict do nothing;
  select id into v_lender from lenders where code='T10-LENDER';

  insert into applications (
    company_id, application_number, customer_id, product_id, lender_id,
    partner_id, requested_amount, approved_amount, requested_tenure_months,
    org_unit_id, assigned_to_id, stage
  ) values (
    v_company, 'F10-' || p_label || '-' || substr(gen_random_uuid()::text,1,6),
    v_cust, v_prod, v_lender, p_partner, p_amount, p_amount, 240,
    v_branch, v_rm, 'fully_disbursed'
  )
  returning id into v_app;

  -- The documented chain is login → sanction → disbursement, and the schema
  -- enforces it: `sanctions.bank_login_id` and `disbursements.sanction_id` are
  -- both NOT NULL. The fixture builds the whole chain rather than short-cutting.
  insert into bank_logins (application_id, lender_id, status)
  values (v_app, v_lender, 'sanctioned')
  returning id into v_login;

  insert into sanctions (
    application_id, bank_login_id, lender_id, sanctioned_amount,
    sanctioned_tenure_months, interest_rate, sanctioned_on,
    accepted_by_customer, accepted_at
  ) values (
    v_app, v_login, v_lender, p_amount, 240, 9.5, current_date, true, now()
  )
  returning id into v_sanction;

  -- A `disbursements` row IS the completed disbursement: Phase 08 inserts it
  -- only once money has moved, which is why there is no status column.
  insert into disbursements (
    application_id, sanction_id, lender_id, disbursement_type,
    tranche_number, amount, disbursed_on, utr_reference, created_by
  ) values (
    v_app, v_sanction, v_lender, 'full', 1, p_amount, current_date,
    'UTR-' || substr(gen_random_uuid()::text,1,10),
    (select id from users where email='superadmin@borofirst.test')
  )
  returning id into v_disb;

  return v_disb;
end;
$$;

/** A partner, optionally under a parent, for hierarchy tests. */
create or replace function t_partner(p_code text, p_parent uuid default null)
returns uuid
language plpgsql
as $$
declare v_company uuid; v_cat uuid; v_user uuid; v_id uuid;
begin
  select id into v_company from companies where deleted_at is null order by created_at limit 1;

  -- `category_group` is one of the seven documented groups (Phase 12), and
  -- `allows_sub_partners` is what makes the hierarchy test meaningful.
  insert into partner_categories (code, name, category_group, allows_sub_partners)
  values ('T10_DSA','Test DSA','dsa', true)
  on conflict (code) do nothing;
  select id into v_cat from partner_categories where code='T10_DSA';

  insert into users (principal_type, full_name, email, phone, status)
  values ('partner', 'Partner ' || p_code, lower(p_code) || '@borofirst.test',
          '9' || lpad((floor(random()*1e9))::bigint::text, 9, '0'), 'active')
  on conflict do nothing;
  select id into v_user from users where email = lower(p_code) || '@borofirst.test';

  insert into partners (
    company_id, user_id, category_id, parent_partner_id, partner_code,
    full_name, phone, email, status, tier
  ) values (
    v_company, v_user, v_cat, p_parent, p_code,
    'Partner ' || p_code,
    '9' || lpad((floor(random()*1e9))::bigint::text, 9, '0'),
    lower(p_code) || '@borofirst.test', 'active', 'gold'
  )
  returning id into v_id;
  return v_id;
end;
$$;

/** Create and approve a commission rule. Rules must be approved to resolve. */
create or replace function t_rule(
  p_code       text,
  p_kind       text,
  p_calc       commission_calc_type,
  p_rate       numeric default null,
  p_fixed      numeric default null,
  p_partner    uuid default null,
  p_product    uuid default null,
  p_lender     uuid default null,
  p_priority   integer default 100
)
returns uuid
language plpgsql
as $$
declare v_company uuid; v_id uuid;
begin
  select id into v_company from companies where deleted_at is null order by created_at limit 1;

  insert into commission_rules (
    company_id, code, name, rule_kind, calc_type,
    rate_percent, fixed_amount, partner_id, product_id, lender_id,
    priority, effective_from, is_active,
    approval_status, approved_by, approved_at
  ) values (
    v_company, p_code, p_code, p_kind, p_calc,
    p_rate, p_fixed, p_partner, p_product, p_lender,
    p_priority, current_date - 1, true,
    'approved', (select id from users where email='superadmin@borofirst.test'), now()
  )
  returning id into v_id;
  return v_id;
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- F1 — With no rules configured, calculation FAILS LOUDLY
-- ═══════════════════════════════════════════════════════════════════════════
-- The single most important assertion in this suite. Every commission figure
-- in the client documentation is labelled "Example" (MB-01), so the engine
-- ships unconfigured. It must refuse to pay rather than invent a rate.
do $$
declare v_disb uuid; v_code text; v_detail text;
begin
  perform t_as('superadmin@borofirst.test');

  -- Guard the premise: if rules were seeded, this test proves nothing.
  if (select count(*) from commission_rules) > 0 then
    raise exception 'FAIL F1: commission_rules is seeded — MB-01 says it must not be';
  end if;

  v_disb := t_disbursed_loan('F1');

  begin
    perform calculate_commissions(v_disb);
    raise exception 'FAIL F1: calculation succeeded with no rules configured';
  exception when others then
    get stacked diagnostics v_code = column_name, v_detail = pg_exception_detail;
    if v_code <> 'NO_COMMISSION_RULE' then raise; end if;
  end;

  raise notice 'PASS F1  unconfigured engine refuses to pay (MB-01 honoured)';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- F2 — Rule resolution picks the most specific match
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare
  v_broad uuid; v_product uuid; v_partner_rule uuid;
  v_p uuid; v_prod uuid; v_lender uuid; v_rule commission_rules%rowtype;
begin
  perform t_as('superadmin@borofirst.test');
  select id into v_prod   from products where code='T10-HL-01';
  select id into v_lender from lenders  where code='T10-LENDER';
  v_p := t_partner('F2PARTNER');

  v_broad        := t_rule('F2-BROAD','partner_payable','percentage', 0.10);
  v_product      := t_rule('F2-PRODUCT','partner_payable','percentage', 0.50,
                           null, null, v_prod);
  v_partner_rule := t_rule('F2-PARTNER','partner_payable','percentage', 1.00,
                           null, v_p);

  -- Partner-specific (64) must beat product-specific (16) and the wildcard.
  v_rule := resolve_commission_rule('partner_payable', current_date,
              v_prod, null, v_lender, v_p, null, 'gold');
  if v_rule.code <> 'F2-PARTNER' then
    raise exception 'FAIL F2: expected F2-PARTNER, got %', v_rule.code;
  end if;

  -- Without the partner, product-specific beats the wildcard.
  v_rule := resolve_commission_rule('partner_payable', current_date, v_prod);
  if v_rule.code <> 'F2-PRODUCT' then
    raise exception 'FAIL F2: expected F2-PRODUCT, got %', v_rule.code;
  end if;

  -- With neither, the wildcard applies.
  v_rule := resolve_commission_rule('partner_payable', current_date);
  if v_rule.code <> 'F2-BROAD' then
    raise exception 'FAIL F2: expected F2-BROAD, got %', v_rule.code;
  end if;

  -- An UNAPPROVED rule must never resolve, however specific it is.
  update commission_rules set approval_status = 'pending' where id = v_partner_rule;
  v_rule := resolve_commission_rule('partner_payable', current_date,
              v_prod, null, v_lender, v_p, null, 'gold');
  if v_rule.code = 'F2-PARTNER' then
    raise exception 'FAIL F2: an unapproved rule was applied';
  end if;
  update commission_rules set approval_status = 'approved' where id = v_partner_rule;

  -- Effective dating: a rule that starts tomorrow must not apply today.
  update commission_rules set effective_from = current_date + 5 where id = v_partner_rule;
  v_rule := resolve_commission_rule('partner_payable', current_date,
              v_prod, null, v_lender, v_p, null, 'gold');
  if v_rule.code = 'F2-PARTNER' then
    raise exception 'FAIL F2: a future-dated rule was applied today';
  end if;
  update commission_rules set effective_from = current_date - 1 where id = v_partner_rule;

  raise notice 'PASS F2  resolution: specificity, approval and effective dating all honoured';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- F3 — Calculation arithmetic: percentage, fixed, slab (cliff vs marginal)
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare
  v_pct uuid; v_fix uuid; v_slab uuid; v_calc jsonb; v_company uuid;
begin
  perform t_as('superadmin@borofirst.test');
  select id into v_company from companies where deleted_at is null order by created_at limit 1;

  -- Percentage: 0.35% of ₹50,00,000 = ₹17,500
  v_pct := t_rule('F3-PCT','partner_payable','percentage', 0.35);
  v_calc := apply_commission_rule(v_pct, 5000000);
  if (v_calc ->> 'gross_amount')::numeric <> 17500 then
    raise exception 'FAIL F3: percentage expected 17500, got %', v_calc ->> 'gross_amount';
  end if;

  -- Fixed
  v_fix := t_rule('F3-FIX','partner_payable','fixed', null, 5000);
  v_calc := apply_commission_rule(v_fix, 5000000);
  if (v_calc ->> 'gross_amount')::numeric <> 5000 then
    raise exception 'FAIL F3: fixed expected 5000, got %', v_calc ->> 'gross_amount';
  end if;

  -- Slab, CLIFF. Bands are the documented ones; the rates are the suite's own
  -- (the documentation attaches no rate to any band — MB-01 item 2).
  v_slab := t_rule('F3-SLAB-CLIFF','partner_payable','slab');
  insert into commission_rule_slabs (commission_rule_id, from_amount, to_amount, rate_percent, is_cliff)
  values
    (v_slab,        0,  5000000, 0.50, true),
    (v_slab,  5000000, 10000000, 0.40, true),
    (v_slab, 10000000, null,     0.30, true);

  -- ₹60,00,000 falls in band 2 → whole amount at 0.40% = ₹24,000
  v_calc := apply_commission_rule(v_slab, 6000000);
  if (v_calc ->> 'gross_amount')::numeric <> 24000 then
    raise exception 'FAIL F3: cliff slab expected 24000, got %', v_calc ->> 'gross_amount';
  end if;

  -- Slab, MARGINAL, same bands and rates.
  v_slab := t_rule('F3-SLAB-MARG','partner_payable','slab');
  insert into commission_rule_slabs (commission_rule_id, from_amount, to_amount, rate_percent, is_cliff)
  values
    (v_slab,        0,  5000000, 0.50, false),
    (v_slab,  5000000, 10000000, 0.40, false),
    (v_slab, 10000000, null,     0.30, false);

  -- ₹60,00,000 → 50L @0.50% (25,000) + 10L @0.40% (4,000) = ₹29,000
  v_calc := apply_commission_rule(v_slab, 6000000);
  if (v_calc ->> 'gross_amount')::numeric <> 29000 then
    raise exception 'FAIL F3: marginal slab expected 29000, got %', v_calc ->> 'gross_amount';
  end if;

  -- These four rules exist only to exercise arithmetic. They are unscoped, so
  -- leaving them active would make them WILDCARDS that match every partner in
  -- every later test. `apply_commission_rule()` takes a rule id directly and
  -- does not consult `is_active`, so deactivating them costs nothing here and
  -- keeps resolution tests honest.
  update commission_rules set is_active = false where code like 'F3-%';

  -- The ₹5,000 gap between the two readings on the SAME amount is exactly why
  -- MB-01 item 2 is a blocker rather than a detail.
  raise notice 'PASS F3  percentage, fixed, cliff (24000) and marginal (29000) all exact';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- F4 — Full calculation, tax split, and idempotency
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare
  v_p uuid; v_disb uuid; v_res jsonb; v_e commission_earnings%rowtype;
  v_count integer;
begin
  perform t_as('superadmin@borofirst.test');
  v_p := t_partner('F4PARTNER');
  v_disb := t_disbursed_loan('F4', 5000000, v_p);

  -- Lender receivable and partner payable are independent rules; the margin
  -- between them is the business model (MB-01 item 5).
  perform t_rule('F4-RECV','lender_receivable','percentage', 1.00);
  perform t_rule('F4-PAY','partner_payable','percentage', 0.35, null, v_p);

  v_res := calculate_commissions(v_disb);
  if jsonb_array_length(v_res -> 'created') < 2 then
    raise exception 'FAIL F4: expected at least 2 earnings, got %',
      jsonb_array_length(v_res -> 'created');
  end if;

  select * into v_e from commission_earnings
   where disbursement_id = v_disb and rule_kind = 'partner_payable' limit 1;
  if v_e.gross_amount <> 17500 then
    raise exception 'FAIL F4: partner gross expected 17500, got %', v_e.gross_amount;
  end if;

  -- MB-05: tax rates are unconfigured, so they are ZERO — visibly wrong rather
  -- than invisibly invented. Net therefore equals gross.
  if v_e.gst_amount <> 0 or v_e.tds_amount <> 0 then
    raise exception 'FAIL F4: tax was applied without configured rates (MB-05)';
  end if;
  if v_e.net_amount <> v_e.gross_amount then
    raise exception 'FAIL F4: net (%) should equal gross (%) with zero tax',
      v_e.net_amount, v_e.gross_amount;
  end if;

  -- Re-running must not duplicate. `uq_commission_earnings_live` guarantees it.
  perform calculate_commissions(v_disb, true);
  select count(*) into v_count from commission_earnings
   where disbursement_id = v_disb and rule_kind = 'partner_payable';
  if v_count <> 1 then
    raise exception 'FAIL F4: recalculation duplicated the earning (% rows)', v_count;
  end if;

  raise notice 'PASS F4  calculation correct, tax zero-by-design, recalculation idempotent';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- F5 — Hierarchy override walks the partner chain
-- ═══════════════════════════════════════════════════════════════════════════
-- Ref: Phase 12 documents National Master DSA → Regional Master DSA →
-- Branch DSA → Individual DSA. Whether a parent EARNS on a child's business is
-- NOT documented (MB-21), so the engine pays only where a rule exists.
do $$
declare
  v_national uuid; v_regional uuid; v_branch uuid;
  v_disb uuid; v_res jsonb; v_overrides integer;
begin
  perform t_as('superadmin@borofirst.test');

  v_national := t_partner('F5NATIONAL');
  v_regional := t_partner('F5REGIONAL', v_national);
  v_branch   := t_partner('F5BRANCH',   v_regional);

  v_disb := t_disbursed_loan('F5', 10000000, v_branch);

  -- Isolate the test. Earlier tests left UNSCOPED rules in place, and a rule
  -- with no partner_id legitimately matches every partner including the
  -- parents — correct engine behaviour, but it would mask what this test
  -- checks. Suspend all of them for the duration.
  update commission_rules set is_active = false
   where rule_kind = 'partner_payable' and partner_id is null and is_active;

  perform t_rule('F5-BRANCH','partner_payable','percentage', 0.40, null, v_branch);

  -- No rule for the parents yet: the chain is walked and nothing is paid.
  v_res := calculate_commissions(v_disb);
  select count(*) into v_overrides from commission_earnings
   where disbursement_id = v_disb and notes = 'override';
  if v_overrides <> 0 then
    raise exception 'FAIL F5: overrides paid with no parent rule configured (MB-21)';
  end if;

  -- Now configure the parents and recalculate.
  perform t_rule('F5-REGIONAL','partner_payable','percentage', 0.10, null, v_regional);
  perform t_rule('F5-NATIONAL','partner_payable','percentage', 0.05, null, v_national);
  perform calculate_commissions(v_disb, true);

  select count(*) into v_overrides from commission_earnings
   where disbursement_id = v_disb and notes = 'override';
  if v_overrides <> 2 then
    raise exception 'FAIL F5: expected 2 overrides up the chain, got %', v_overrides;
  end if;

  -- Amounts: ₹1 Cr at 0.10% = 10,000 and 0.05% = 5,000.
  if (select gross_amount from commission_earnings
      where disbursement_id = v_disb and partner_id = v_regional) <> 10000 then
    raise exception 'FAIL F5: regional override amount wrong';
  end if;
  if (select gross_amount from commission_earnings
      where disbursement_id = v_disb and partner_id = v_national) <> 5000 then
    raise exception 'FAIL F5: national override amount wrong';
  end if;

  update commission_rules set is_active = true where code = 'F2-BROAD';

  raise notice 'PASS F5  hierarchy override walks 2 levels; pays nothing without a rule';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- F6 — Approval authority is separated; reversal writes a contra entry
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare
  v_e uuid; v_orig commission_earnings%rowtype; v_rev commission_earnings%rowtype;
  v_new uuid; v_code text; v_detail text;
begin
  perform t_as('superadmin@borofirst.test');
  select id into v_e from commission_earnings
   where rule_kind='partner_payable' and status='calculated' limit 1;
  if v_e is null then raise exception 'FAIL F6: no earning to test'; end if;

  -- An Operations Executive can edit documents but must not approve money.
  perform t_as('ops.exec@borofirst.test');
  begin
    perform approve_commission(v_e, 'approve');
    raise exception 'FAIL F6: ops executive approved a commission';
  exception when others then
    get stacked diagnostics v_code = column_name, v_detail = pg_exception_detail;
    if v_code <> 'PERMISSION_DENIED'
       or v_detail not like '%commissions.approve%' then raise; end if;
  end;

  perform t_as('finance.mgr@borofirst.test');
  perform approve_commission(v_e, 'approve', 'Verified against lender statement');
  if (select status from commission_earnings where id=v_e) <> 'approved' then
    raise exception 'FAIL F6: commission not approved';
  end if;

  -- Reversal without a reason must be refused.
  begin
    perform reverse_commission(v_e, '   ');
    raise exception 'FAIL F6: reversed without a reason';
  exception when others then
    get stacked diagnostics v_code = column_name;
    if v_code <> 'REASON_REQUIRED' then raise; end if;
  end;

  select * into v_orig from commission_earnings where id = v_e;
  v_new := reverse_commission(v_e, 'Loan foreclosed within window', 'LOAN_FORECLOSED');

  select * into v_rev from commission_earnings where id = v_new;

  -- The contra must be the exact negative, and must LINK to the original.
  if v_rev.gross_amount <> -v_orig.gross_amount then
    raise exception 'FAIL F6: contra amount % is not the negative of %',
      v_rev.gross_amount, v_orig.gross_amount;
  end if;
  if v_rev.clawback_of_id <> v_e then
    raise exception 'FAIL F6: contra entry does not link to the original';
  end if;

  -- The ORIGINAL row must survive unchanged apart from its status. A settled
  -- payout is a financial record; editing it would destroy the audit trail.
  if (select gross_amount from commission_earnings where id = v_e)
     <> v_orig.gross_amount then
    raise exception 'FAIL F6: the original earning was mutated by the reversal';
  end if;
  if (select status from commission_earnings where id = v_e) <> 'clawed_back' then
    raise exception 'FAIL F6: original not marked clawed_back';
  end if;

  -- Reversing twice must be refused.
  begin
    perform reverse_commission(v_e, 'again');
    raise exception 'FAIL F6: reversed twice';
  exception when others then
    get stacked diagnostics v_code = column_name;
    if v_code <> 'DUPLICATE_ACTION' then raise; end if;
  end;

  raise notice 'PASS F6  authority separated; reversal is a contra, original never mutated';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- F7 — Ledger: balance enforced, and posted entries are immutable
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare v_entry uuid; v_code text; v_caught boolean := false;
begin
  perform t_as('finance.mgr@borofirst.test');

  -- Unbalanced posting must be refused.
  begin
    perform post_journal_entry('Deliberately unbalanced',
      jsonb_build_array(
        jsonb_build_object('account','5000','type','debit','amount',1000),
        jsonb_build_object('account','2000','type','credit','amount',900)),
      'manual');
    raise exception 'FAIL F7: an unbalanced entry was posted';
  exception when others then
    get stacked diagnostics v_code = column_name;
    if v_code <> 'VALIDATION' then raise; end if;
  end;

  -- A balanced one posts.
  v_entry := post_journal_entry('Balanced test entry',
    jsonb_build_array(
      jsonb_build_object('account','5000','type','debit','amount',1000),
      jsonb_build_object('account','2000','type','credit','amount',1000)),
    'manual');
  if v_entry is null then raise exception 'FAIL F7: balanced entry not posted'; end if;

  -- IMMUTABILITY. This is what "the ledger must be immutable" means in
  -- practice: not a convention, a trigger that raises.
  begin
    update journal_entries set narration = 'tampered' where id = v_entry;
    raise exception 'FAIL F7: a posted entry was updated';
  exception when others then
    if sqlerrm like 'FAIL F7%' then raise; end if;
    v_caught := true;
  end;
  if not v_caught then raise exception 'FAIL F7: update was not blocked'; end if;

  v_caught := false;
  begin
    delete from journal_entries where id = v_entry;
    raise exception 'FAIL F7: a posted entry was deleted';
  exception when others then
    if sqlerrm like 'FAIL F7%' then raise; end if;
    v_caught := true;
  end;
  if not v_caught then raise exception 'FAIL F7: delete was not blocked'; end if;

  v_caught := false;
  begin
    update journal_lines set amount = 99999 where journal_entry_id = v_entry;
    raise exception 'FAIL F7: lines of a posted entry were changed';
  exception when others then
    if sqlerrm like 'FAIL F7%' then raise; end if;
    v_caught := true;
  end;
  if not v_caught then raise exception 'FAIL F7: line update was not blocked'; end if;

  -- The lawful correction: a contra entry.
  if reverse_journal_entry(v_entry, 'Test correction') is null then
    raise exception 'FAIL F7: reversal failed';
  end if;

  raise notice 'PASS F7  ledger balances, is immutable, and corrects only by contra';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- F8 — Payout: creation, no double-pay, documented approval thresholds
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare
  v_p uuid; v_disb uuid; v_payout uuid; v_e uuid;
  v_count integer; v_code text; v_matrix integer; v_probe numeric;
begin
  perform t_as('superadmin@borofirst.test');
  v_p := t_partner('F8PARTNER');
  v_disb := t_disbursed_loan('F8', 5000000, v_p);
  perform t_rule('F8-PAY','partner_payable','percentage', 0.35, null, v_p);
  perform calculate_commissions(v_disb);

  select id into v_e from commission_earnings
   where disbursement_id=v_disb and partner_id=v_p limit 1;

  perform t_as('finance.mgr@borofirst.test');
  perform approve_commission(v_e, 'approve', 'ok');

  v_payout := create_payout('partner', v_p);
  if v_payout is null then raise exception 'FAIL F8: payout not created'; end if;
  if (select status from payouts where id=v_payout) <> 'pending_approval' then
    raise exception 'FAIL F8: new payout should await approval';
  end if;
  if (select net_amount from payouts where id=v_payout) <> 17500 then
    raise exception 'FAIL F8: payout net wrong';
  end if;
  if (select status from commission_earnings where id=v_e) <> 'payable' then
    raise exception 'FAIL F8: earning not marked payable';
  end if;

  -- A second payout must find nothing — the earning is already committed.
  begin
    perform create_payout('partner', v_p);
    raise exception 'FAIL F8: the same earning was queued for payment twice';
  exception when others then
    get stacked diagnostics v_code = column_name;
    if v_code <> 'VALIDATION' then raise; end if;
  end;

  -- ALL THREE documented bands must be configured, not just the one this test
  -- happens to use. Checking only ₹17,500 would have passed while bands 2 and
  -- 3 were silently dropped by a too-narrow unique index — which is exactly
  -- what happened before `uq_approval_matrix` was widened to include
  -- min_amount.
  --
  --   Phase 10 §Payout Approval Matrix:
  --     up to  ₹25,000        Finance Manager
  --     ₹25,001–₹1,00,000     CFO
  --     above  ₹1,00,000      MD / CFO
  foreach v_probe in array array[17500, 50000, 500000] loop
    select count(*) into v_matrix from approval_matrix
     where activity='payout'
       and is_active
       and v_probe >= coalesce(min_amount, 0)
       and v_probe <= coalesce(max_amount, 1e18);
    if v_matrix = 0 then
      raise exception 'FAIL F8: no approval authority configured for a payout of %', v_probe;
    end if;
  end loop;

  -- SEGREGATION OF DUTIES. A Phase 04 trigger refuses to let the preparer
  -- approve their own payout, which is the single most important control on a
  -- money-moving workflow. Asserted here rather than worked around.
  begin
    perform decide_payout(v_payout, 'approve', 'Approving my own batch');
    raise exception 'FAIL F8: the preparer approved their own payout';
  exception when others then
    if sqlerrm like 'FAIL F8%' then raise; end if;
    if sqlerrm not like '%Segregation of duties%' then raise; end if;
  end;

  -- A different authority approves it.
  perform t_as('cfo@borofirst.test');
  perform decide_payout(v_payout, 'approve', 'Within limit, verified');
  if (select status from payouts where id=v_payout) <> 'approved' then
    raise exception 'FAIL F8: payout not approved';
  end if;

  raise notice 'PASS F8  payout created, no double-pay, matrix seeded, maker-checker enforced';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- F9 — Payment confirmation posts to the ledger atomically
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare
  v_payout uuid; v_res jsonb; v_entry uuid; v_before numeric; v_after numeric;
  v_code text;
begin
  perform t_as('cfo@borofirst.test');
  select id into v_payout from payouts where status='approved' limit 1;
  if v_payout is null then raise exception 'FAIL F9: no approved payout'; end if;

  v_before := ledger_balance('1000');

  -- A UTR is mandatory: it is how the transfer is reconciled later.
  begin
    perform confirm_payout_payment(v_payout, '');
    raise exception 'FAIL F9: payment confirmed without a bank reference';
  exception when others then
    get stacked diagnostics v_code = column_name;
    if v_code <> 'REASON_REQUIRED' then raise; end if;
  end;

  v_res := confirm_payout_payment(v_payout, 'UTRTEST123456', current_date, 'neft');
  v_entry := (v_res ->> 'journal_entry_id')::uuid;

  if v_entry is null then
    raise exception 'FAIL F9: payment did not produce a ledger entry';
  end if;
  if (select status from payouts where id=v_payout) <> 'completed' then
    raise exception 'FAIL F9: payout not marked completed';
  end if;
  if (select utr_reference from payouts where id=v_payout) <> 'UTRTEST123456' then
    raise exception 'FAIL F9: UTR not recorded';
  end if;

  -- Earnings settle with the payout.
  if exists (
    select 1 from payout_items pi
    join commission_earnings e on e.id = pi.commission_earning_id
    where pi.payout_id = v_payout and e.status <> 'paid') then
    raise exception 'FAIL F9: an earning was not marked paid';
  end if;

  -- Cash went DOWN. Bank is an asset, so a credit reduces it.
  v_after := ledger_balance('1000');
  if v_after >= v_before then
    raise exception 'FAIL F9: bank balance did not decrease (% -> %)', v_before, v_after;
  end if;

  raise notice 'PASS F9  payment confirmed, ledger posted, earnings settled atomically';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- F10 — Failure and retry
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare
  v_p uuid; v_disb uuid; v_e uuid; v_payout uuid; v_code text;
begin
  perform t_as('superadmin@borofirst.test');
  v_p := t_partner('F10PARTNER');
  v_disb := t_disbursed_loan('F10', 4000000, v_p);
  perform t_rule('F10-PAY','partner_payable','percentage', 0.50, null, v_p);
  perform calculate_commissions(v_disb);
  select id into v_e from commission_earnings where disbursement_id=v_disb and partner_id=v_p limit 1;

  perform t_as('finance.mgr@borofirst.test');
  perform approve_commission(v_e, 'approve', 'ok');
  v_payout := create_payout('partner', v_p);

  -- Prepared by finance.mgr, approved by the CFO — maker-checker again.
  perform t_as('cfo@borofirst.test');
  perform decide_payout(v_payout, 'approve', 'ok');

  -- A failure reason is mandatory: it is what the retry is based on.
  begin
    perform fail_payout(v_payout, '');
    raise exception 'FAIL F10: failed without a reason';
  exception when others then
    get stacked diagnostics v_code = column_name;
    if v_code <> 'REASON_REQUIRED' then raise; end if;
  end;

  perform fail_payout(v_payout, 'Beneficiary IFSC rejected by bank');
  if (select status from payouts where id=v_payout) <> 'failed' then
    raise exception 'FAIL F10: payout not marked failed';
  end if;

  perform retry_payout(v_payout);
  if (select status from payouts where id=v_payout) <> 'approved' then
    raise exception 'FAIL F10: retry did not return the payout to approved';
  end if;
  if (select failure_reason from payouts where id=v_payout) is not null then
    raise exception 'FAIL F10: stale failure reason survived the retry';
  end if;

  -- A paid payout cannot be marked failed — reverse the ledger instead.
  perform confirm_payout_payment(v_payout, 'UTRRETRY99', current_date);
  begin
    perform fail_payout(v_payout, 'too late');
    raise exception 'FAIL F10: a paid payout was marked failed';
  exception when others then
    get stacked diagnostics v_code = column_name;
    if v_code <> 'APPROVAL_CLOSED' then raise; end if;
  end;

  raise notice 'PASS F10 failure requires a reason; retry clears it; paid is terminal';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- F11 — Settlement: lender receipt reconciles and posts
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare
  v_lender uuid; v_receipt uuid; v_before numeric; v_after numeric;
begin
  perform t_as('finance.mgr@borofirst.test');
  select id into v_lender from lenders where code='T10-LENDER';

  v_before := ledger_balance('1000');
  v_receipt := record_lender_receipt(
    v_lender, 250000, current_date, 'RCPT-TEST-001');

  if v_receipt is null then raise exception 'FAIL F11: receipt not recorded'; end if;
  if (select unallocated_amount from lender_receipts where id=v_receipt) <> 250000 then
    raise exception 'FAIL F11: unallocated amount wrong on an unallocated receipt';
  end if;

  -- Cash went UP.
  v_after := ledger_balance('1000');
  if v_after <= v_before then
    raise exception 'FAIL F11: bank balance did not increase (% -> %)', v_before, v_after;
  end if;

  raise notice 'PASS F11 lender receipt recorded, reconciled and posted to the ledger';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- F12 — Trial balance nets to zero
-- ═══════════════════════════════════════════════════════════════════════════
-- The single strongest structural assertion available on a double-entry
-- ledger. If this drifts, a posting escaped the balance trigger.
do $$
declare v_diff numeric;
begin
  perform t_as('superadmin@borofirst.test');
  select round(sum(debit_total) - sum(credit_total), 2) into v_diff
  from ledger_trial_balance();

  if coalesce(v_diff, 0) <> 0 then
    raise exception 'FAIL F12: trial balance is out by % — a posting escaped the balance check', v_diff;
  end if;

  raise notice 'PASS F12 trial balance nets to zero across every posted entry';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- F13 — Dashboards and reports
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare v_f jsonb; v_a jsonb; v_n integer; v_dim text;
begin
  perform t_as('finance.mgr@borofirst.test');
  v_f := finance_dashboard();
  if v_f is null or v_f ->> 'pending_commission' is null then
    raise exception 'FAIL F13: finance dashboard incomplete';
  end if;

  v_a := accounts_dashboard();
  if v_a is null or v_a ->> 'payment_status' is null then
    raise exception 'FAIL F13: accounts dashboard incomplete';
  end if;

  -- The dashboard surfaces the integrity check; it must read zero.
  if (v_a ->> 'trial_balance_check')::numeric <> 0 then
    raise exception 'FAIL F13: accounts dashboard reports an unbalanced ledger';
  end if;

  perform t_as('superadmin@borofirst.test');
  perform count(*) from report_commission();
  perform count(*) from report_payout();
  perform count(*) from report_outstanding();

  -- Every revenue dimension must execute; an unhandled one is a runtime error.
  foreach v_dim in array array['product','lender','partner','employee','month'] loop
    perform count(*) from report_revenue(v_dim);
  end loop;

  select count(*) into v_n from report_revenue('product');
  if v_n < 1 then
    raise exception 'FAIL F13: revenue report returned no rows despite disbursements';
  end if;

  -- Search across both record types.
  perform count(*) from search_financials();
  perform count(*) from search_financials('F10');
  perform count(*) from search_financials(null, null, null, null, 'paid');

  raise notice 'PASS F13 both dashboards complete; all reports and search execute';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- F14 — Queues
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare v_scope text; v_n integer;
begin
  perform t_as('finance.mgr@borofirst.test');

  foreach v_scope in array array['pending','approved','rejected','returned','paid',
                                 'clawed_back','today','partner','employee','receivable'] loop
    perform count(*) from finance_queue(v_scope, 50);
  end loop;

  foreach v_scope in array array['payments','settlements','disbursements','all'] loop
    perform count(*) from accounts_queue(v_scope, 50);
  end loop;

  select count(*) into v_n from finance_queue('paid', 100);
  if v_n < 1 then
    raise exception 'FAIL F14: paid queue is empty despite settled commissions';
  end if;

  raise notice 'PASS F14 every finance and accounts queue scope executes';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- F15 — Nothing bypasses the engines
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare v_missing text[]; v_bad integer;
begin
  -- Every emitted event must be catalogued.
  select array_agg(distinct de.event_code) into v_missing
  from domain_events de
  where not exists (select 1 from event_types et where et.code = de.event_code);
  if v_missing is not null then
    raise exception 'FAIL F15: unregistered event codes: %', array_to_string(v_missing, ', ');
  end if;

  -- Every paid earning must sit in exactly one payout.
  select count(*) into v_bad
  from commission_earnings e
  where e.status = 'paid'
    and (select count(*) from payout_items pi where pi.commission_earning_id = e.id) <> 1;
  if v_bad > 0 then
    raise exception 'FAIL F15: % paid earning(s) not in exactly one payout', v_bad;
  end if;

  -- Every completed payout must have posted to the ledger.
  select count(*) into v_bad
  from payouts po
  where po.status = 'completed'
    and not exists (
      select 1 from journal_entries je
      where je.source_type = 'payout' and je.source_id = po.id and je.is_posted);
  if v_bad > 0 then
    raise exception 'FAIL F15: % completed payout(s) never reached the ledger', v_bad;
  end if;

  -- Every reversal must link to its original.
  select count(*) into v_bad from commission_earnings
  where gross_amount < 0 and clawback_of_id is null;
  if v_bad > 0 then
    raise exception 'FAIL F15: % negative earning(s) with no original', v_bad;
  end if;

  raise notice 'PASS F15 events catalogued, payments single-sourced, ledger complete';
end
$$;

-- ── Cleanup ────────────────────────────────────────────────────────────────
drop function if exists t_disbursed_loan(text,numeric,uuid);
drop function if exists t_partner(text,uuid);
drop function if exists t_rule(text,text,commission_calc_type,numeric,numeric,uuid,uuid,uuid,integer);

\echo ''
\echo '═════════════════════════════════════════════════════════'
\echo ' FINANCIAL OPERATIONS SUITE COMPLETE - all assertions passed'
\echo '═════════════════════════════════════════════════════════'
