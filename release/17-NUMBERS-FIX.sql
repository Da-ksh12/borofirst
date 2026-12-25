-- ═══════════════════════════════════════════════════════════════════════════
-- 17 — NUMBERS FIX   (run once in Supabase → SQL Editor. Safe to run twice.)
--
--   • Payment report: what a bank still owes now takes off the TDS it kept and credit notes
--   • Finance dashboard: 'Commissions due' counts only what is owed to partners and staff
--   • Slab commission on an amount exactly between two slabs takes the higher slab
-- Nothing is deleted. The website already works without this file.
-- ═══════════════════════════════════════════════════════════════════════════

-- 0096 — Wrong numbers found in an audit of every total on the screens.
--
--   1. Payment report ("Receivable from banks"): it ignored the TDS the bank keeps and any credit note, so an
--      invoice of ₹77,880 that had received ₹77,000 + ₹800 TDS showed ₹880 owed instead of ₹80.
--   2. Finance dashboard "Commissions due": it added what the banks owe Borofirst to what Borofirst owes partners
--      and staff. It now counts only the second (what has to be approved and paid out).
--   3. Slab commission on an amount that sits exactly on the edge between two slabs (for example ₹50,00,000 when
--      the slabs are 0–50 lakh and 50 lakh–1 crore) could pick either slab. It now takes the higher one, the same
--      rule the Bank Master slabs use.
--
-- Nothing is deleted. Safe to run more than once.

-- ── 1. What banks still owe ──────────────────────────────────────────────────
create or replace function public.report_outstanding(p_as_of date default current_date)
returns table (category text, counterparty text, reference text, amount numeric, age_days integer, ageing_bucket text)
language sql stable security definer set search_path = pg_catalog, public as $$
  select public.assert_can('reports', 'view');
  select public.assert_staff();
  -- Receivable from lenders: the invoice, less what the bank paid, less the TDS it kept, less credit notes.
  select
    'receivable'::text, l.name::text, i.invoice_number::text,
    (i.total_amount - i.received_amount - cn.credited)::numeric,
    (p_as_of - i.invoice_date)::integer,
    (case
      when (p_as_of - i.invoice_date) <= 30  then '0-30'
      when (p_as_of - i.invoice_date) <= 60  then '31-60'
      when (p_as_of - i.invoice_date) <= 90  then '61-90'
      else '90+'
    end)::text
  from invoices i
  join lenders l on l.id = i.lender_id
  cross join lateral (select coalesce(sum(c.total_amount), 0) as credited from credit_notes c where c.invoice_id = i.id) cn
  where i.status in ('raised','sent','partially_paid') and i.deleted_at is null
    and i.total_amount - i.received_amount - cn.credited > 0.004

  union all

  -- Payable to partners and staff.
  select
    'payable'::text,
    coalesce(p.business_name, p.full_name, u.full_name, po.beneficiary_type::text)::text,
    po.payout_number::text, po.net_amount::numeric,
    (p_as_of - po.created_at::date)::integer,
    (case
      when (p_as_of - po.created_at::date) <= 30 then '0-30'
      when (p_as_of - po.created_at::date) <= 60 then '31-60'
      when (p_as_of - po.created_at::date) <= 90 then '61-90'
      else '90+'
    end)::text
  from payouts po
  left join partners p on p.id = po.partner_id
  left join employees e on e.id = po.employee_id
  left join users u on u.id = e.user_id
  where po.status in ('pending_approval','approved','failed')

  order by 5 desc;
$$;

revoke execute on function public.report_outstanding(date) from public, anon;
grant execute on function public.report_outstanding(date) to authenticated, service_role;

-- ── 2 + 3. Patched in place, so every check added to these functions earlier stays ──
do $$
declare v_oid regprocedure; def text; patched text;
begin
  -- 2. "Commissions due" = what has to be approved and paid to partners and staff, not what banks will pay us.
  v_oid := to_regprocedure('public.finance_dashboard(date,date)');
  if v_oid is not null then
    def := pg_get_functiondef(v_oid);
    if position('rule_kind <> ''lender_receivable'' and status in (''calculated'',''pending_approval'')' in def) = 0 then
      patched := regexp_replace(def, 'where status in \(''calculated'',''pending_approval''\)',
        'where rule_kind <> ''lender_receivable'' and status in (''calculated'',''pending_approval'')', 'g');
      if patched is distinct from def then execute patched; end if;
    end if;
  end if;

  -- 3. A slab-based commission on an amount exactly on the edge between two slabs takes the higher slab.
  v_oid := to_regprocedure('public.apply_commission_rule(uuid,numeric)');
  if v_oid is not null then
    def := pg_get_functiondef(v_oid);
    if position('order by s.from_amount desc' in def) = 0 then
      patched := regexp_replace(def, '(p_base <= s\.to_amount\))(\s*)limit 1;', '\1\2order by s.from_amount desc limit 1;', 'g');
      if patched is distinct from def then execute patched; end if;
    end if;
  end if;
end $$;

notify pgrst, 'reload schema';
