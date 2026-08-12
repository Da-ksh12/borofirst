-- ═══════════════════════════════════════════════════════════════════════════
-- 0046 — FINANCIAL OPERATIONS CONFIGURATION
-- Phase 10 · Steps 9, 13, 14, 15
-- ═══════════════════════════════════════════════════════════════════════════
-- `emit_event()` raises EVENT_TYPE_UNKNOWN on an unregistered code, so every
-- event emitted by 0043–0045 must be catalogued here or those code paths fail
-- at runtime. Same contract as Phases 08 and 09.
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══════════════════════════════════════════════════════════════════════════
-- 1. PERMISSIONS
-- ═══════════════════════════════════════════════════════════════════════════
-- The `ledger` resource did not exist. Without it, `financials.edit` was doing
-- double duty for both "adjust a figure" and "post to the general ledger",
-- which are not the same authority.

-- `permissions_action_allowed` (0002) constrains the action vocabulary, so
-- ledger authorities are expressed in it rather than by widening a Phase 04
-- constraint: `create` posts an entry, `approve` authorises a reversal.
insert into permissions (module, resource, action, code, description)
select 'finance', 'ledger', a,
       'ledger.' || a,
       case a
         when 'view'    then 'View the general ledger and trial balance'
         when 'create'  then 'Post a journal entry'
         when 'approve' then 'Reverse a posted journal entry'
         when 'export'  then 'Export ledger data'
       end
from unnest(array['view','create','approve','export']) as a
on conflict (code) do nothing;

-- Grant to the roles that already hold the equivalent financial authority.
do $$
declare v_company uuid;
begin
  select id into v_company from companies where deleted_at is null
  order by created_at limit 1;
  if v_company is null then return; end if;

  insert into role_permissions (role_id, permission_id)
  select r.id, p.id
  from (values
    ('cfo',                array['ledger.view','ledger.create','ledger.approve','ledger.export']),
    ('md',                 array['ledger.view','ledger.export']),
    ('ceo',                array['ledger.view','ledger.export']),
    ('finance_manager',    array['ledger.view','ledger.create','ledger.export']),
    ('payout_manager',     array['ledger.view','ledger.create']),
    ('accounts_manager',   array['ledger.view','ledger.create','ledger.export']),
    ('accounts_executive', array['ledger.view','ledger.create']),
    ('internal_auditor',   array['ledger.view','ledger.export'])
  ) as x(role_code, perms)
  join roles r on r.code = x.role_code
              and r.company_id = v_company
              and r.deleted_at is null
  join permissions p on p.code = any (x.perms)
  on conflict (role_id, permission_id) do nothing;
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 2. PAYOUT APPROVAL MATRIX
-- ═══════════════════════════════════════════════════════════════════════════
-- ── The one financial threshold the client states outright ───────────────────
-- Phase 10 §Payout Approval Matrix, verbatim:
--
--     Amount                Approval Authority
--     Up to ₹25,000         Finance Manager
--     ₹25,001–₹1,00,000     CFO
--     Above ₹1,00,000       MD / CFO
--
-- Unlike MB-02 (the credit ladder, where two documents contradict each other),
-- this appears once and is unambiguous, so it is seeded. Everything else about
-- money in this phase remains unconfigured — see §7.
--
-- ── The top band names TWO authorities: "MD / CFO" ──────────────────────────
-- The schema cannot express "either of these two". `approval_steps.role_id` is
-- a single role, and `uq_approval_matrix` permits one authority per
-- (activity, level, amount band). The two available encodings both say
-- something the document does not:
--
--   two rows, same level     → collapses; only one survives the unique index
--   two rows, levels 1 and 2 → BOTH must approve (a sequential ladder)
--
-- Nothing indicates dual sign-off, and requiring two people would stall every
-- payout above ₹1 lakh. So the top band is seeded with MD alone — the
-- authority the document names first — and the ambiguity is recorded as MB-28
-- rather than resolved by guessing.
--
-- If "either" is intended, it needs a role-group mechanism on approval_steps.
-- If dual sign-off is intended, it is one line: add CFO at level 2.

do $$
declare
  v_company uuid;
  v_fm uuid; v_cfo uuid; v_md uuid;
begin
  select id into v_company from companies where deleted_at is null
  order by created_at limit 1;
  if v_company is null then return; end if;

  select id into v_fm  from roles where code='finance_manager' and company_id=v_company;
  select id into v_cfo from roles where code='cfo'             and company_id=v_company;
  select id into v_md  from roles where code='md'              and company_id=v_company;

  -- Band 1 — up to ₹25,000: Finance Manager
  if v_fm is not null then
    insert into approval_matrix (
      company_id, activity, level, min_amount, max_amount,
      role_id, approvers_required, enforce_segregation)
    values (v_company, 'payout', 1, 0, 25000, v_fm, 1, true)
    on conflict do nothing;
  end if;

  -- Band 2 — ₹25,001 to ₹1,00,000: CFO
  if v_cfo is not null then
    insert into approval_matrix (
      company_id, activity, level, min_amount, max_amount,
      role_id, approvers_required, enforce_segregation)
    values (v_company, 'payout', 1, 25000.01, 100000, v_cfo, 1, true)
    on conflict do nothing;
  end if;

  -- Band 3 — above ₹1,00,000: MD. See the note above on "MD / CFO" (MB-28).
  if v_md is not null then
    insert into approval_matrix (
      company_id, activity, level, min_amount, max_amount,
      role_id, approvers_required, enforce_segregation)
    values (v_company, 'payout', 1, 100000.01, null, v_md, 1, true)
    on conflict do nothing;
  end if;
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 3. BUSINESS ERROR CODES
-- ═══════════════════════════════════════════════════════════════════════════
-- `raise_business_error()` refuses an unregistered code, so a gap here turns a
-- handled business rule into an internal error.

insert into business_error_codes (code, http_status, sqlstate, user_message,
                                  developer_hint, category, is_retryable)
values
  ('NO_COMMISSION_RULE', 500, 'P0002',
   'Commission rules are not configured.',
   'No approved commission_rules row matched. Rates are deliberately unseeded '
   || 'because the documentation labels every figure "Example" — see MB-01.',
   'configuration', false),
  ('LEDGER_IMBALANCE', 500, '23514',
   'A financial posting did not balance.',
   'Debits and credits differ. post_journal_entry() rejects the entry rather '
   || 'than writing a ledger that cannot be trusted.',
   'validation', false)
on conflict (code) do nothing;

-- ═══════════════════════════════════════════════════════════════════════════
-- 4. EVENT TYPES
-- ═══════════════════════════════════════════════════════════════════════════

insert into event_types (
  code, name, domain, entity_type,
  writes_timeline, timeline_template, timeline_icon, timeline_severity, is_broadcast
) values
  -- Commission (0043)
  ('commission.calculated', 'Commission calculated', 'finance', 'application',
   true, 'Commission calculated on disbursement', 'Calculator', 'info', true),
  ('commission.approved', 'Commission approved', 'finance', 'application',
   true, 'Commission approved', 'CheckCircle2', 'success', true),
  ('commission.disputed', 'Commission disputed', 'finance', 'application',
   true, 'Commission disputed: {notes}', 'AlertTriangle', 'warning', true),
  ('commission.cancelled', 'Commission cancelled', 'finance', 'application',
   true, 'Commission cancelled: {notes}', 'XCircle', 'error', true),
  ('commission.reversed', 'Commission reversed', 'finance', 'application',
   true, 'Commission reversed: {reason}', 'Undo2', 'warning', true),
  ('commission.adjusted', 'Commission adjusted', 'finance', 'application',
   true, 'Commission adjusted by {amount}: {reason}', 'PenLine', 'warning', true),

  -- Payout (0044)
  ('payout.created', 'Payout created', 'finance', 'payout',
   true, 'Payout {payout_number} raised for {net_amount}', 'Wallet', 'info', true),
  ('payout.approved', 'Payout approved', 'finance', 'payout',
   true, 'Payout {payout_number} approved', 'CheckCircle2', 'success', true),
  ('payout.rejected', 'Payout rejected', 'finance', 'payout',
   true, 'Payout {payout_number} rejected: {notes}', 'XCircle', 'error', true),
  ('payout.held', 'Payout on hold', 'finance', 'payout',
   true, 'Payout {payout_number} held: {notes}', 'PauseCircle', 'warning', true),
  ('payout.paid', 'Payout paid', 'finance', 'payout',
   true, 'Payout {payout_number} transferred — UTR {utr}', 'Banknote', 'success', true),
  ('payout.failed', 'Payout failed', 'finance', 'payout',
   true, 'Payout {payout_number} failed: {reason}', 'AlertOctagon', 'error', true),
  ('payout.retried', 'Payout retried', 'finance', 'payout',
   true, 'Payout {payout_number} queued for retry', 'RefreshCw', 'info', true),

  -- Ledger + accounts (0044, 0045)
  ('ledger.entry_reversed', 'Ledger entry reversed', 'finance', 'journal_entry',
   true, 'Journal entry reversed: {reason}', 'Undo2', 'warning', false),
  ('accounts.receipt_recorded', 'Lender receipt recorded', 'finance', 'lender_receipt',
   true, 'Receipt {reference} of {amount} recorded', 'Landmark', 'success', true),
  ('accounts.adjustment_posted', 'Adjustment posted', 'finance', 'journal_entry',
   true, 'Adjustment of {amount}: {reason}', 'PenLine', 'warning', true),
  ('finance.reviewed', 'Finance review recorded', 'finance', 'application',
   true, 'Finance {decision}: {notes}', 'ClipboardCheck', 'info', true)
on conflict (code) do update
  set name = excluded.name,
      writes_timeline = excluded.writes_timeline,
      timeline_template = excluded.timeline_template,
      timeline_icon = excluded.timeline_icon,
      timeline_severity = excluded.timeline_severity;

-- ═══════════════════════════════════════════════════════════════════════════
-- 5. NOTIFICATION RULES  (Phase 10 Step 14)
-- ═══════════════════════════════════════════════════════════════════════════
-- The brief names exactly when to notify: Commission Generated, Commission
-- Approved, Payout Released, Payment Failed, Settlement Completed.

insert into notification_rules (
  code, name, event_pattern,
  notify_actor, notify_assignee, notify_assignee_manager,
  notify_entity_customer, notify_entity_partner,
  notify_role_codes, notify_payload_path,
  notify_pending_approvers, notify_requester,
  channels, priority
) values
  ('commission_generated', 'Commission generated',
   'commission.calculated', false, true, false, false, true,
   '{finance_manager,cfo}', null, false, false, '{in_app}', 'medium'),

  ('commission_approved_n', 'Commission approved',
   'commission.approved', false, false, false, false, true,
   null, 'partner_id', false, false, '{in_app,email}', 'high'),

  ('commission_disputed_n', 'Commission disputed',
   'commission.disputed', false, true, true, false, true,
   '{finance_manager}', null, false, false, '{in_app,email}', 'high'),

  ('commission_reversed_n', 'Commission reversed',
   'commission.reversed', false, false, false, false, true,
   '{finance_manager,cfo}', 'partner_id', false, false, '{in_app,email}', 'urgent'),

  -- A payout awaiting approval must reach whoever can actually approve it.
  -- `notify_pending_approvers` is structural — it reads `approval_steps`, so it
  -- resolves the right person from the amount without a hardcoded role list.
  ('payout_pending', 'Payout awaiting approval',
   'payout.created', false, false, false, false, false,
   '{finance_manager,cfo}', null, true, false, '{in_app}', 'high'),

  ('payout_released', 'Payout released',
   'payout.paid', false, false, false, false, true,
   '{finance_manager}', 'partner_id', false, false, '{in_app,email,sms}', 'high'),

  -- A failed transfer is money that did not arrive. Everyone who can act on it
  -- hears about it, and it is urgent.
  ('payment_failed', 'Payment failed',
   'payout.failed', false, false, false, false, true,
   '{finance_manager,accounts_manager,cfo}', 'partner_id',
   false, false, '{in_app,email}', 'urgent'),

  ('settlement_completed', 'Settlement received from lender',
   'accounts.receipt_recorded', false, false, false, false, false,
   '{finance_manager,accounts_manager,head_banking}', null,
   false, false, '{in_app,email}', 'high'),

  ('ledger_reversed_n', 'Ledger entry reversed',
   'ledger.entry_reversed', true, false, false, false, false,
   '{cfo,internal_auditor}', null, false, false,
   '{in_app,email}', 'urgent'),

  ('finance_reviewed_n', 'Finance review recorded',
   'finance.reviewed', false, true, false, false, false,
   null, null, false, false, '{in_app}', 'medium')
on conflict (code) do nothing;

-- ═══════════════════════════════════════════════════════════════════════════
-- 6. STATUS TRANSITIONS
-- ═══════════════════════════════════════════════════════════════════════════

insert into status_transitions (status_domain, from_status, to_status,
                                requires_reason, is_terminal, sort_order)
values
  -- Commission. Mirrors the documented workflow: Calculation → Finance
  -- Approval → (invoice → lender receipt) → Partner payment.
  ('commission', null,                  'accrued',              false, false, 10),
  ('commission', 'accrued',             'calculated',           false, false, 20),
  ('commission', 'calculated',          'pending_approval',     false, false, 30),
  ('commission', 'calculated',          'approved',             false, false, 31),
  ('commission', 'pending_approval',    'approved',             false, false, 40),
  ('commission', 'pending_approval',    'disputed',             true,  false, 41),
  ('commission', 'approved',            'invoiced',             false, false, 50),
  ('commission', 'invoiced',            'received_from_lender', false, false, 60),
  ('commission', 'received_from_lender','payable',              false, false, 70),
  ('commission', 'approved',            'payable',              false, false, 71),
  ('commission', 'payable',             'paid',                 false, true,  80),
  ('commission', 'disputed',            'approved',             true,  false, 90),
  ('commission', 'disputed',            'cancelled',            true,  true,  91),
  ('commission', 'paid',                'clawed_back',          true,  true,  95),
  ('commission', 'approved',            'cancelled',            true,  true,  96),

  -- Payout.
  ('payout', null,                'draft',            false, false, 10),
  ('payout', 'draft',             'pending_approval', false, false, 20),
  ('payout', 'pending_approval',  'approved',         false, false, 30),
  ('payout', 'pending_approval',  'on_hold',          true,  false, 31),
  ('payout', 'pending_approval',  'cancelled',        true,  true,  32),
  ('payout', 'on_hold',           'approved',         true,  false, 40),
  ('payout', 'on_hold',           'cancelled',        true,  true,  41),
  ('payout', 'approved',          'processing',       false, false, 50),
  ('payout', 'approved',          'completed',        false, true,  51),
  ('payout', 'processing',        'completed',        false, true,  60),
  ('payout', 'processing',        'failed',           true,  false, 61),
  ('payout', 'approved',          'failed',           true,  false, 62),
  ('payout', 'failed',            'approved',         false, false, 70)
on conflict do nothing;

-- ═══════════════════════════════════════════════════════════════════════════
-- 7. REASON CODES
-- ═══════════════════════════════════════════════════════════════════════════
-- Inferred from the workflow, NOT from a documented list — the documentation
-- never enumerates financial reasons. Flagged as MB-29.

insert into reason_codes (reason_type, code, name, description, requires_note, sort_order)
values
  ('clawback','LOAN_FORECLOSED','Loan foreclosed',
   'Borrower foreclosed within the lender agreement window.', true, 300),
  ('clawback','EARLY_DEFAULT','Early default',
   'Borrower defaulted within the clawback window.', true, 301),
  ('clawback','LENDER_REVERSAL','Lender reversed payout',
   'The lender reversed or short-paid its commission.', true, 302),
  ('clawback','CALCULATION_ERROR','Calculation error',
   'Commission was computed against the wrong rule or base.', true, 303),
  ('clawback','DUPLICATE_PAYMENT','Duplicate payment',
   'The same earning was paid more than once.', true, 304),

  ('rejection','RATE_MISMATCH','Rate mismatch',
   'Applied rate does not match the lender agreement.', true, 310),
  ('rejection','MISSING_INVOICE','Invoice not raised',
   'No invoice exists for the underlying receivable.', true, 311),
  ('rejection','BANK_DETAILS_INVALID','Bank details invalid',
   'Beneficiary account or IFSC failed validation.', true, 312),
  ('rejection','PAN_NOT_FURNISHED','PAN not furnished',
   'Partner has not supplied a PAN; TDS treatment cannot be determined.', true, 313),

  ('query','AWAITING_LENDER_CONFIRMATION','Awaiting lender confirmation',
   'Held pending the lender confirming its payout.', false, 320),
  ('query','AWAITING_GST_INVOICE','Awaiting GST invoice',
   'Held pending the partner''s GST invoice.', false, 321)
on conflict (reason_type, code) do nothing;

-- ═══════════════════════════════════════════════════════════════════════════
-- 8. TAX RATES — DELIBERATELY ABSENT
-- ═══════════════════════════════════════════════════════════════════════════
-- `commission_tax()` reads `settings` under category=finance, key below. The row is
-- created with ZERO rates and a note, rather than left missing, so an
-- administrator finds an obvious placeholder instead of wondering where the
-- setting lives.
--
-- Zero is visibly wrong. An invented 18% GST / 5% TDS would be invisibly wrong,
-- would look authoritative on every payout statement, and would only surface at
-- a tax audit. See MB-05.

insert into settings (company_id, category, key, value, data_type, description, is_sensitive)
select
  c.id, 'finance', 'commission_tax_rates',
  jsonb_build_object(
    'gst_rate', 0,
    'tds_rate', 0,
    'tds_rate_no_pan', 0,
    'tds_threshold', 0,
    'charge_mechanism', null,
    '_note', 'NOT CONFIGURED. Phase 10 documentation states no rate, threshold '
             || 'or charge mechanism (MB-05). Zero rates are a deliberate '
             || 'placeholder; supply real values before any payout is released.'),
  'json',
  'GST and TDS applied to partner commission. See MB-05.',
  true
from companies c
where c.deleted_at is null
  and not exists (
    select 1 from settings s
    where s.category = 'finance' and s.key = 'commission_tax_rates');

-- ═══════════════════════════════════════════════════════════════════════════
-- 9. INTEGRITY ASSERTION
-- ═══════════════════════════════════════════════════════════════════════════

do $$
declare
  v_missing text[];
  v_unseeded integer;
begin
  -- Every event this phase emits must be registered, or the emitting function
  -- fails at runtime rather than at build time.
  select array_agg(code order by code) into v_missing
  from (values
    ('commission.calculated'),('commission.approved'),('commission.disputed'),
    ('commission.cancelled'),('commission.reversed'),('commission.adjusted'),
    ('payout.created'),('payout.approved'),('payout.rejected'),('payout.held'),
    ('payout.paid'),('payout.failed'),('payout.retried'),
    ('ledger.entry_reversed'),('accounts.receipt_recorded'),
    ('accounts.adjustment_posted'),('finance.reviewed')
  ) as required(code)
  where not exists (select 1 from event_types et where et.code = required.code);

  if v_missing is not null then
    raise exception 'Phase 10 event types not registered: %',
      array_to_string(v_missing, ', ');
  end if;

  -- Every rule added here must reach somebody (the Phase 06 E20 finding).
  select array_agg(code order by code) into v_missing
  from notification_rules
  where code in ('commission_generated','commission_approved_n','commission_disputed_n',
                 'commission_reversed_n','payout_pending','payout_released',
                 'payment_failed','settlement_completed','ledger_reversed_n',
                 'finance_reviewed_n')
    and not (notify_actor or notify_assignee or notify_assignee_manager
             or notify_entity_customer or notify_entity_partner
             or notify_pending_approvers or notify_requester
             or notify_role_codes is not null or notify_payload_path is not null);

  if v_missing is not null then
    raise exception 'Notification rules with no recipients: %',
      array_to_string(v_missing, ', ');
  end if;

  -- The chart of accounts must exist, or every posting fails.
  if (select count(*) from ledger_accounts) < 10 then
    raise exception 'Chart of accounts is incomplete — ledger postings will fail';
  end if;

  -- Loud, deliberate warning rather than a silent pass.
  select count(*) into v_unseeded from commission_rules;
  if v_unseeded = 0 then
    raise warning
      'commission_rules is EMPTY. calculate_commissions() will raise '
      'NO_COMMISSION_RULE for every disbursement until real rates are '
      'configured. This is intentional — see MB-01.';
  end if;

  raise notice 'Phase 10 configuration verified.';
end;
$$;
