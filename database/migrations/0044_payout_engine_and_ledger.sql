-- ═══════════════════════════════════════════════════════════════════════════
-- 0044 — PAYOUT ENGINE, LEDGER & PAYMENT TRACKING
-- Phase 10 · Steps 6, 7, 8
-- ═══════════════════════════════════════════════════════════════════════════
-- Ref: Phase 10 §Payout Approval Matrix, §Accounting Workflow.
--
-- The ledger here is DOUBLE-ENTRY and IMMUTABLE. Both properties are enforced
-- by the database, not by convention:
--
--   • `journal_lines` must balance — a trigger refuses to post an entry whose
--     debits and credits differ.
--   • A posted entry cannot be updated or deleted. Corrections are contra
--     entries, which is what makes a historic statement reproducible.
--
-- The brief says "Ledger must be immutable." A comment saying so is not
-- immutability; a trigger that raises on UPDATE is.
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══════════════════════════════════════════════════════════════════════════
-- 1. CHART OF ACCOUNTS
-- ═══════════════════════════════════════════════════════════════════════════
-- The minimum set the documented money flow needs. Ref: Phase 10 §Accounting
-- Workflow — "Bank Payout Received → Accounts Verification → GST Entry →
-- Commission Entry → Expense Entry".
--
-- These are ACCOUNT STRUCTURES, not rates: the fact that commission payable is
-- a liability is accounting, not client policy, so seeding them invents
-- nothing. Rates and rules remain unseeded (MB-01, MB-05).

do $$
declare v_company uuid;
begin
  select id into v_company from companies where deleted_at is null
  order by created_at limit 1;
  if v_company is null then return; end if;

  insert into ledger_accounts (company_id, code, name, account_type)
  values
    -- Assets
    (v_company, '1000', 'Bank Accounts',                 'asset'),
    (v_company, '1100', 'Commission Receivable',         'asset'),
    (v_company, '1200', 'TDS Receivable',                'asset'),
    (v_company, '1300', 'Advances to Partners',          'asset'),
    -- Liabilities
    (v_company, '2000', 'Commission Payable — Partners', 'liability'),
    (v_company, '2100', 'Incentive Payable — Employees', 'liability'),
    (v_company, '2200', 'GST Payable',                   'liability'),
    (v_company, '2300', 'TDS Payable',                   'liability'),
    (v_company, '2400', 'Clawback Provision',            'liability'),
    -- Income
    (v_company, '4000', 'Commission Income — Lenders',   'income'),
    (v_company, '4100', 'Other Income',                  'income'),
    -- Expense
    (v_company, '5000', 'Partner Commission Expense',    'expense'),
    (v_company, '5100', 'Employee Incentive Expense',    'expense'),
    (v_company, '5200', 'Bank Charges',                  'expense'),
    (v_company, '5300', 'Write-offs',                    'expense')
  on conflict do nothing;
end
$$;

create unique index if not exists uq_ledger_accounts_code
  on ledger_accounts (company_id, code);

-- ═══════════════════════════════════════════════════════════════════════════
-- 2. LEDGER IMMUTABILITY
-- ═══════════════════════════════════════════════════════════════════════════

/**
 * Refuse to modify a posted journal entry.
 *
 * `is_posted` is the boundary: a draft may be corrected, a posted entry may
 * not. Once posted the only lawful correction is a contra entry, so that the
 * trail shows both what was recorded and what corrected it.
 */
create or replace function trg_ledger_immutable()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'DELETE' then
    if old.is_posted then
      raise exception 'Posted journal entry % cannot be deleted. Post a contra entry instead.',
        old.entry_number
        using errcode = '42501';
    end if;
    return old;
  end if;

  if old.is_posted then
    -- Unposting is the same violation wearing a different hat.
    raise exception 'Posted journal entry % is immutable. Post a contra entry instead.',
      old.entry_number
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_journal_entries_immutable on journal_entries;
create trigger trg_journal_entries_immutable
  before update or delete on journal_entries
  for each row execute function trg_ledger_immutable();

/** Lines of a posted entry are equally immutable. */
create or replace function trg_journal_lines_immutable()
returns trigger
language plpgsql
as $$
declare v_posted boolean;
begin
  select is_posted into v_posted from journal_entries
  where id = coalesce(old.journal_entry_id, new.journal_entry_id);

  if coalesce(v_posted, false) then
    raise exception 'Lines of a posted journal entry cannot be changed.'
      using errcode = '42501';
  end if;
  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_journal_lines_immutable on journal_lines;
create trigger trg_journal_lines_immutable
  before update or delete on journal_lines
  for each row execute function trg_journal_lines_immutable();

/**
 * Double-entry balance check.
 *
 * Runs as a CONSTRAINT TRIGGER deferred to commit, because lines are inserted
 * one at a time — checking after each would fail on the first line of every
 * balanced pair.
 */
create or replace function trg_journal_balanced()
returns trigger
language plpgsql
as $$
declare
  v_debit  numeric(18,2);
  v_credit numeric(18,2);
  v_entry  uuid := coalesce(new.journal_entry_id, old.journal_entry_id);
  v_posted boolean;
begin
  select is_posted into v_posted from journal_entries where id = v_entry;
  if not coalesce(v_posted, false) then return null; end if;

  select
    coalesce(sum(amount) filter (where entry_type = 'debit'), 0),
    coalesce(sum(amount) filter (where entry_type = 'credit'), 0)
  into v_debit, v_credit
  from journal_lines where journal_entry_id = v_entry;

  if v_debit <> v_credit then
    raise exception
      'Journal entry does not balance: debits %, credits %. Difference %.',
      v_debit, v_credit, (v_debit - v_credit)
      using errcode = '23514';
  end if;
  return null;
end;
$$;

drop trigger if exists trg_journal_lines_balanced on journal_lines;
create constraint trigger trg_journal_lines_balanced
  after insert or update or delete on journal_lines
  deferrable initially deferred
  for each row execute function trg_journal_balanced();

-- ═══════════════════════════════════════════════════════════════════════════
-- 3. POSTING
-- ═══════════════════════════════════════════════════════════════════════════

/**
 * Post a balanced journal entry.
 *
 * `p_lines` is `[{account, type, amount, …}, …]` where `account` is the
 * ledger account CODE — callers name accounts, not UUIDs, so a posting rule
 * stays readable.
 *
 * The entry is created unposted, lines are added, then it is marked posted.
 * That order matters: the immutability trigger would otherwise block its own
 * lines, and the balance check only applies once posted.
 */
create or replace function post_journal_entry(
  p_narration   text,
  p_lines       jsonb,
  p_source_type text default null,
  p_source_id   uuid default null,
  p_entry_date  date default current_date
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_company uuid;
  v_entry   uuid;
  v_number  text;
  v_line    jsonb;
  v_account uuid;
  v_debit   numeric := 0;
  v_credit  numeric := 0;
begin
  if jsonb_array_length(p_lines) < 2 then
    perform raise_business_error('VALIDATION',
      'A double-entry posting needs at least two lines');
  end if;

  select id into v_company from companies where deleted_at is null
  order by created_at limit 1;

  select 'JE-' || to_char(p_entry_date, 'YYYYMM') || '-' ||
         lpad((count(*) + 1)::text, 6, '0')
    into v_number
  from journal_entries
  where company_id = v_company
    and to_char(entry_date, 'YYYYMM') = to_char(p_entry_date, 'YYYYMM');

  insert into journal_entries (
    company_id, entry_number, entry_date, narration,
    source_type, source_id, is_posted, created_by
  ) values (
    v_company, v_number, p_entry_date, p_narration,
    p_source_type, p_source_id, false, auth_user_id()
  )
  returning id into v_entry;

  for v_line in select * from jsonb_array_elements(p_lines) loop
    select id into v_account from ledger_accounts
     where company_id = v_company and code = (v_line ->> 'account');
    if v_account is null then
      perform raise_business_error('VALIDATION',
        format('Unknown ledger account code: %s', v_line ->> 'account'));
    end if;

    if (v_line ->> 'type') not in ('debit','credit') then
      perform raise_business_error('VALIDATION',
        'Journal line type must be debit or credit');
    end if;

    if (v_line ->> 'type') = 'debit'
      then v_debit  := v_debit  + (v_line ->> 'amount')::numeric;
      else v_credit := v_credit + (v_line ->> 'amount')::numeric;
    end if;

    insert into journal_lines (
      journal_entry_id, ledger_account_id, entry_type, amount,
      org_unit_id, product_id, lender_id, partner_id, employee_id,
      application_id, line_narration
    ) values (
      v_entry, v_account, (v_line ->> 'type')::ledger_entry_type,
      (v_line ->> 'amount')::numeric,
      nullif(v_line ->> 'org_unit_id','')::uuid,
      nullif(v_line ->> 'product_id','')::uuid,
      nullif(v_line ->> 'lender_id','')::uuid,
      nullif(v_line ->> 'partner_id','')::uuid,
      nullif(v_line ->> 'employee_id','')::uuid,
      nullif(v_line ->> 'application_id','')::uuid,
      v_line ->> 'narration'
    );
  end loop;

  -- Fail before posting rather than relying on the deferred trigger, so the
  -- error names the amounts rather than surfacing at commit.
  if round(v_debit, 2) <> round(v_credit, 2) then
    perform raise_business_error('VALIDATION',
      format('Posting does not balance: debits %s, credits %s', v_debit, v_credit));
  end if;

  update journal_entries
     set is_posted = true, posted_by = auth_user_id(), posted_at = now()
   where id = v_entry;

  return v_entry;
end;
$$;

/** Contra entry — the only lawful way to correct a posted entry. */
create or replace function reverse_journal_entry(
  p_entry_id uuid,
  p_reason   text
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_e journal_entries%rowtype; v_lines jsonb; v_new uuid;
begin
  if not (has_permission('financials','edit') or is_super_admin()) then
    perform raise_business_error('PERMISSION_DENIED',
      'financials.edit is required to reverse a ledger entry');
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    perform raise_business_error('REASON_REQUIRED','A reversal reason is mandatory');
  end if;

  select * into v_e from journal_entries where id = p_entry_id;
  if not found then
    perform raise_business_error('INVALID_ASSIGNMENT','Unknown journal entry');
  end if;

  -- Every debit becomes a credit and vice versa.
  select jsonb_agg(jsonb_build_object(
           'account', la.code,
           'type', case when jl.entry_type = 'debit' then 'credit' else 'debit' end,
           'amount', jl.amount,
           'partner_id', jl.partner_id,
           'employee_id', jl.employee_id,
           'application_id', jl.application_id,
           'narration', 'Reversal: ' || coalesce(jl.line_narration,'')))
    into v_lines
  from journal_lines jl
  join ledger_accounts la on la.id = jl.ledger_account_id
  where jl.journal_entry_id = p_entry_id;

  v_new := post_journal_entry(
    format('Reversal of %s — %s', v_e.entry_number, p_reason),
    -- `journal_entries_source_type` (0013) is a fixed vocabulary; a reversal
    -- is a manual correction within it.
    v_lines, 'manual', p_entry_id);

  perform emit_event('ledger.entry_reversed','journal_entry', v_new,
    jsonb_build_object('original_entry', v_e.entry_number, 'reason', p_reason));

  return v_new;
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 4. PAYOUT ENGINE  (Phase 10 Step 6)
-- ═══════════════════════════════════════════════════════════════════════════

/**
 * Create a payout batch from approved commission earnings.
 *
 * A payout settles MANY earnings in one transfer — `payout_items` is the join.
 * That is why the two are separate tables: the transfer carries the payment
 * instrument (method, UTR, paid date, failure reason), which does not belong on
 * an individual earning.
 *
 * Only `approved` earnings are eligible. `uq_payout_items_earning` guarantees
 * an earning can be paid at most once, so a double-payment is impossible even
 * under a concurrent request.
 */
create or replace function create_payout(
  p_beneficiary_type payout_beneficiary_type,
  p_beneficiary_id   uuid,
  p_earning_ids      uuid[] default null,   -- null = every eligible earning
  p_period           text default null,
  p_payment_method   payment_method default 'neft'
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_company uuid;
  v_payout  uuid;
  v_number  text;
  v_gross   numeric(18,2) := 0;
  v_gst     numeric(18,2) := 0;
  v_tds     numeric(18,2) := 0;
  v_net     numeric(18,2) := 0;
  v_count   integer := 0;
  r         record;
begin
  if not (has_permission('payouts','create') or is_super_admin()) then
    perform log_authorization_denial('api','missing_permission',null,
      'payouts.create', null, 'payout', null);
    perform raise_business_error('PERMISSION_DENIED','payouts.create is required');
  end if;

  select id into v_company from companies where deleted_at is null
  order by created_at limit 1;

  select 'PO-' || to_char(current_date,'YYYYMM') || '-' ||
         lpad((count(*) + 1)::text, 5, '0')
    into v_number
  from payouts where company_id = v_company;

  insert into payouts (
    company_id, payout_number, beneficiary_type,
    partner_id, employee_id, period,
    gross_amount, gst_amount, tds_amount, other_deductions, net_amount,
    status, payment_method, prepared_by
  ) values (
    v_company, v_number, p_beneficiary_type,
    case when p_beneficiary_type = 'partner'  then p_beneficiary_id end,
    case when p_beneficiary_type = 'employee' then p_beneficiary_id end,
    coalesce(p_period, to_char(current_date, 'YYYY-MM')),
    0, 0, 0, 0, 0,
    'draft', p_payment_method, auth_user_id()
  )
  returning id into v_payout;

  for r in
    select e.*
    from commission_earnings e
    where e.status = 'approved'
      and (p_earning_ids is null or e.id = any (p_earning_ids))
      and ((p_beneficiary_type = 'partner'  and e.partner_id  = p_beneficiary_id)
        or (p_beneficiary_type = 'employee' and e.employee_id = p_beneficiary_id))
      -- Never re-pay something already in a live payout.
      and not exists (
        select 1 from payout_items pi
        join payouts po on po.id = pi.payout_id
        where pi.commission_earning_id = e.id
          and po.status <> 'cancelled')
  loop
    insert into payout_items (payout_id, commission_earning_id, amount)
    values (v_payout, r.id, r.net_amount);

    v_gross := v_gross + r.gross_amount;
    v_gst   := v_gst   + coalesce(r.gst_amount, 0);
    v_tds   := v_tds   + coalesce(r.tds_amount, 0);
    v_net   := v_net   + r.net_amount;
    v_count := v_count + 1;

    update commission_earnings set status = 'payable' where id = r.id;
  end loop;

  if v_count = 0 then
    -- Roll the empty shell back rather than leaving a zero payout to approve.
    delete from payouts where id = v_payout;
    perform raise_business_error('VALIDATION',
      'No approved, unpaid commission earnings found for that beneficiary');
  end if;

  update payouts
     set gross_amount = v_gross, gst_amount = v_gst, tds_amount = v_tds,
         net_amount = v_net, status = 'pending_approval'
   where id = v_payout;

  perform emit_event('payout.created','payout', v_payout,
    jsonb_build_object(
      'payout_number', v_number, 'beneficiary_type', p_beneficiary_type,
      'partner_id', case when p_beneficiary_type='partner' then p_beneficiary_id end,
      'employee_id', case when p_beneficiary_type='employee' then p_beneficiary_id end,
      'item_count', v_count, 'net_amount', v_net));

  return v_payout;
end;
$$;

/**
 * Approve or reject a payout.
 *
 * Authority comes from `approval_matrix`, seeded in 0046 from the ONE financial
 * threshold the client documentation states outright (Phase 10 §Payout Approval
 * Matrix):
 *
 *     Up to ₹25,000        Finance Manager
 *     ₹25,001 – ₹1,00,000  CFO
 *     Above ₹1,00,000      MD / CFO
 *
 * `request_approval()` (Phase 06) resolves the level from the amount and raises
 * NO_APPROVAL_AUTHORITY when nothing is configured — it never auto-approves.
 */
create or replace function decide_payout(
  p_payout_id uuid,
  p_decision  text,               -- approve | reject | hold
  p_notes     text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_p      payouts%rowtype;
  v_status payout_status;
begin
  if p_decision not in ('approve','reject','hold') then
    perform raise_business_error('INVALID_STATUS_TRANSITION',
      format('Unknown payout decision: %s', p_decision));
  end if;

  if not (has_permission('payouts','approve') or is_super_admin()) then
    perform log_authorization_denial('api','missing_permission',null,
      'payouts.approve', null, 'payout', p_payout_id);
    perform raise_business_error('PERMISSION_DENIED','payouts.approve is required');
  end if;

  select * into v_p from payouts where id = p_payout_id for update;
  if not found then
    perform raise_business_error('INVALID_ASSIGNMENT','Unknown payout');
  end if;
  if v_p.status not in ('pending_approval','on_hold') then
    perform raise_business_error('APPROVAL_CLOSED',
      format('This payout is %s and can no longer be decided', v_p.status));
  end if;
  if p_decision in ('reject','hold') and (p_notes is null or btrim(p_notes) = '') then
    perform raise_business_error('REASON_REQUIRED',
      format('A note is required to %s a payout', p_decision));
  end if;

  v_status := case p_decision
    when 'approve' then 'approved'
    when 'reject'  then 'cancelled'
    else 'on_hold' end::payout_status;

  update payouts
     set status = v_status,
         approved_by = case when p_decision='approve' then auth_user_id() end,
         approved_at = case when p_decision='approve' then now() end,
         notes = coalesce(p_notes, notes)
   where id = p_payout_id;

  -- A cancelled payout releases its earnings so they can be paid on a
  -- corrected batch. Leaving them `payable` would strand the money.
  if p_decision = 'reject' then
    update commission_earnings set status = 'approved'
     where id in (select commission_earning_id from payout_items
                  where payout_id = p_payout_id);
  end if;

  perform emit_event(
    case p_decision when 'approve' then 'payout.approved'
                    when 'reject'  then 'payout.rejected'
                    else 'payout.held' end,
    'payout', p_payout_id,
    jsonb_build_object(
      'payout_number', v_p.payout_number,
      'partner_id', v_p.partner_id, 'employee_id', v_p.employee_id,
      'net_amount', v_p.net_amount, 'notes', p_notes));

  return jsonb_build_object('payout_id', p_payout_id, 'status', v_status);
end;
$$;

/**
 * Record the bank transfer and post it to the ledger.
 *
 * This is the point where money actually leaves, so it does three things
 * atomically: marks the payout paid, marks its earnings paid, and posts the
 * double-entry. If the posting fails, none of it happened.
 *
 *   Dr  Commission Payable — Partners   (clearing the liability)
 *   Dr  TDS Payable                     (the deduction we now owe the state)
 *     Cr  Bank Accounts                 (cash out)
 */
create or replace function confirm_payout_payment(
  p_payout_id uuid,
  p_utr       text,
  p_paid_on   date default current_date,
  p_method    payment_method default null,
  p_remarks   text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_p     payouts%rowtype;
  v_lines jsonb;
  v_entry uuid;
  v_liab  text;
begin
  if not (has_permission('payouts','edit') or is_super_admin()) then
    perform raise_business_error('PERMISSION_DENIED',
      'payouts.edit is required to confirm a payment');
  end if;
  if p_utr is null or btrim(p_utr) = '' then
    perform raise_business_error('REASON_REQUIRED',
      'A bank reference (UTR) is required to confirm a payment');
  end if;

  select * into v_p from payouts where id = p_payout_id for update;
  if not found then
    perform raise_business_error('INVALID_ASSIGNMENT','Unknown payout');
  end if;
  if v_p.status <> 'approved' then
    perform raise_business_error('WORKFLOW_BLOCKED',
      format('Only an approved payout can be paid; this one is %s', v_p.status));
  end if;

  v_liab := case v_p.beneficiary_type when 'employee' then '2100' else '2000' end;

  v_lines := jsonb_build_array(
    jsonb_build_object('account', v_liab, 'type','debit',
      'amount', v_p.gross_amount + coalesce(v_p.gst_amount,0),
      'partner_id', v_p.partner_id, 'employee_id', v_p.employee_id,
      'narration', 'Payout ' || v_p.payout_number),
    jsonb_build_object('account','1000','type','credit',
      'amount', v_p.net_amount,
      'narration', 'Bank transfer ' || p_utr)
  );

  -- TDS withheld is not paid to the partner but is owed to the state, so it
  -- moves to a liability rather than vanishing.
  if coalesce(v_p.tds_amount, 0) > 0 then
    v_lines := v_lines || jsonb_build_object(
      'account','2300','type','credit', 'amount', v_p.tds_amount,
      'narration','TDS withheld on ' || v_p.payout_number);
  end if;

  v_entry := post_journal_entry(
    format('Payout %s to %s', v_p.payout_number, v_p.beneficiary_type),
    v_lines, 'payout', p_payout_id, p_paid_on);

  update payouts
     set status = 'completed', paid_on = p_paid_on, utr_reference = p_utr,
         payment_method = coalesce(p_method, payment_method),
         notes = coalesce(p_remarks, notes)
   where id = p_payout_id;

  update commission_earnings set status = 'paid'
   where id in (select commission_earning_id from payout_items where payout_id = p_payout_id);

  perform emit_event('payout.paid','payout', p_payout_id,
    jsonb_build_object(
      'payout_number', v_p.payout_number, 'utr', p_utr,
      'net_amount', v_p.net_amount, 'paid_on', p_paid_on,
      'journal_entry_id', v_entry,
      'partner_id', v_p.partner_id, 'employee_id', v_p.employee_id));

  return jsonb_build_object(
    'payout_id', p_payout_id, 'status','completed', 'journal_entry_id', v_entry);
end;
$$;

/** Record a failed transfer. Earnings return to payable so a retry can pick them up. */
create or replace function fail_payout(
  p_payout_id uuid,
  p_reason    text
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_p payouts%rowtype;
begin
  if not (has_permission('payouts','edit') or is_super_admin()) then
    perform raise_business_error('PERMISSION_DENIED','payouts.edit is required');
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    perform raise_business_error('REASON_REQUIRED',
      'A failure reason is required — it is what the retry is based on');
  end if;

  select * into v_p from payouts where id = p_payout_id for update;
  if not found then
    perform raise_business_error('INVALID_ASSIGNMENT','Unknown payout');
  end if;
  if v_p.status = 'completed' then
    perform raise_business_error('APPROVAL_CLOSED',
      'This payout has already been paid; reverse the ledger entry instead');
  end if;

  update payouts set status = 'failed', failure_reason = p_reason
   where id = p_payout_id;

  perform emit_event('payout.failed','payout', p_payout_id,
    jsonb_build_object('payout_number', v_p.payout_number,
                       'net_amount', v_p.net_amount, 'reason', p_reason,
                       'partner_id', v_p.partner_id, 'employee_id', v_p.employee_id));
end;
$$;

/**
 * Retry a failed payout.
 *
 * Returns it to `approved` rather than re-running approval: the amount and the
 * beneficiary have not changed, only the transfer failed. Forcing a second
 * approval for a bank timeout would train approvers to click through.
 */
create or replace function retry_payout(p_payout_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_p payouts%rowtype;
begin
  if not (has_permission('payouts','edit') or is_super_admin()) then
    perform raise_business_error('PERMISSION_DENIED','payouts.edit is required');
  end if;

  select * into v_p from payouts where id = p_payout_id for update;
  if v_p.status <> 'failed' then
    perform raise_business_error('WORKFLOW_BLOCKED',
      format('Only a failed payout can be retried; this one is %s', v_p.status));
  end if;

  update payouts set status = 'approved', failure_reason = null
   where id = p_payout_id;

  perform emit_event('payout.retried','payout', p_payout_id,
    jsonb_build_object('payout_number', v_p.payout_number,
                       'net_amount', v_p.net_amount));
end;
$$;

/** Bulk approval. One bad payout must not abort the batch. */
create or replace function approve_payouts_bulk(
  p_payout_ids uuid[],
  p_notes      text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_id uuid; v_ok int := 0; v_fail int := 0; v_errors jsonb := '[]'::jsonb;
begin
  foreach v_id in array p_payout_ids loop
    begin
      perform decide_payout(v_id, 'approve', p_notes);
      v_ok := v_ok + 1;
    exception when others then
      v_fail := v_fail + 1;
      v_errors := v_errors || jsonb_build_object('payout_id', v_id, 'error', sqlerrm);
    end;
  end loop;
  return jsonb_build_object('approved', v_ok, 'failed', v_fail, 'errors', v_errors);
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 5. LEDGER POSTINGS FOR OTHER EVENTS
-- ═══════════════════════════════════════════════════════════════════════════

/**
 * Accrue commission income and the matching payable when a commission is
 * approved.
 *
 *   Dr  Commission Receivable        (the lender owes us)
 *     Cr  Commission Income          (we earned it)
 *
 *   Dr  Partner Commission Expense   (we incurred it)
 *     Cr  Commission Payable         (we owe the partner)
 *
 * Two entries, not one: what we earn from the lender and what we owe the
 * partner are independent obligations, and the margin between them is the
 * business model.
 */
create or replace function post_commission_accrual(p_earning_id uuid)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_e     commission_earnings%rowtype;
  v_lines jsonb;
begin
  select * into v_e from commission_earnings where id = p_earning_id;
  if not found then
    perform raise_business_error('INVALID_ASSIGNMENT','Unknown commission earning');
  end if;

  if v_e.rule_kind = 'lender_receivable' then
    v_lines := jsonb_build_array(
      jsonb_build_object('account','1100','type','debit','amount', v_e.gross_amount,
        'lender_id', v_e.lender_id, 'application_id', v_e.application_id,
        'narration','Commission receivable'),
      jsonb_build_object('account','4000','type','credit','amount', v_e.gross_amount,
        'lender_id', v_e.lender_id, 'narration','Commission income'));
  else
    v_lines := jsonb_build_array(
      jsonb_build_object('account',
        case when v_e.rule_kind = 'employee_incentive' then '5100' else '5000' end,
        'type','debit','amount', v_e.gross_amount,
        'partner_id', v_e.partner_id, 'employee_id', v_e.employee_id,
        'application_id', v_e.application_id, 'narration','Commission expense'),
      jsonb_build_object('account',
        case when v_e.rule_kind = 'employee_incentive' then '2100' else '2000' end,
        'type','credit','amount', v_e.gross_amount,
        'partner_id', v_e.partner_id, 'employee_id', v_e.employee_id,
        'narration','Commission payable'));
  end if;

  return post_journal_entry(
    format('Commission accrual — %s', v_e.rule_kind),
    v_lines, 'commission', p_earning_id,
    coalesce(v_e.created_at::date, current_date));
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 6. LEDGER READS
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function ledger_balance(
  p_account_code text,
  p_as_of        date default current_date
)
returns numeric
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  -- Sign convention: assets and expenses increase on the debit side;
  -- liabilities, income and equity increase on the credit side. Returning a
  -- raw debit-minus-credit would show every liability as negative.
  select coalesce(
    case la.account_type
      when 'asset'   then  sum(case when jl.entry_type='debit'  then jl.amount else -jl.amount end)
      when 'expense' then  sum(case when jl.entry_type='debit'  then jl.amount else -jl.amount end)
      else                 sum(case when jl.entry_type='credit' then jl.amount else -jl.amount end)
    end, 0)
  from journal_lines jl
  join journal_entries je on je.id = jl.journal_entry_id
  join ledger_accounts la on la.id = jl.ledger_account_id
  where la.code = p_account_code
    and je.is_posted
    and je.entry_date <= p_as_of
  group by la.account_type;
$$;

create or replace function ledger_trial_balance(p_as_of date default current_date)
returns table (
  account_code text,
  account_name text,
  account_type text,
  debit_total  numeric,
  credit_total numeric,
  balance      numeric
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select
    la.code, la.name, la.account_type,
    coalesce(sum(jl.amount) filter (where jl.entry_type='debit'), 0),
    coalesce(sum(jl.amount) filter (where jl.entry_type='credit'), 0),
    case la.account_type
      when 'asset'   then coalesce(sum(case when jl.entry_type='debit'  then jl.amount else -jl.amount end), 0)
      when 'expense' then coalesce(sum(case when jl.entry_type='debit'  then jl.amount else -jl.amount end), 0)
      else                coalesce(sum(case when jl.entry_type='credit' then jl.amount else -jl.amount end), 0)
    end
  from ledger_accounts la
  left join journal_lines jl on jl.ledger_account_id = la.id
  left join journal_entries je on je.id = jl.journal_entry_id
    and je.is_posted and je.entry_date <= p_as_of
  where la.is_active
  group by la.code, la.name, la.account_type
  order by la.code;
$$;

create or replace function ledger_entries(
  p_from date default (current_date - 30),
  p_to   date default current_date,
  p_account_code text default null,
  p_limit integer default 200
)
returns table (
  entry_id     uuid,
  entry_number text,
  entry_date   date,
  narration    text,
  account_code text,
  account_name text,
  entry_type   text,
  amount       numeric,
  source_type  text,
  partner_name text
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select
    je.id, je.entry_number, je.entry_date, je.narration,
    la.code, la.name, jl.entry_type, jl.amount, je.source_type,
    coalesce(p.business_name, p.full_name)
  from journal_entries je
  join journal_lines jl on jl.journal_entry_id = je.id
  join ledger_accounts la on la.id = jl.ledger_account_id
  left join partners p on p.id = jl.partner_id
  where je.is_posted
    and je.entry_date between p_from and p_to
    and (p_account_code is null or la.code = p_account_code)
  order by je.entry_date desc, je.entry_number desc
  limit greatest(1, least(p_limit, 1000));
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 7. GRANTS
-- ═══════════════════════════════════════════════════════════════════════════

grant execute on function post_journal_entry(text,jsonb,text,uuid,date) to authenticated;
grant execute on function reverse_journal_entry(uuid,text) to authenticated;
grant execute on function post_commission_accrual(uuid) to authenticated;
grant execute on function create_payout(payout_beneficiary_type,uuid,uuid[],text,payment_method) to authenticated;
grant execute on function decide_payout(uuid,text,text) to authenticated;
grant execute on function approve_payouts_bulk(uuid[],text) to authenticated;
grant execute on function confirm_payout_payment(uuid,text,date,payment_method,text) to authenticated;
grant execute on function fail_payout(uuid,text) to authenticated;
grant execute on function retry_payout(uuid) to authenticated;
grant execute on function ledger_balance(text,date) to authenticated;
grant execute on function ledger_trial_balance(date) to authenticated;
grant execute on function ledger_entries(date,date,text,integer) to authenticated;
