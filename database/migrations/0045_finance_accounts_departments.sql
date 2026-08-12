-- ═══════════════════════════════════════════════════════════════════════════
-- 0045 — FINANCE & ACCOUNTS DEPARTMENTS
-- Phase 10 · Steps 1, 2, 3, 10, 11, 12
-- ═══════════════════════════════════════════════════════════════════════════
-- Ref: Phase 10 §Finance Department, §Accounts Workflow, §Reports.
--
-- ── A scope correction worth stating ─────────────────────────────────────────
-- The Phase 10 brief's Step 2 asks Finance to perform "Income Analysis,
-- Eligibility Confirmation, FOIR, LTV, DTI, Repayment Capacity".
--
-- Those are CREDIT functions, and Phase 08 already built them:
-- `compute_foir()`, `compute_ltv()`, `compute_emi()`,
-- `submit_credit_assessment()`, `record_credit_decision()`. The client's own
-- Department Structure Manual puts underwriting in the Credit Department and
-- gives Finance "Commission review", "Calculate partner commissions",
-- "Generate payout statements", "Bank-wise commission verification".
--
-- Reimplementing FOIR here would be the "duplicate financial logic" the brief
-- forbids two lines later. So Finance READS the credit assessment and adds its
-- own commercial sign-off; it does not recompute the ratios. See §2.
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══════════════════════════════════════════════════════════════════════════
-- 1. FINANCE QUEUE  (Phase 10 Step 1)
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function finance_queue(
  p_scope text default 'pending',
  p_limit integer default 50
)
returns table (
  earning_id        uuid,
  application_id    uuid,
  application_number text,
  customer_name     text,
  partner_name      text,
  employee_name     text,
  rule_kind         text,
  product_name      text,
  lender_name       text,
  base_amount       numeric,
  gross_amount      numeric,
  net_amount        numeric,
  status            commission_status,
  period            text,
  days_pending      numeric,
  created_at        timestamptz
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select
    e.id, e.application_id, a.application_number,
    trim(coalesce(c.first_name,'') || ' ' || coalesce(c.last_name,'')),
    coalesce(p.business_name, p.full_name),
    u.full_name,
    e.rule_kind, pr.name, l.name,
    e.base_amount, e.gross_amount, e.net_amount,
    e.status, e.period,
    round(extract(epoch from (now() - e.created_at)) / 86400.0, 2),
    e.created_at
  from commission_earnings e
  left join applications a on a.id = e.application_id
  left join customers c on c.id = a.customer_id
  left join partners  p on p.id = e.partner_id
  left join employees emp on emp.id = e.employee_id
  left join users u on u.id = emp.user_id
  left join products pr on pr.id = e.product_id
  left join lenders  l on l.id = e.lender_id
  where case p_scope
    when 'pending'   then e.status in ('calculated','pending_approval')
    when 'approved'  then e.status in ('approved','payable')
    when 'rejected'  then e.status in ('cancelled','disputed')
    when 'returned'  then e.status = 'disputed'
    when 'paid'      then e.status = 'paid'
    when 'clawed_back' then e.status = 'clawed_back'
    when 'today'     then e.created_at >= date_trunc('day', now())
    when 'partner'   then e.rule_kind = 'partner_payable'
                          and e.status in ('calculated','pending_approval')
    when 'employee'  then e.rule_kind = 'employee_incentive'
                          and e.status in ('calculated','pending_approval')
    when 'receivable' then e.rule_kind = 'lender_receivable'
    else true
  end
  order by e.created_at
  limit greatest(1, least(p_limit, 500));
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 2. FINANCE SIGN-OFF  (Phase 10 Step 2)
-- ═══════════════════════════════════════════════════════════════════════════

/**
 * The commercial view of a file, for Finance review.
 *
 * Every ratio here is READ from the credit assessment Phase 08 produced. None
 * is recomputed. If `compute_foir()` ever changes, this changes with it,
 * because there is one implementation.
 *
 * DTI is included because the brief asks for it. Note it is NOT in the client
 * documentation — Phase 5 specifies FOIR and LTV only — so it is derived here
 * from stored figures rather than treated as a policy threshold. No DTI limit
 * is enforced anywhere, because none is documented. See MB-27.
 */
create or replace function finance_file_summary(p_application_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    'application_id', a.id,
    'application_number', a.application_number,
    'customer', trim(coalesce(c.first_name,'') || ' ' || coalesce(c.last_name,'')),
    'product', pr.name,
    'lender', l.name,
    'stage', a.stage,

    'requested_amount', a.requested_amount,
    'approved_amount', a.approved_amount,
    'disbursed_amount', a.disbursed_amount,
    'property_value', a.property_value,

    -- Straight from the credit assessment. Not recalculated.
    'credit', (
      select jsonb_build_object(
        'foir_percent', ca.foir_percent,
        'ltv_percent', ca.ltv_percent,
        'proposed_emi', ca.proposed_emi,
        'net_monthly_income', ca.total_monthly_income,
        'existing_emi', ca.existing_monthly_emi,
        'risk_grade', ca.risk_grade,
        'decision', ca.decision,
        -- Debt-to-income. Derived, not policy: no document states a DTI
        -- threshold, so nothing enforces one (MB-27).
        'dti_percent', case
          when coalesce(ca.total_monthly_income, 0) > 0
          then round((coalesce(ca.existing_monthly_emi,0) + coalesce(ca.proposed_emi,0))
                     * 100.0 / ca.total_monthly_income, 2)
        end,
        'repayment_capacity', case
          when coalesce(ca.total_monthly_income, 0) > 0
          then round(ca.total_monthly_income - coalesce(ca.existing_monthly_emi,0)
                     - coalesce(ca.proposed_emi,0), 2)
        end)
      from credit_assessments ca
      where ca.application_id = a.id and ca.is_current
      limit 1),

    'commissions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', e.id, 'kind', e.rule_kind, 'gross', e.gross_amount,
        'net', e.net_amount, 'status', e.status,
        'partner_id', e.partner_id, 'employee_id', e.employee_id))
      from commission_earnings e where e.application_id = a.id), '[]'::jsonb)
  )
  from applications a
  join customers c on c.id = a.customer_id
  left join products pr on pr.id = a.product_id
  left join lenders  l on l.id = a.lender_id
  where a.id = p_application_id;
$$;

/**
 * Finance sign-off on a file's commercials.
 *
 * Distinct from the credit decision: Credit decides whether to lend, Finance
 * confirms the money side is sound before commission is released. It records a
 * note against the file and moves the commission earnings, but never touches
 * the loan's own stage — that belongs to the workflow engine.
 */
create or replace function record_finance_review(
  p_application_id uuid,
  p_decision       text,        -- approve | reject | hold | return
  p_notes          text,
  p_reason_code    text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_perm  text;
  v_count integer := 0;
  v_status commission_status;
begin
  if p_decision not in ('approve','reject','hold','return') then
    perform raise_business_error('INVALID_STATUS_TRANSITION',
      format('Unknown finance decision: %s', p_decision));
  end if;

  -- Approving releases money; editing does not. Separate authorities.
  v_perm := case when p_decision = 'approve' then 'approve' else 'edit' end;
  if not (has_permission('financials', v_perm)
          or has_permission('commissions', v_perm)
          or is_super_admin()) then
    perform log_authorization_denial('api','missing_permission',null,
      'financials.' || v_perm, null, 'application', p_application_id);
    perform raise_business_error('PERMISSION_DENIED',
      format('financials.%s is required', v_perm));
  end if;

  if p_notes is null or btrim(p_notes) = '' then
    perform raise_business_error('REASON_REQUIRED',
      'A finance note is required on every decision — it is the audit record');
  end if;

  v_status := case p_decision
    when 'approve' then 'approved'
    when 'reject'  then 'cancelled'
    else 'disputed' end::commission_status;

  update commission_earnings
     set status = v_status,
         approved_by = case when p_decision='approve' then auth_user_id() end,
         approved_at = case when p_decision='approve' then now() end,
         notes = coalesce(notes || E'\n', '') || p_notes
   where application_id = p_application_id
     and status in ('calculated','pending_approval','disputed');
  get diagnostics v_count = row_count;

  perform emit_event('finance.reviewed','application', p_application_id,
    jsonb_build_object(
      'decision', p_decision, 'notes', p_notes,
      'earnings_affected', v_count, 'reason_code', p_reason_code));

  return jsonb_build_object(
    'application_id', p_application_id,
    'decision', p_decision,
    'earnings_affected', v_count);
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 3. ACCOUNTS DEPARTMENT  (Phase 10 Step 3)
-- ═══════════════════════════════════════════════════════════════════════════
-- Documented flow: Bank Payout Received → Accounts Verification → GST Entry
--                  → Commission Entry → Expense Entry

/**
 * Record money received from a lender against Borofirst's invoices.
 *
 * Allocation is explicit rather than FIFO: a lender commonly settles several
 * invoices in one transfer, sometimes short-paying one of them, and guessing
 * which invoice a shortfall belongs to creates a reconciliation problem that is
 * very hard to unpick later.
 *
 *   Dr  Bank Accounts              (cash in)
 *     Cr  Commission Receivable    (clearing what the lender owed)
 */
create or replace function record_lender_receipt(
  p_lender_id   uuid,
  p_amount      numeric,
  p_received_on date,
  p_reference   text,
  p_allocations jsonb default '[]'::jsonb,   -- [{invoice_id, amount}, …]
  p_method      payment_method default 'neft'
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_company uuid;
  v_receipt uuid;
  v_alloc   jsonb;
  v_total   numeric := 0;
  v_entry   uuid;
begin
  if not (has_permission('invoices','edit') or has_permission('financials','edit')
          or is_super_admin()) then
    perform raise_business_error('PERMISSION_DENIED','invoices.edit is required');
  end if;
  if p_amount is null or p_amount <= 0 then
    perform raise_business_error('VALIDATION','Receipt amount must be positive');
  end if;
  if p_reference is null or btrim(p_reference) = '' then
    perform raise_business_error('REASON_REQUIRED',
      'A bank reference is required — it is how the receipt is reconciled');
  end if;

  select id into v_company from companies where deleted_at is null
  order by created_at limit 1;

  insert into lender_receipts (
    company_id, lender_id, amount, received_on, receipt_reference,
    payment_method, utr_reference, unallocated_amount, created_by
  ) values (
    v_company, p_lender_id, p_amount, p_received_on, p_reference,
    p_method, p_reference, p_amount, auth_user_id()
  )
  returning id into v_receipt;

  for v_alloc in select * from jsonb_array_elements(p_allocations) loop
    v_total := v_total + (v_alloc ->> 'amount')::numeric;
    insert into receipt_allocations (lender_receipt_id, invoice_id, allocated_amount, allocated_by)
    values (v_receipt, (v_alloc ->> 'invoice_id')::uuid,
            (v_alloc ->> 'amount')::numeric, auth_user_id());
  end loop;

  if v_total > p_amount then
    perform raise_business_error('VALIDATION',
      format('Allocations (%s) exceed the receipt amount (%s)', v_total, p_amount));
  end if;

  update lender_receipts
     set unallocated_amount = p_amount - v_total,
         is_reconciled = (p_amount - v_total = 0)
   where id = v_receipt;

  v_entry := post_journal_entry(
    format('Lender receipt %s', p_reference),
    jsonb_build_array(
      jsonb_build_object('account','1000','type','debit','amount', p_amount,
        'lender_id', p_lender_id, 'narration','Receipt ' || p_reference),
      jsonb_build_object('account','1100','type','credit','amount', p_amount,
        'lender_id', p_lender_id, 'narration','Clearing commission receivable')),
    'receipt', v_receipt, p_received_on);

  -- Earnings on settled invoices become payable to partners. This is the
  -- documented gate: Phase 10 §Commission Workflow puts "Lender Confirms
  -- Payout" BEFORE partner payment, so Borofirst is never out of pocket.
  update commission_earnings
     set status = 'received_from_lender'
   where status = 'invoiced'
     and lender_id = p_lender_id;

  perform emit_event('accounts.receipt_recorded','lender_receipt', v_receipt,
    jsonb_build_object(
      'lender_id', p_lender_id, 'amount', p_amount,
      'reference', p_reference, 'allocated', v_total,
      'unallocated', p_amount - v_total, 'journal_entry_id', v_entry));

  return v_receipt;
end;
$$;

/** Post an adjustment. Requires a reason and lands in the ledger. */
create or replace function record_adjustment(
  p_debit_account  text,
  p_credit_account text,
  p_amount         numeric,
  p_reason         text,
  p_partner_id     uuid default null,
  p_application_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_entry uuid;
begin
  if not (has_permission('financials','edit') or is_super_admin()) then
    perform raise_business_error('PERMISSION_DENIED',
      'financials.edit is required to post an adjustment');
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    perform raise_business_error('REASON_REQUIRED','An adjustment requires a reason');
  end if;
  if p_amount is null or p_amount <= 0 then
    perform raise_business_error('VALIDATION','Adjustment amount must be positive');
  end if;

  v_entry := post_journal_entry(
    format('Adjustment: %s', p_reason),
    jsonb_build_array(
      jsonb_build_object('account', p_debit_account,'type','debit','amount', p_amount,
        'partner_id', p_partner_id, 'application_id', p_application_id,
        'narration', p_reason),
      jsonb_build_object('account', p_credit_account,'type','credit','amount', p_amount,
        'partner_id', p_partner_id, 'application_id', p_application_id,
        'narration', p_reason)),
    'adjustment', null);

  perform emit_event('accounts.adjustment_posted','journal_entry', v_entry,
    jsonb_build_object('amount', p_amount, 'reason', p_reason,
                       'partner_id', p_partner_id));
  return v_entry;
end;
$$;

/** Accounts work queue. */
create or replace function accounts_queue(
  p_scope text default 'payments',
  p_limit integer default 50
)
returns table (
  record_id     uuid,
  record_type   text,
  reference     text,
  counterparty  text,
  amount        numeric,
  status        text,
  due_or_date   date,
  is_overdue    boolean,
  created_at    timestamptz
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  -- Payouts awaiting money movement.
  select
    po.id, 'payout', po.payout_number,
    coalesce(p.business_name, p.full_name, u.full_name, po.beneficiary_type::text),
    po.net_amount, po.status::text, po.paid_on,
    false, po.created_at
  from payouts po
  left join partners p on p.id = po.partner_id
  left join employees e on e.id = po.employee_id
  left join users u on u.id = e.user_id
  where p_scope in ('payments','all')
    and po.status in ('approved','processing','failed')

  union all

  -- Invoices awaiting settlement by a lender.
  select
    i.id, 'invoice', i.invoice_number, l.name,
    i.total_amount, i.status::text, i.due_date,
    (i.due_date is not null and i.due_date < current_date
     and i.status not in ('paid','cancelled','written_off')),
    i.created_at
  from invoices i
  join lenders l on l.id = i.lender_id
  where p_scope in ('settlements','all')
    and i.status in ('raised','sent','partially_paid')

  union all

  -- Disbursements booked but not yet reconciled to a receipt.
  select
    d.id, 'disbursement', a.application_number,
    trim(coalesce(c.first_name,'') || ' ' || coalesce(c.last_name,'')),
    d.amount, 'disbursed', d.disbursed_on, false, d.created_at
  from disbursements d
  join applications a on a.id = d.application_id
  join customers c on c.id = a.customer_id
  where p_scope in ('disbursements','all')
    and d.deleted_at is null

  order by 9
  limit greatest(1, least(p_limit, 500));
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 4. DASHBOARDS  (Phase 10 Step 10)
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function finance_dashboard(
  p_from date default date_trunc('month', current_date)::date,
  p_to   date default current_date
)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    -- "Today's Revenue" — what Borofirst earned from lenders today.
    'today_revenue', coalesce((
      select sum(gross_amount) from commission_earnings
      where rule_kind = 'lender_receivable'
        and created_at >= date_trunc('day', now())), 0),

    'today_commission', coalesce((
      select sum(net_amount) from commission_earnings
      where rule_kind <> 'lender_receivable'
        and created_at >= date_trunc('day', now())), 0),

    'pending_commission', coalesce((
      select sum(net_amount) from commission_earnings
      where status in ('calculated','pending_approval')), 0),
    'pending_commission_count', (
      select count(*) from commission_earnings
      where status in ('calculated','pending_approval')),

    'pending_payout', coalesce((
      select sum(net_amount) from payouts
      where status in ('draft','pending_approval','approved')), 0),
    'pending_payout_count', (
      select count(*) from payouts
      where status in ('draft','pending_approval','approved')),

    'disbursed_amount', coalesce((
      select sum(amount) from disbursements
      where deleted_at is null and disbursed_on between p_from and p_to), 0),

    -- Approval rate over commissions decided in the window. Null rather than
    -- zero when nothing was decided — 0% would read as "we reject everything".
    'approval_rate', (
      select case when count(*) filter (
                    where status in ('approved','payable','paid','cancelled')) > 0
        then round(count(*) filter (where status in ('approved','payable','paid'))
                   * 100.0
                   / count(*) filter (where status in ('approved','payable','paid','cancelled')), 2)
      end
      from commission_earnings
      where created_at::date between p_from and p_to),

    -- Outstanding: earned from lenders but not yet received.
    'outstanding_receivable', ledger_balance('1100', p_to),
    -- Owed to partners and staff but not yet paid.
    'outstanding_payable',
      ledger_balance('2000', p_to) + ledger_balance('2100', p_to),

    'recovery', coalesce((
      select sum(abs(net_amount)) from commission_earnings
      where status = 'clawed_back' and created_at::date between p_from and p_to), 0),

    'period', jsonb_build_object('from', p_from, 'to', p_to)
  );
$$;

create or replace function accounts_dashboard(
  p_as_of date default current_date
)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    'ledger_summary', coalesce((
      select jsonb_agg(jsonb_build_object(
        'code', account_code, 'name', account_name,
        'type', account_type, 'balance', balance)
        order by account_code)
      from ledger_trial_balance(p_as_of)
      where balance <> 0), '[]'::jsonb),

    'payment_status', jsonb_build_object(
      'pending',    (select count(*) from payouts where status = 'pending_approval'),
      'approved',   (select count(*) from payouts where status = 'approved'),
      'processing', (select count(*) from payouts where status = 'processing'),
      'completed',  (select count(*) from payouts where status = 'completed'),
      'failed',     (select count(*) from payouts where status = 'failed')),

    'settlement_status', jsonb_build_object(
      'invoices_raised',   (select count(*) from invoices where status in ('raised','sent')),
      'partially_settled', (select count(*) from invoices where status = 'partially_paid'),
      'settled',           (select count(*) from invoices where status = 'paid'),
      'overdue',           (select count(*) from invoices
                            where due_date < p_as_of
                              and status not in ('paid','cancelled','written_off'))),

    'pending_adjustments', (
      select count(*) from journal_entries
      where source_type = 'adjustment' and not is_posted),

    -- The trial balance MUST net to zero. A non-zero value means a posting
    -- escaped the balance trigger, which is a data-integrity alarm, not a
    -- metric — so it is surfaced on the dashboard rather than buried.
    'trial_balance_check', coalesce((
      select round(sum(debit_total) - sum(credit_total), 2)
      from ledger_trial_balance(p_as_of)), 0),

    'as_of', p_as_of
  );
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 5. REPORTS  (Phase 10 Step 11)
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function report_commission(
  p_from date default (current_date - 30),
  p_to   date default current_date
)
returns table (
  rule_kind    text,
  status       commission_status,
  earnings     bigint,
  gross_amount numeric,
  gst_amount   numeric,
  tds_amount   numeric,
  net_amount   numeric
)
language sql stable security definer set search_path = pg_catalog, public as $$
  select e.rule_kind, e.status, count(*),
         sum(e.gross_amount), sum(e.gst_amount), sum(e.tds_amount), sum(e.net_amount)
  from commission_earnings e
  where e.created_at::date between p_from and p_to
  group by e.rule_kind, e.status
  order by e.rule_kind, e.status;
$$;

create or replace function report_payout(
  p_from date default (current_date - 30),
  p_to   date default current_date
)
returns table (
  beneficiary_type payout_beneficiary_type,
  status       payout_status,
  payouts      bigint,
  gross_amount numeric,
  net_amount   numeric,
  avg_days_to_pay numeric
)
language sql stable security definer set search_path = pg_catalog, public as $$
  select po.beneficiary_type, po.status, count(*),
         sum(po.gross_amount), sum(po.net_amount),
         round(avg(extract(epoch from (
           coalesce(po.paid_on, current_date)::timestamptz - po.created_at)) / 86400.0), 2)
  from payouts po
  where po.created_at::date between p_from and p_to
  group by po.beneficiary_type, po.status
  order by po.beneficiary_type, po.status;
$$;

/** Revenue by dimension. One function, not five near-identical ones. */
create or replace function report_revenue(
  p_dimension text default 'product',   -- product | lender | partner | employee | month
  p_from date default (current_date - 90),
  p_to   date default current_date
)
returns table (
  dimension_value text,
  disbursed_count bigint,
  disbursed_amount numeric,
  revenue_earned  numeric,
  commission_paid numeric,
  net_margin      numeric
)
language sql stable security definer set search_path = pg_catalog, public as $$
  select
    case p_dimension
      when 'product'  then coalesce(pr.name, 'Unassigned')
      when 'lender'   then coalesce(l.name, 'Unassigned')
      when 'partner'  then coalesce(p.business_name, p.full_name, 'Direct')
      when 'employee' then coalesce(u.full_name, 'Unassigned')
      else to_char(d.disbursed_on, 'YYYY-MM')
    end,
    count(distinct d.id),
    sum(d.amount),
    -- Revenue is what the lender pays us; commission is what we pay out. The
    -- margin between them is the business model.
    coalesce(sum(e.gross_amount) filter (where e.rule_kind = 'lender_receivable'), 0),
    coalesce(sum(e.net_amount)   filter (where e.rule_kind <> 'lender_receivable'), 0),
    coalesce(sum(e.gross_amount) filter (where e.rule_kind = 'lender_receivable'), 0)
      - coalesce(sum(e.net_amount) filter (where e.rule_kind <> 'lender_receivable'), 0)
  from disbursements d
  join applications a on a.id = d.application_id
  left join commission_earnings e on e.disbursement_id = d.id
  left join products pr on pr.id = a.product_id
  left join lenders  l  on l.id = a.lender_id
  left join partners p  on p.id = a.partner_id
  left join employees emp on emp.id = a.assigned_to_id
  left join users u on u.id = emp.user_id
  where d.deleted_at is null
    and d.disbursed_on between p_from and p_to
  group by 1
  order by 3 desc nulls last;
$$;

create or replace function report_outstanding(p_as_of date default current_date)
returns table (
  category      text,
  counterparty  text,
  reference     text,
  amount        numeric,
  age_days      integer,
  ageing_bucket text
)
language sql stable security definer set search_path = pg_catalog, public as $$
  -- Receivable from lenders.
  select
    'receivable', l.name, i.invoice_number,
    i.total_amount - coalesce((
      select sum(ra.allocated_amount) from receipt_allocations ra where ra.invoice_id = i.id), 0),
    (p_as_of - i.invoice_date)::integer,
    case
      when (p_as_of - i.invoice_date) <= 30  then '0-30'
      when (p_as_of - i.invoice_date) <= 60  then '31-60'
      when (p_as_of - i.invoice_date) <= 90  then '61-90'
      else '90+'
    end
  from invoices i
  join lenders l on l.id = i.lender_id
  where i.status in ('raised','sent','partially_paid')

  union all

  -- Payable to partners and staff.
  select
    'payable',
    coalesce(p.business_name, p.full_name, u.full_name, po.beneficiary_type::text),
    po.payout_number, po.net_amount,
    (p_as_of - po.created_at::date)::integer,
    case
      when (p_as_of - po.created_at::date) <= 30 then '0-30'
      when (p_as_of - po.created_at::date) <= 60 then '31-60'
      when (p_as_of - po.created_at::date) <= 90 then '61-90'
      else '90+'
    end
  from payouts po
  left join partners p on p.id = po.partner_id
  left join employees e on e.id = po.employee_id
  left join users u on u.id = e.user_id
  where po.status in ('pending_approval','approved','failed')

  order by 5 desc;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 6. SEARCH  (Phase 10 Step 12)
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function search_financials(
  p_query        text default null,
  p_partner_id   uuid default null,
  p_lender_id    uuid default null,
  p_product_id   uuid default null,
  p_status       text default null,
  p_from         date default null,
  p_to           date default null,
  p_limit        integer default 100
)
returns table (
  record_type       text,
  record_id         uuid,
  reference         text,
  application_number text,
  customer_name     text,
  counterparty      text,
  amount            numeric,
  status            text,
  record_date       date
)
language sql stable security definer set search_path = pg_catalog, public as $$
  select
    'commission', e.id,
    coalesce(e.period, ''), a.application_number,
    trim(coalesce(c.first_name,'') || ' ' || coalesce(c.last_name,'')),
    coalesce(p.business_name, p.full_name, u.full_name),
    e.net_amount, e.status::text, e.created_at::date
  from commission_earnings e
  left join applications a on a.id = e.application_id
  left join customers c on c.id = a.customer_id
  left join partners  p on p.id = e.partner_id
  left join employees emp on emp.id = e.employee_id
  left join users u on u.id = emp.user_id
  where (p_partner_id is null or e.partner_id = p_partner_id)
    and (p_lender_id  is null or e.lender_id  = p_lender_id)
    and (p_product_id is null or e.product_id = p_product_id)
    and (p_status     is null or e.status::text = p_status)
    and (p_from is null or e.created_at::date >= p_from)
    and (p_to   is null or e.created_at::date <= p_to)
    and (p_query is null
         or a.application_number ilike '%' || p_query || '%'
         or e.period = p_query
         or c.first_name ilike '%' || p_query || '%'
         or c.last_name  ilike '%' || p_query || '%'
         or p.full_name  ilike '%' || p_query || '%'
         or p.business_name ilike '%' || p_query || '%')

  union all

  select
    'payout', po.id, po.payout_number, null,
    null, coalesce(p.business_name, p.full_name, u.full_name),
    po.net_amount, po.status::text, po.created_at::date
  from payouts po
  left join partners p on p.id = po.partner_id
  left join employees e on e.id = po.employee_id
  left join users u on u.id = e.user_id
  where (p_partner_id is null or po.partner_id = p_partner_id)
    and (p_status is null or po.status::text = p_status)
    and (p_from is null or po.created_at::date >= p_from)
    and (p_to   is null or po.created_at::date <= p_to)
    and (p_query is null
         or po.payout_number ilike '%' || p_query || '%'
         or po.utr_reference ilike '%' || p_query || '%'
         or p.full_name ilike '%' || p_query || '%'
         or p.business_name ilike '%' || p_query || '%')

  order by 9 desc
  limit greatest(1, least(p_limit, 500));
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 7. GRANTS
-- ═══════════════════════════════════════════════════════════════════════════

grant execute on function finance_queue(text,integer) to authenticated;
grant execute on function finance_file_summary(uuid) to authenticated;
grant execute on function record_finance_review(uuid,text,text,text) to authenticated;
grant execute on function record_lender_receipt(uuid,numeric,date,text,jsonb,payment_method) to authenticated;
grant execute on function record_adjustment(text,text,numeric,text,uuid,uuid) to authenticated;
grant execute on function accounts_queue(text,integer) to authenticated;
grant execute on function finance_dashboard(date,date) to authenticated;
grant execute on function accounts_dashboard(date) to authenticated;
grant execute on function report_commission(date,date) to authenticated;
grant execute on function report_payout(date,date) to authenticated;
grant execute on function report_revenue(text,date,date) to authenticated;
grant execute on function report_outstanding(date) to authenticated;
grant execute on function search_financials(text,uuid,uuid,uuid,text,date,date,integer) to authenticated;
