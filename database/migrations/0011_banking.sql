-- ═══════════════════════════════════════════════════════════════════════════
-- 0011 — BANKING DESK: LENDER LOGIN, SANCTION, DISBURSEMENT
-- Ref: Phase 7 Banking Department & Lender Relationship Management
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══════════════════════════════════════════════════════════════════════════
-- BANK LOGINS  (submission of a file to a lender)
-- ═══════════════════════════════════════════════════════════════════════════

create table bank_logins (
  id                  uuid primary key default gen_random_uuid(),
  application_id      uuid not null references applications (id) on delete cascade,
  lender_id           uuid not null references lenders (id) on delete restrict,
  lender_product_id   uuid references lender_products (id) on delete set null,

  -- The lender's own reference for the case.
  login_reference     text,
  lender_application_number text,

  logged_in_by        uuid references employees (id) on delete set null,
  logged_in_at        timestamptz,
  lender_rm_contact_id uuid references lender_contacts (id) on delete set null,

  status              bank_login_status not null default 'preparing',

  submitted_amount    numeric(18,2) check (submitted_amount is null or submitted_amount > 0),
  submitted_tenure_months integer,

  -- TAT tracking against the lender's configured SLA.
  target_sanction_at  timestamptz,
  acknowledged_at     timestamptz,
  rejected_at         timestamptz,
  rejection_reason_id uuid references reason_codes (id) on delete set null,
  rejection_notes     text,
  withdrawn_at        timestamptz,
  withdrawal_reason   text,

  notes               text,

  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  created_by          uuid references users (id) on delete set null,
  updated_by          uuid references users (id) on delete set null,
  deleted_at          timestamptz
);

-- A file may be logged with several lenders, but only once per lender.
create unique index uq_bank_logins_app_lender on bank_logins (application_id, lender_id)
  where deleted_at is null;
create unique index uq_bank_logins_reference on bank_logins (lender_id, login_reference)
  where login_reference is not null and deleted_at is null;
create index idx_bank_logins_app     on bank_logins (application_id) where deleted_at is null;
create index idx_bank_logins_lender  on bank_logins (lender_id) where deleted_at is null;
create index idx_bank_logins_status  on bank_logins (status) where deleted_at is null;
create index idx_bank_logins_tat     on bank_logins (target_sanction_at)
  where deleted_at is null and status not in ('sanctioned','rejected','withdrawn','expired');

-- Lender-side stage transitions (Ref: Phase 7 §Bank Processing Stages).
create table bank_login_stage_history (
  id              uuid primary key default gen_random_uuid(),
  bank_login_id   uuid not null references bank_logins (id) on delete cascade,
  from_status     bank_login_status,
  to_status       bank_login_status not null,
  changed_by      uuid references users (id) on delete set null,
  remarks         text,
  occurred_at     timestamptz not null default now(),
  duration_seconds integer check (duration_seconds is null or duration_seconds >= 0)
);

create index idx_bank_login_history on bank_login_stage_history (bank_login_id, occurred_at desc);

-- ═══════════════════════════════════════════════════════════════════════════
-- SANCTIONS  (Ref: Phase 7 §Sanction Process)
-- ═══════════════════════════════════════════════════════════════════════════

create table sanctions (
  id                  uuid primary key default gen_random_uuid(),
  application_id      uuid not null references applications (id) on delete cascade,
  bank_login_id       uuid not null references bank_logins (id) on delete cascade,
  lender_id           uuid not null references lenders (id) on delete restrict,

  sanction_reference  text,
  sanctioned_amount   numeric(18,2) not null check (sanctioned_amount > 0),
  sanctioned_tenure_months integer not null check (sanctioned_tenure_months > 0),
  interest_rate       numeric(7,4) not null,
  -- fixed | floating | hybrid
  rate_type           text,
  emi_amount          numeric(18,2),

  processing_fee      numeric(18,2),
  insurance_premium   numeric(18,2),
  other_charges       numeric(18,2),

  sanctioned_on       date not null,
  valid_until         date,

  -- Customer acceptance (Ref: Phase 7 — Customer Acceptance step)
  accepted_by_customer boolean not null default false,
  accepted_at         timestamptz,

  sanction_letter_document_id uuid,      -- FK added in 0012

  -- Ref: Phase 7 "Sanction expiry alerts"
  is_expired          boolean not null default false,

  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  created_by          uuid references users (id) on delete set null,
  updated_by          uuid references users (id) on delete set null,
  deleted_at          timestamptz,

  constraint sanctions_rate_type check (rate_type is null or rate_type in ('fixed','floating','hybrid')),
  constraint sanctions_validity check (valid_until is null or valid_until >= sanctioned_on),
  constraint sanctions_acceptance check (accepted_by_customer = false or accepted_at is not null)
);

create unique index uq_sanctions_bank_login on sanctions (bank_login_id) where deleted_at is null;
create index idx_sanctions_app on sanctions (application_id) where deleted_at is null;
create index idx_sanctions_expiry on sanctions (valid_until)
  where deleted_at is null and not is_expired and valid_until is not null;

-- Conditions attached to a sanction that must be cleared before disbursement.
create table sanction_conditions (
  id            uuid primary key default gen_random_uuid(),
  sanction_id   uuid not null references sanctions (id) on delete cascade,
  reason_id     uuid references reason_codes (id) on delete set null,
  description   text not null,
  -- pre_disbursement | post_disbursement
  timing        text not null default 'pre_disbursement',
  is_satisfied  boolean not null default false,
  satisfied_at  timestamptz,
  satisfied_by  uuid references users (id) on delete set null,
  evidence_document_id uuid,      -- FK added in 0012
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),

  constraint sanction_conditions_timing check (timing in ('pre_disbursement','post_disbursement')),
  constraint sanction_conditions_satisfied check (is_satisfied = false or satisfied_at is not null)
);

create index idx_sanction_conditions_sanction on sanction_conditions (sanction_id);
create index idx_sanction_conditions_open on sanction_conditions (sanction_id) where not is_satisfied;

-- ═══════════════════════════════════════════════════════════════════════════
-- DISBURSEMENTS  (Ref: Phase 7 §Disbursement Process)
-- ═══════════════════════════════════════════════════════════════════════════
-- Modelled as many-per-sanction: construction and builder cases disburse in
-- tranches, and Phase 14 explicitly recognises "Partially Disbursed".

create table disbursements (
  id                  uuid primary key default gen_random_uuid(),
  application_id      uuid not null references applications (id) on delete cascade,
  sanction_id         uuid not null references sanctions (id) on delete restrict,
  lender_id           uuid not null references lenders (id) on delete restrict,

  disbursement_type   disbursement_type not null default 'full',
  tranche_number      smallint not null default 1 check (tranche_number > 0),

  amount              numeric(18,2) not null check (amount > 0),
  disbursed_on        date not null,
  utr_reference       text,

  -- Where the money went
  beneficiary_name    text,
  beneficiary_account_masked text,
  beneficiary_ifsc    text,

  -- Pre-disbursement compliance (Ref: Phase 7)
  mortgage_created    boolean not null default false,
  mortgage_type       text,          -- registered | equitable | modt
  insurance_taken     boolean not null default false,
  nach_registered     boolean not null default false,
  original_documents_collected boolean not null default false,

  advice_document_id  uuid,          -- FK added in 0012

  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  created_by          uuid references users (id) on delete set null,
  updated_by          uuid references users (id) on delete set null,
  deleted_at          timestamptz,

  constraint disbursements_mortgage_type check (
    mortgage_type is null or mortgage_type in ('registered','equitable','modt'))
);

create unique index uq_disbursements_tranche on disbursements (sanction_id, tranche_number)
  where deleted_at is null;
create unique index uq_disbursements_utr on disbursements (lender_id, utr_reference)
  where utr_reference is not null and deleted_at is null;
create index idx_disbursements_app on disbursements (application_id) where deleted_at is null;
create index idx_disbursements_date on disbursements (disbursed_on desc) where deleted_at is null;
create index idx_disbursements_lender on disbursements (lender_id) where deleted_at is null;

comment on table disbursements is
  'Many rows per sanction — tranche disbursement is normal for construction '
  'and builder finance. applications.disbursed_amount is maintained as the sum '
  'of these rows by trigger (0019), never written directly.';

-- ═══════════════════════════════════════════════════════════════════════════
-- LENDER PERFORMANCE SNAPSHOTS  (Ref: Phase 7 §Lender Performance Metrics)
-- ═══════════════════════════════════════════════════════════════════════════

create table lender_performance_snapshots (
  id                    uuid primary key default gen_random_uuid(),
  lender_id             uuid not null references lenders (id) on delete cascade,
  product_id            uuid references products (id) on delete cascade,
  period_start          date not null,
  period_end            date not null,

  logins_submitted      integer not null default 0,
  logins_accepted       integer not null default 0,
  sanctioned_count      integer not null default 0,
  disbursed_count       integer not null default 0,
  rejected_count        integer not null default 0,

  sanctioned_amount     numeric(18,2) not null default 0,
  disbursed_amount      numeric(18,2) not null default 0,

  login_acceptance_rate numeric(7,4),
  sanction_ratio        numeric(7,4),
  disbursement_ratio    numeric(7,4),
  avg_login_to_sanction_days numeric(8,2),
  avg_sanction_to_disbursement_days numeric(8,2),
  avg_queries_per_file  numeric(8,2),
  avg_payout_days       numeric(8,2),

  computed_at           timestamptz not null default now(),

  constraint lender_perf_period check (period_end >= period_start)
);

create unique index uq_lender_perf on lender_performance_snapshots (
  lender_id,
  coalesce(product_id, '00000000-0000-0000-0000-000000000000'::uuid),
  period_start, period_end
);
create index idx_lender_perf_period on lender_performance_snapshots (period_start, period_end);
