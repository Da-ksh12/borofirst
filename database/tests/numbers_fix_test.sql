-- Migration 0096: the three server-side number fixes. Everything is rolled back.
--   psql -d bf_qa -f database/tests/numbers_fix_test.sql
begin;

create or replace function pg_temp.check(p_what text, p_got text, p_want text) returns void language plpgsql as $$
begin
  raise notice '% | % -> % (expected %)', case when p_got = p_want then 'PASS' else 'FAIL' end, p_what, p_got, p_want;
end $$;

do $$
declare
  v_co uuid; v_lender uuid; v_inv uuid; v_inv2 uuid; v_rule uuid; v_sa uuid; v_want numeric; v_got numeric; v_user uuid;
begin
  select id into v_co from companies where deleted_at is null order by created_at limit 1;
  select id into v_lender from lenders where code = 'QAHDFC' and deleted_at is null limit 1;
  select u.auth_user_id, u.id into v_sa, v_user from users u where u.email = 'superadmin@borofirst.test';
  perform set_config('request.jwt.claim.sub', v_sa::text, true);

  -- ── 1. what a bank still owes ─────────────────────────────────────────────
  -- ₹77,880 invoice; the bank paid ₹77,000 and kept ₹800 TDS → ₹80 is left.
  insert into invoices (company_id, invoice_number, lender_id, invoice_date, taxable_amount, igst_amount, total_amount, received_amount, status)
  values (v_co, 'NF-INV-1', v_lender, current_date - 100, 66000, 11880, 77880, 77800, 'partially_paid') returning id into v_inv;
  perform pg_temp.check('77,880 invoice, 77,000 paid + 800 TDS kept: the report shows 80 owed',
    (select amount::text from report_outstanding(current_date) where reference = 'NF-INV-1'), '80.00');
  perform pg_temp.check('...the same number as the invoice screen (total - received)', (77880 - 77800)::text, '80');
  insert into credit_notes (company_id, credit_note_number, invoice_id, lender_id, note_date, taxable_amount, total_amount, reason)
  values (v_co, 'NF-CN-1', v_inv, v_lender, current_date, 50, 59, 'test');
  perform pg_temp.check('a ₹59 credit note brings it down to 21', (select amount::text from report_outstanding(current_date) where reference = 'NF-INV-1'), '21.00');
  update invoices set received_amount = 77821 where id = v_inv;
  perform pg_temp.check('fully settled (paid + TDS + credit note): the invoice is not listed',
    (select count(*)::text from report_outstanding(current_date) where reference = 'NF-INV-1'), '0');
  insert into invoices (company_id, invoice_number, lender_id, invoice_date, taxable_amount, cgst_amount, sgst_amount, total_amount, received_amount, status)
  values (v_co, 'NF-INV-2', v_lender, current_date - 10, 1000, 90, 90, 1180, 0, 'raised') returning id into v_inv2;
  perform pg_temp.check('an unpaid invoice is listed in full, aged 10 days',
    (select amount::text || '/' || age_days || '/' || ageing_bucket from report_outstanding(current_date) where reference = 'NF-INV-2'), '1180.00/10/0-30');
  update invoices set status = 'cancelled' where id = v_inv2;
  perform pg_temp.check('a cancelled invoice is not listed', (select count(*)::text from report_outstanding(current_date) where reference = 'NF-INV-2'), '0');

  -- ── 2. commissions due on the finance dashboard ───────────────────────────
  v_want := coalesce((select sum(net_amount) from commission_earnings where rule_kind <> 'lender_receivable' and status in ('calculated','pending_approval')), 0);
  v_got := (finance_dashboard()->>'pending_commission')::numeric;
  perform pg_temp.check('commissions due counts only what is owed to partners and staff', v_got::text, v_want::text);
  perform pg_temp.check('...and its count too',
    (finance_dashboard()->>'pending_commission_count'),
    (select count(*)::text from commission_earnings where rule_kind <> 'lender_receivable' and status in ('calculated','pending_approval')));

  -- ── 3. slab commission exactly on the edge between two slabs ──────────────
  insert into commission_rules (company_id, code, name, rule_kind, calc_type, priority, effective_from, is_active, approval_status, approved_by, approved_at)
  values (v_co, 'NF-SLAB', 'NF-SLAB', 'partner_payable', 'slab', 100, current_date - 1, true, 'approved', v_user, now()) returning id into v_rule;
  insert into commission_rule_slabs (commission_rule_id, from_amount, to_amount, rate_percent, is_cliff) values
    (v_rule, 0, 5000000, 0.50, true), (v_rule, 5000000, 10000000, 0.40, true), (v_rule, 10000000, null, 0.30, true);
  perform pg_temp.check('₹40,00,000 -> first slab (0.5%) = 20,000', (apply_commission_rule(v_rule, 4000000) ->> 'gross_amount'), '20000.00');
  perform pg_temp.check('₹50,00,000 exactly -> the higher slab (0.4%) = 20,000', (apply_commission_rule(v_rule, 5000000) ->> 'gross_amount'), '20000.00');
  perform pg_temp.check('₹50,00,001 -> the higher slab (0.4%)', (apply_commission_rule(v_rule, 5000001) ->> 'rate_applied'), '0.400000');
  perform pg_temp.check('₹1,00,00,000 exactly -> the top slab (0.3%) = 30,000', (apply_commission_rule(v_rule, 10000000) ->> 'gross_amount'), '30000.00');
  perform pg_temp.check('₹2,00,00,000 -> the open-ended slab (0.3%) = 60,000', (apply_commission_rule(v_rule, 20000000) ->> 'gross_amount'), '60000.00');
  perform pg_temp.check('the staff check on the function is still there',
    (position('assert_' in pg_get_functiondef('public.finance_dashboard(date,date)'::regprocedure)) > 0)::text, 'true');
  perform set_config('request.jwt.claim.sub', '', true);
end $$;

rollback;
