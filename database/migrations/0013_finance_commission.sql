-- ═══════════════════════════════════════════════════════════════════════════
-- 0013 — FINANCE, COMMISSION & PAYOUT
-- Ref: Phase 10 Finance Department & Commission Management
-- ═══════════════════════════════════════════════════════════════════════════
-- Money flow modelled by the documentation:
--   Disbursement -> Borofirst invoices lender -> lender pays Borofirst
--   (receivable) -> Finance verifies -> partner commission + employee
--   incentive become payable -> payout -> ledger.
--
-- Receivable (what the lender owes Borofirst) and payable (what Borofirst owes
-- a partner) are deliberately SEPARATE tables. Netting them into one would make
-- it impossible to answer "which disbursements have we not been paid for?" —
-- the single most important finance question for a DSA.
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══════════════════════════════════════════════════════════════════════════
-- COMMISSION RULES  (Ref: Phase 10 §Commission Calculation Engine)
-- ═══════════════════════════════════════════════════════════════════════════

create table commission_rules (
  id                  uuid primary key default gen_random_uuid(),
  company_id          uuid not null references companies (id) on delete restrict,
  code                text not null,
  name                text not null,

  -- Who this rule pays.
  -- lender_receivable : what Borofirst earns FROM the lender
  -- partner_payable   : what Borofirst pays a partner
  -- employee_incentive: what Borofirst pays an employee
  rule_kind           text not null,

  -- Scope. All nullable = "applies unless a more specific rule matches".
  product_id          uuid references products (id) on delete cascade,
  product_category_id uuid references product_categories (id) on delete cascade,
  lender_id           uuid references lenders (id) on delete cascade,
  partner_category_id uuid references partner_categories (id) on delete cascade,
  partner_id          uuid references partners (id) on delete cascade,
  partner_tier        partner_tier,
  designation_id      uuid references designations (id) on delete cascade,
  org_unit_id         uuid references org_units (id) on delete cascade,
  state_id            uuid references states (id) on delete cascade,
  campaign_id         uuid references campaigns (id) on delete cascade,

  calc_type           commission_calc_type not null,

  -- percentage: rate applied to the base; fixed: flat amount
  rate_percent        numeric(9,6) check (rate_percent is null or rate_percent >= 0),
  fixed_amount        numeric(18,2) check (fixed_amount is null or fixed_amount >= 0),

  -- What the percentage applies to.
  base                text not null default 'disbursed_amount',

  min_payout          numeric(18,2),
  max_payout          numeric(18,2),

  -- Trigger event (Ref: Phase 10 — commission accrues on a specific milestone).
  trigger_event       text not null default 'disbursement',

  -- More specific rules must win. Higher priority evaluated first.
  priority            integer not null default 100,

  effective_from      date not null default current_date,
  effective_to        date,
  is_active           boolean not null default true,

  -- Maker-checker (Ref: Phase 10 §Financial Controls).
  approval_status     approval_status not null default 'pending',
  approved_by         uuid references users (id) on delete set null,
  approved_at         timestamptz,

  notes               text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  created_by          uuid references users (id) on delete set null,
  updated_by          uuid references users (id) on delete set null,

  constraint commission_rules_kind check (rule_kind in
    ('lender_receivable','partner_payable','employee_incentive')),
  constraint commission_rules_base check (base in
    ('disbursed_amount','sanctioned_amount','loan_amount','processing_fee','net_revenue')),
  constraint commission_rules_trigger check (trigger_event in
    ('login','sanction','disbursement','payout_received','month_end','quarter_end','year_end')),
  constraint commission_rules_period check (effective_to is null or effective_to >= effective_from),
  constraint commission_rules_amount_range check (
    min_payout is null or max_payout is null or max_payout >= min_payout),
  -- A rule must specify how much, one way or the other.
  constraint commission_rules_value_present check (
    (calc_type = 'percentage' and rate_percent is not null)
    or (calc_type = 'fixed' and fixed_amount is not null)
    or (calc_type in ('slab','campaign_bonus'))
  )
);

create unique index uq_commission_rules_code on commission_rules (company_id, code);
create index idx_commission_rules_lookup on commission_rules
  (rule_kind, product_id, lender_id, effective_from) where is_active;
create index idx_commission_rules_partner on commission_rules (partner_id) where is_active;

comment on table commission_rules is
  'Effective-dated. NEVER update a live rule — supersede it, so a historic '
  'payout remains reproducible. NOTE: the documentation gives only ILLUSTRATIVE '
  'rates (Home Loan 0.35%, LAP 0.75%, BL 2.00%) explicitly labelled "Example". '
  'Real rates must be supplied by the client — see MB-01.';

-- Slab bands for calc_type = 'slab' (Ref: Phase 10 §Slab-wise).
create table commission_rule_slabs (
  id                uuid primary key default gen_random_uuid(),
  commission_rule_id uuid not null references commission_rules (id) on delete cascade,
  from_amount       numeric(18,2) not null check (from_amount >= 0),
  to_amount         numeric(18,2),
  rate_percent      numeric(9,6),
  fixed_amount      numeric(18,2),
  -- true  = the rate applies to the whole amount (cliff)
  -- false = the rate applies only to the portion inside this band (marginal)
  is_cliff          boolean not null default true,
  sort_order        integer not null default 0,
  created_at        timestamptz not null default now(),

  constraint commission_rule_slabs_range check (to_amount is null or to_amount > from_amount),
  constraint commission_rule_slabs_value check (rate_percent is not null or fixed_amount is not null)
);

create index idx_commission_slabs_rule on commission_rule_slabs (commission_rule_id, from_amount);
-- Bands within a rule must not overlap.
alter table commission_rule_slabs
  add constraint commission_rule_slabs_no_overlap
  exclude using gist (
    commission_rule_id with =,
    numrange(from_amount, coalesce(to_amount, 'Infinity'::numeric), '[)') with &&
  );

-- ═══════════════════════════════════════════════════════════════════════════
-- COMMISSION EARNINGS  (one row per beneficiary per disbursement)
-- ═══════════════════════════════════════════════════════════════════════════

create table commission_earnings (
  id                  uuid primary key default gen_random_uuid(),
  company_id          uuid not null references companies (id) on delete restrict,

  application_id      uuid not null references applications (id) on delete restrict,
  disbursement_id     uuid references disbursements (id) on delete restrict,
  lender_id           uuid not null references lenders (id) on delete restrict,
  product_id          uuid not null references products (id) on delete restrict,

  rule_kind           text not null,
  commission_rule_id  uuid references commission_rules (id) on delete set null,

  -- Beneficiary: exactly one of these.
  partner_id          uuid references partners (id) on delete restrict,
  employee_id         uuid references employees (id) on delete restrict,
  -- rule_kind = 'lender_receivable' has neither: Borofirst itself is the payee.

  base_amount         numeric(18,2) not null check (base_amount >= 0),
  rate_applied        numeric(9,6),
  gross_amount        numeric(18,2) not null check (gross_amount >= 0),

  -- Statutory deductions (Ref: Phase 10 §GST/TDS Management).
  -- NOTE: rates are NOT hard-coded; they are stored per row as applied, so a
  -- rate change never retroactively alters a settled payout.
  gst_rate            numeric(7,4),
  gst_amount          numeric(18,2) not null default 0,
  tds_rate            numeric(7,4),
  tds_amount          numeric(18,2) not null default 0,
  other_deductions    numeric(18,2) not null default 0,
  net_amount          numeric(18,2) not null check (net_amount >= 0),

  status              commission_status not null default 'accrued',
  period              text,        -- '2026-07' or '2026-Q2', for statements

  -- Approval chain (Ref: Phase 10 §Payout Approval Matrix)
  approved_by         uuid references users (id) on delete set null,
  approved_at         timestamptz,

  -- Clawback. NOT triggered automatically — the business rules that cause a
  -- clawback are undefined in the documentation (see MB-03).
  clawback_of_id      uuid references commission_earnings (id) on delete set null,
  clawback_reason_id  uuid references reason_codes (id) on delete set null,

  notes               text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  created_by          uuid references users (id) on delete set null,
  updated_by          uuid references users (id) on delete set null,
  deleted_at          timestamptz,

  constraint commission_earnings_kind check (rule_kind in
    ('lender_receivable','partner_payable','employee_incentive')),
  constraint commission_earnings_beneficiary check (
    (rule_kind = 'partner_payable'    and partner_id  is not null and employee_id is null) or
    (rule_kind = 'employee_incentive' and employee_id is not null and partner_id  is null) or
    (rule_kind = 'lender_receivable'  and partner_id is null and employee_id is null)
  ),
  constraint commission_earnings_net_math check (
    net_amount = gross_amount + gst_amount - tds_amount - other_deductions),
  constraint commission_earnings_no_self_clawback check (
    clawback_of_id is null or clawback_of_id <> id)
);

create index idx_commission_earnings_app on commission_earnings (application_id) where deleted_at is null;
create index idx_commission_earnings_partner on commission_earnings (partner_id)
  where deleted_at is null and partner_id is not null;
create index idx_commission_earnings_employee on commission_earnings (employee_id)
  where deleted_at is null and employee_id is not null;
create index idx_commission_earnings_status on commission_earnings (status) where deleted_at is null;
create index idx_commission_earnings_period on commission_earnings (period) where deleted_at is null;
create index idx_commission_earnings_lender on commission_earnings (lender_id) where deleted_at is null;
-- One live earning per (disbursement, beneficiary, kind) — prevents the
-- duplicate-payment failure mode called out in Phase 10 Financial Controls.
create unique index uq_commission_earning_beneficiary on commission_earnings (
  disbursement_id, rule_kind,
  coalesce(partner_id,  '00000000-0000-0000-0000-000000000000'::uuid),
  coalesce(employee_id, '00000000-0000-0000-0000-000000000000'::uuid)
) where deleted_at is null and clawback_of_id is null and disbursement_id is not null;

-- ═══════════════════════════════════════════════════════════════════════════
-- INVOICES  (Borofirst -> lender)   Ref: Phase 10 §Commission Workflow
-- ═══════════════════════════════════════════════════════════════════════════

create table invoices (
  id                  uuid primary key default gen_random_uuid(),
  company_id          uuid not null references companies (id) on delete restrict,
  invoice_number      text not null,
  lender_id           uuid not null references lenders (id) on delete restrict,

  invoice_date        date not null,
  due_date            date,
  period_from         date,
  period_to           date,

  taxable_amount      numeric(18,2) not null default 0,
  cgst_amount         numeric(18,2) not null default 0,
  sgst_amount         numeric(18,2) not null default 0,
  igst_amount         numeric(18,2) not null default 0,
  total_amount        numeric(18,2) not null default 0,
  received_amount     numeric(18,2) not null default 0,

  status              invoice_status not null default 'draft',
  place_of_supply     text,
  document_id         uuid references documents (id) on delete set null,
  notes               text,

  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  created_by          uuid references users (id) on delete set null,
  updated_by          uuid references users (id) on delete set null,
  deleted_at          timestamptz,

  constraint invoices_due_after_date check (due_date is null or due_date >= invoice_date),
  constraint invoices_received_within_total check (received_amount <= total_amount)
);

create unique index uq_invoices_number on invoices (company_id, invoice_number) where deleted_at is null;
create index idx_invoices_lender on invoices (lender_id) where deleted_at is null;
create index idx_invoices_status on invoices (status) where deleted_at is null;
create index idx_invoices_outstanding on invoices (due_date)
  where deleted_at is null and status in ('raised','sent','partially_paid');

create table invoice_lines (
  id                  uuid primary key default gen_random_uuid(),
  invoice_id          uuid not null references invoices (id) on delete cascade,
  commission_earning_id uuid references commission_earnings (id) on delete restrict,
  application_id      uuid references applications (id) on delete set null,
  description         text not null,
  amount              numeric(18,2) not null,
  hsn_sac_code        text,
  created_at          timestamptz not null default now()
);

create index idx_invoice_lines_invoice on invoice_lines (invoice_id);
create unique index uq_invoice_line_earning on invoice_lines (commission_earning_id)
  where commission_earning_id is not null;

-- ═══════════════════════════════════════════════════════════════════════════
-- LENDER RECEIPTS  (money actually received from a lender)
-- ═══════════════════════════════════════════════════════════════════════════

create table lender_receipts (
  id                uuid primary key default gen_random_uuid(),
  company_id        uuid not null references companies (id) on delete restrict,
  lender_id         uuid not null references lenders (id) on delete restrict,

  receipt_reference text,
  received_on       date not null,
  amount            numeric(18,2) not null check (amount > 0),
  payment_method    payment_method not null default 'neft',
  utr_reference     text,
  bank_account_id   uuid,        -- FK added in 0018 (company bank accounts)

  -- Reconciliation (Ref: Phase 10 §Accounting Workflow)
  is_reconciled     boolean not null default false,
  reconciled_by     uuid references users (id) on delete set null,
  reconciled_at     timestamptz,
  unallocated_amount numeric(18,2) not null default 0,

  notes             text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  created_by        uuid references users (id) on delete set null,
  deleted_at        timestamptz
);

create unique index uq_lender_receipts_utr on lender_receipts (lender_id, utr_reference)
  where utr_reference is not null and deleted_at is null;
create index idx_lender_receipts_lender on lender_receipts (lender_id) where deleted_at is null;
create index idx_lender_receipts_unreconciled on lender_receipts (received_on)
  where deleted_at is null and not is_reconciled;

-- Allocation of a receipt against invoices (many-to-many; a single transfer
-- routinely settles several invoices).
create table receipt_allocations (
  id                uuid primary key default gen_random_uuid(),
  lender_receipt_id uuid not null references lender_receipts (id) on delete cascade,
  invoice_id        uuid not null references invoices (id) on delete restrict,
  allocated_amount  numeric(18,2) not null check (allocated_amount > 0),
  allocated_by      uuid references users (id) on delete set null,
  created_at        timestamptz not null default now()
);

create unique index uq_receipt_allocation on receipt_allocations (lender_receipt_id, invoice_id);
create index idx_receipt_allocations_invoice on receipt_allocations (invoice_id);

-- ═══════════════════════════════════════════════════════════════════════════
-- PAYOUTS  (Borofirst -> partner / employee / vendor)
-- Ref: Phase 10 §Payout Approval Matrix
-- ═══════════════════════════════════════════════════════════════════════════

create table payouts (
  id                  uuid primary key default gen_random_uuid(),
  company_id          uuid not null references companies (id) on delete restrict,
  payout_number       text not null,

  beneficiary_type    payout_beneficiary_type not null,
  partner_id          uuid references partners (id) on delete restrict,
  employee_id         uuid references employees (id) on delete restrict,
  vendor_id           uuid,        -- FK added below

  partner_bank_account_id uuid references partner_bank_accounts (id) on delete set null,

  period              text,
  gross_amount        numeric(18,2) not null default 0,
  gst_amount          numeric(18,2) not null default 0,
  tds_amount          numeric(18,2) not null default 0,
  other_deductions    numeric(18,2) not null default 0,
  net_amount          numeric(18,2) not null default 0,

  status              payout_status not null default 'draft',

  -- Approval chain. Ref: Phase 10 — up to Rs 25,000 Finance Manager;
  -- Rs 25,001-1,00,000 CFO; above Rs 1,00,000 MD/CFO. Thresholds live in
  -- approval_matrix (0015), not in code.
  approval_level_required smallint,
  approved_by         uuid references users (id) on delete set null,
  approved_at         timestamptz,
  -- Maker-checker: the approver must differ from the preparer. Enforced by
  -- trigger in 0019 (a CHECK cannot compare across rows reliably here).
  prepared_by         uuid references users (id) on delete set null,

  payment_method      payment_method,
  paid_on             date,
  utr_reference       text,
  failure_reason      text,

  notes               text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  created_by          uuid references users (id) on delete set null,
  updated_by          uuid references users (id) on delete set null,
  deleted_at          timestamptz,

  constraint payouts_beneficiary check (
    (beneficiary_type = 'partner'  and partner_id  is not null) or
    (beneficiary_type = 'employee' and employee_id is not null) or
    (beneficiary_type = 'vendor'   and vendor_id   is not null)
  ),
  constraint payouts_net_math check (
    net_amount = gross_amount + gst_amount - tds_amount - other_deductions),
  constraint payouts_paid_requires_utr check (
    status <> 'completed' or paid_on is not null)
);

create unique index uq_payouts_number on payouts (company_id, payout_number) where deleted_at is null;
create index idx_payouts_partner on payouts (partner_id) where deleted_at is null and partner_id is not null;
create index idx_payouts_employee on payouts (employee_id) where deleted_at is null and employee_id is not null;
create index idx_payouts_status on payouts (status) where deleted_at is null;
create unique index uq_payouts_utr on payouts (utr_reference)
  where utr_reference is not null and deleted_at is null;

create table payout_items (
  id                    uuid primary key default gen_random_uuid(),
  payout_id             uuid not null references payouts (id) on delete cascade,
  commission_earning_id uuid not null references commission_earnings (id) on delete restrict,
  amount                numeric(18,2) not null,
  created_at            timestamptz not null default now()
);

-- An earning can only ever be paid once.
create unique index uq_payout_item_earning on payout_items (commission_earning_id);
create index idx_payout_items_payout on payout_items (payout_id);

comment on index uq_payout_item_earning is
  'Ref: Phase 10 Financial Controls — "Automatic duplicate payment detection". '
  'Enforced structurally rather than left to application logic.';

-- ═══════════════════════════════════════════════════════════════════════════
-- VENDORS  (Ref: Phase 10 §Vendor Management)
-- ═══════════════════════════════════════════════════════════════════════════

create table vendors (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid not null references companies (id) on delete restrict,
  vendor_code     text not null,
  name            text not null,
  -- panel_advocate | valuer | technology | marketing | office | consultant | other
  vendor_type     text not null,
  -- Set when the vendor is also an empanelled advocate/valuer.
  panel_vendor_id uuid references panel_vendors (id) on delete set null,

  pan             text,
  gstin           text,
  phone           text,
  email           text,
  address         text,

  bank_name       text,
  account_number  text,
  ifsc_code       text,

  contract_from   date,
  contract_until  date,
  is_active       boolean not null default true,

  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  created_by      uuid references users (id) on delete set null,
  updated_by      uuid references users (id) on delete set null,
  deleted_at      timestamptz,

  constraint vendors_type check (vendor_type in
    ('panel_advocate','valuer','technology','marketing','office','consultant','other')),
  constraint vendors_pan check (pan is null or pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$')
);

create unique index uq_vendors_code on vendors (company_id, vendor_code) where deleted_at is null;

alter table payouts add constraint fk_payouts_vendor
  foreign key (vendor_id) references vendors (id) on delete restrict;

-- ═══════════════════════════════════════════════════════════════════════════
-- GENERAL LEDGER  (Ref: Phase 10 §Accounting Workflow)
-- ═══════════════════════════════════════════════════════════════════════════
-- Double-entry. Every financial event posts a balanced journal; the balance
-- itself is enforced by trigger in 0019 (a per-row CHECK cannot see siblings).

create table ledger_accounts (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid not null references companies (id) on delete restrict,
  code          text not null,
  name          text not null,
  -- asset | liability | income | expense | equity
  account_type  text not null,
  parent_id     uuid references ledger_accounts (id) on delete restrict,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),

  constraint ledger_accounts_type check (account_type in
    ('asset','liability','income','expense','equity')),
  constraint ledger_accounts_no_self_parent check (parent_id is null or parent_id <> id)
);

create unique index uq_ledger_accounts_code on ledger_accounts (company_id, code);

create table journal_entries (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid not null references companies (id) on delete restrict,
  entry_number    text not null,
  entry_date      date not null,
  narration       text,

  -- Source document that produced this journal.
  source_type     text,
  source_id       uuid,

  is_posted       boolean not null default false,
  posted_by       uuid references users (id) on delete set null,
  posted_at       timestamptz,

  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  created_by      uuid references users (id) on delete set null,

  constraint journal_entries_source_type check (source_type is null or source_type in
    ('invoice','receipt','payout','commission','payroll','vendor_payment','manual','adjustment'))
);

create unique index uq_journal_entries_number on journal_entries (company_id, entry_number);
create index idx_journal_entries_date on journal_entries (entry_date desc);
create index idx_journal_entries_source on journal_entries (source_type, source_id);

create table journal_lines (
  id                uuid primary key default gen_random_uuid(),
  journal_entry_id  uuid not null references journal_entries (id) on delete cascade,
  ledger_account_id uuid not null references ledger_accounts (id) on delete restrict,
  entry_type        ledger_entry_type not null,
  amount            numeric(18,2) not null check (amount > 0),

  -- Optional analytical dimensions for profitability reporting
  -- (Ref: Phase 10 §Profitability Analytics).
  org_unit_id       uuid references org_units (id) on delete set null,
  product_id        uuid references products (id) on delete set null,
  lender_id         uuid references lenders (id) on delete set null,
  partner_id        uuid references partners (id) on delete set null,
  employee_id       uuid references employees (id) on delete set null,
  application_id    uuid references applications (id) on delete set null,

  line_narration    text,
  created_at        timestamptz not null default now()
);

create index idx_journal_lines_entry on journal_lines (journal_entry_id);
create index idx_journal_lines_account on journal_lines (ledger_account_id);
create index idx_journal_lines_dimensions on journal_lines (org_unit_id, product_id, lender_id);

-- ═══════════════════════════════════════════════════════════════════════════
-- STATUTORY REGISTERS  (Ref: Phase 10 §GST / §TDS Management)
-- ═══════════════════════════════════════════════════════════════════════════

create table tax_registers (
  id                uuid primary key default gen_random_uuid(),
  company_id        uuid not null references companies (id) on delete restrict,
  -- gst_output | gst_input | tds_deducted | tds_collected
  register_type     text not null,
  period            text not null,          -- '2026-07'

  -- Counterparty
  party_type        text,                   -- lender | partner | vendor | employee
  party_id          uuid,
  party_pan         text,
  party_gstin       text,

  taxable_amount    numeric(18,2) not null default 0,
  tax_rate          numeric(7,4),
  tax_amount        numeric(18,2) not null default 0,

  source_type       text,
  source_id         uuid,

  -- Filing
  is_filed          boolean not null default false,
  filed_on          date,
  challan_reference text,

  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  created_by        uuid references users (id) on delete set null,

  constraint tax_registers_type check (register_type in
    ('gst_output','gst_input','tds_deducted','tds_collected')),
  constraint tax_registers_party_type check (party_type is null or party_type in
    ('lender','partner','vendor','employee'))
);

create index idx_tax_registers_period on tax_registers (register_type, period);
create index idx_tax_registers_party on tax_registers (party_type, party_id);
