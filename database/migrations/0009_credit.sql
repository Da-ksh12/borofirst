-- ═══════════════════════════════════════════════════════════════════════════
-- 0009 — CREDIT DEPARTMENT & UNDERWRITING
-- Ref: Phase 5 Credit Department & Credit Underwriting System
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══════════════════════════════════════════════════════════════════════════
-- CREDIT BUREAU REPORTS   (Ref: Phase 5 §3; Phase 17 §2)
-- ═══════════════════════════════════════════════════════════════════════════
-- The raw bureau payload is NOT stored in a column. Bureau reports are
-- Restricted data (Phase 19 §3) and are held as documents in the `kyc` bucket;
-- only the extracted decisioning fields live here.

create table credit_bureau_reports (
  id                  uuid primary key default gen_random_uuid(),
  customer_id         uuid not null references customers (id) on delete cascade,
  application_id      uuid references applications (id) on delete set null,

  bureau              credit_bureau not null,
  report_reference    text,
  requested_at        timestamptz not null default now(),
  report_date         date,

  score               integer check (score is null or score between 300 and 900),
  -- -1 typically signals "no credit history"; kept distinct from null (not pulled).
  score_is_nh         boolean not null default false,

  active_accounts     integer check (active_accounts is null or active_accounts >= 0),
  closed_accounts     integer check (closed_accounts is null or closed_accounts >= 0),
  total_outstanding   numeric(18,2),
  total_emi           numeric(18,2),
  credit_card_limit   numeric(18,2),
  credit_card_utilised numeric(18,2),
  overdue_amount      numeric(18,2),

  worst_dpd_bucket    dpd_bucket,
  has_settled_accounts   boolean not null default false,
  has_written_off_accounts boolean not null default false,
  has_suit_filed      boolean not null default false,
  enquiries_last_6_months integer check (enquiries_last_6_months is null or enquiries_last_6_months >= 0),

  -- Link to the stored PDF (documents table, created in 0012).
  report_document_id  uuid,
  -- Consent under which the pull was made (Ref: Phase 19 §8).
  consent_id          uuid,

  pulled_by           uuid references users (id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),

  constraint bureau_reports_cc_utilisation check (
    credit_card_limit is null or credit_card_utilised is null
    or credit_card_utilised >= 0)
);

create index idx_bureau_reports_customer on credit_bureau_reports (customer_id, requested_at desc);
create index idx_bureau_reports_application on credit_bureau_reports (application_id);
create unique index uq_bureau_reports_reference on credit_bureau_reports (bureau, report_reference)
  where report_reference is not null;

-- ── Deferred FK from 0006 ──────────────────────────────────────────────────
alter table customer_liabilities add constraint fk_customer_liabilities_bureau
  foreign key (bureau_report_id) references credit_bureau_reports (id) on delete set null;

-- ═══════════════════════════════════════════════════════════════════════════
-- INCOME ASSESSMENT   (Ref: Phase 5 §2; income program selection)
-- ═══════════════════════════════════════════════════════════════════════════

create table income_assessments (
  id                  uuid primary key default gen_random_uuid(),
  application_id      uuid not null references applications (id) on delete cascade,
  customer_id         uuid not null references customers (id) on delete restrict,
  income_program_id   uuid not null references income_programs (id) on delete restrict,

  -- Period assessed
  period_from         date,
  period_to           date,

  -- Declared vs. assessed. The gap is itself a credit signal.
  declared_monthly_income numeric(18,2),
  assessed_monthly_income numeric(18,2) not null check (assessed_monthly_income >= 0),
  assessed_annual_income  numeric(18,2),

  -- Programme-specific inputs (sparse by design; which apply depends on the
  -- income program selected).
  gross_salary        numeric(18,2),
  net_salary          numeric(18,2),
  salary_credits_avg  numeric(18,2),
  itr_income          numeric(18,2),
  gst_turnover        numeric(18,2),
  business_turnover   numeric(18,2),
  gross_profit        numeric(18,2),
  net_profit          numeric(18,2),
  net_pat             numeric(18,2),
  depreciation_addback numeric(18,2),
  rental_income       numeric(18,2),
  other_income        numeric(18,2),

  -- Multiplier/haircut applied by policy (e.g. 50% of rental income).
  haircut_percent     numeric(7,4) check (haircut_percent is null or haircut_percent between 0 and 100),

  methodology_notes   text,

  assessed_by         uuid references employees (id) on delete set null,
  assessed_at         timestamptz not null default now(),

  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  created_by          uuid references users (id) on delete set null,
  updated_by          uuid references users (id) on delete set null,

  constraint income_assessments_period check (
    period_from is null or period_to is null or period_to >= period_from)
);

create index idx_income_assessments_app on income_assessments (application_id);
create index idx_income_assessments_customer on income_assessments (customer_id);

-- ═══════════════════════════════════════════════════════════════════════════
-- BANKING ANALYSIS   (Ref: Phase 5 §4 Banking Analysis)
-- ═══════════════════════════════════════════════════════════════════════════

create table banking_analyses (
  id                  uuid primary key default gen_random_uuid(),
  application_id      uuid not null references applications (id) on delete cascade,
  customer_id         uuid not null references customers (id) on delete restrict,

  bank_name           text not null,
  account_number_masked text,
  account_type        text,
  period_from         date not null,
  period_to           date not null,

  average_bank_balance numeric(18,2),
  total_credits       numeric(18,2),
  total_debits        numeric(18,2),
  salary_credits_count integer check (salary_credits_count is null or salary_credits_count >= 0),
  salary_credit_amount numeric(18,2),
  business_credits    numeric(18,2),
  cash_deposits       numeric(18,2),
  minimum_balance     numeric(18,2),

  -- Conduct indicators — each of these can decline a file on its own.
  cheque_returns      integer not null default 0 check (cheque_returns >= 0),
  ecs_returns         integer not null default 0 check (ecs_returns >= 0),
  emi_bounces         integer not null default 0 check (emi_bounces >= 0),
  emi_debits_total    numeric(18,2),

  conduct_notes       text,

  analysed_by         uuid references employees (id) on delete set null,
  analysed_at         timestamptz not null default now(),

  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),

  constraint banking_analyses_period check (period_to >= period_from)
);

create index idx_banking_analyses_app on banking_analyses (application_id);

-- ═══════════════════════════════════════════════════════════════════════════
-- CREDIT ASSESSMENT  (the underwriting decision record)
-- Ref: Phase 5 §6-§13
-- ═══════════════════════════════════════════════════════════════════════════

create table credit_assessments (
  id                  uuid primary key default gen_random_uuid(),
  application_id      uuid not null references applications (id) on delete cascade,

  -- Version: a file re-assessed after a query gets a new row, never an update.
  -- Ref: Phase 5 "Version history of recommendations".
  version             smallint not null default 1 check (version > 0),
  is_current          boolean not null default true,

  bureau_report_id    uuid references credit_bureau_reports (id) on delete set null,
  income_assessment_id uuid references income_assessments (id) on delete set null,

  -- Computed eligibility (Ref: Phase 5 §7 FOIR, §8 LTV)
  total_monthly_income   numeric(18,2),
  existing_monthly_emi   numeric(18,2),
  proposed_emi           numeric(18,2),
  foir_percent           numeric(7,4) check (foir_percent is null or foir_percent >= 0),
  ltv_percent            numeric(7,4) check (ltv_percent is null or ltv_percent >= 0),
  eligible_loan_amount   numeric(18,2),
  eligible_tenure_months integer,

  risk_grade          credit_risk_grade,
  decision            credit_decision,
  decision_notes      text,
  conditions          text,

  assessed_by         uuid references employees (id) on delete set null,
  assessed_at         timestamptz,

  -- Approval per the documented matrix (Phase 5 §13). The authority level is
  -- resolved from the loan amount at approval time and recorded for audit.
  approval_authority_level text,
  approved_by         uuid references employees (id) on delete set null,
  approved_at         timestamptz,
  approval_status     approval_status not null default 'pending',

  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  created_by          uuid references users (id) on delete set null,
  updated_by          uuid references users (id) on delete set null
);

create unique index uq_credit_assessments_version on credit_assessments (application_id, version);
create unique index uq_credit_assessments_current on credit_assessments (application_id) where is_current;
create index idx_credit_assessments_app on credit_assessments (application_id);
create index idx_credit_assessments_grade on credit_assessments (risk_grade) where is_current;

comment on column credit_assessments.approval_authority_level is
  'Ref: Phase 5 §13 Credit Approval Matrix — up to Rs 25L Credit Manager, '
  'Rs 25-75L Senior Credit Manager, Rs 75L-2Cr Head Credit, above Rs 2Cr '
  'Credit Committee. Thresholds are configured in approval_matrix (0015), not '
  'hard-coded.';

-- ═══════════════════════════════════════════════════════════════════════════
-- LENDER RECOMMENDATIONS  (Ref: Phase 5 §10 Lender Recommendation Engine)
-- ═══════════════════════════════════════════════════════════════════════════

create table lender_recommendations (
  id                  uuid primary key default gen_random_uuid(),
  credit_assessment_id uuid not null references credit_assessments (id) on delete cascade,
  application_id      uuid not null references applications (id) on delete cascade,
  lender_id           uuid not null references lenders (id) on delete restrict,
  lender_product_id   uuid references lender_products (id) on delete set null,

  -- eligible | conditional | ineligible
  eligibility         text not null,
  match_score         numeric(5,2) check (match_score is null or match_score between 0 and 100),
  indicative_amount   numeric(18,2),
  indicative_rate     numeric(7,4),
  indicative_tenure_months integer,

  -- Which rules failed, for explainability.
  failed_rule_ids     uuid[] not null default '{}',
  conditions          text,
  rank                smallint,

  is_selected         boolean not null default false,
  selected_by         uuid references employees (id) on delete set null,
  selected_at         timestamptz,

  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),

  constraint lender_recommendations_eligibility check (eligibility in
    ('eligible','conditional','ineligible'))
);

create unique index uq_lender_recommendation on lender_recommendations (credit_assessment_id, lender_id);
create index idx_lender_recommendations_app on lender_recommendations (application_id);
-- At most one selected lender per assessment.
create unique index uq_lender_recommendation_selected
  on lender_recommendations (credit_assessment_id) where is_selected;

-- ═══════════════════════════════════════════════════════════════════════════
-- DEVIATIONS / EXCEPTIONS  (Ref: Phase 14 §Exception Workflow; Phase 5)
-- ═══════════════════════════════════════════════════════════════════════════

create table policy_deviations (
  id                  uuid primary key default gen_random_uuid(),
  application_id      uuid not null references applications (id) on delete cascade,
  credit_assessment_id uuid references credit_assessments (id) on delete set null,

  eligibility_rule_id uuid references eligibility_rules (id) on delete set null,
  reason_id           uuid references reason_codes (id) on delete set null,

  parameter_code      text not null,
  policy_value        text,
  actual_value        text,
  justification       text not null,

  severity            text not null default 'medium',

  requested_by        uuid references employees (id) on delete set null,
  requested_at        timestamptz not null default now(),

  approval_status     approval_status not null default 'pending',
  approved_by         uuid references employees (id) on delete set null,
  approved_at         timestamptz,
  approval_notes      text,

  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),

  constraint policy_deviations_severity check (severity in ('low','medium','high','critical'))
);

create index idx_policy_deviations_app on policy_deviations (application_id);
create index idx_policy_deviations_pending on policy_deviations (approval_status)
  where approval_status = 'pending';

-- ═══════════════════════════════════════════════════════════════════════════
-- FRAUD / RISK WATCHLISTS  (Ref: Phase 5 §Fraud & Risk Controls)
-- ═══════════════════════════════════════════════════════════════════════════

create table watchlists (
  id            uuid primary key default gen_random_uuid(),
  -- pan | aadhaar_hash | mobile | employer | builder | property | pincode | bank_account
  entry_type    text not null,
  -- For Aadhaar the VALUE IS A SALTED HASH, never the number itself.
  entry_value   text not null,
  entry_label   text,
  reason        text not null,
  severity      text not null default 'high',
  -- block = hard stop; flag = warn and require override
  action        text not null default 'flag',

  added_by      uuid references users (id) on delete set null,
  added_at      timestamptz not null default now(),
  expires_at    timestamptz,
  is_active     boolean not null default true,

  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),

  constraint watchlists_entry_type check (entry_type in
    ('pan','aadhaar_hash','mobile','employer','builder','property','pincode','bank_account')),
  constraint watchlists_severity check (severity in ('low','medium','high','critical')),
  constraint watchlists_action check (action in ('flag','block'))
);

create unique index uq_watchlists_entry on watchlists (entry_type, entry_value) where is_active;
create index idx_watchlists_lookup on watchlists (entry_type, entry_value) where is_active;

comment on table watchlists is
  'Ref: Phase 5 Fraud & Risk Controls and Phase 19 §6. Aadhaar entries store a '
  'salted hash only — the platform never persists a full Aadhaar number.';
