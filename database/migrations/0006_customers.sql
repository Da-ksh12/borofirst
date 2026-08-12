-- ═══════════════════════════════════════════════════════════════════════════
-- 0006 — CUSTOMER MANAGEMENT (CMS)
-- Ref: Phase 13 Customer Management System; Phase 5 §1 Customer Profiling
-- ═══════════════════════════════════════════════════════════════════════════
-- Design intent: "Single Customer View" (Phase 13 Enterprise Features). One
-- customer row is the master record; a customer may hold many applications
-- over many years. Lead data is NOT duplicated onto the customer.
-- ═══════════════════════════════════════════════════════════════════════════

create table customers (
  id                  uuid primary key default gen_random_uuid(),
  company_id          uuid not null references companies (id) on delete restrict,
  -- Present once the customer activates the portal; null for offline customers.
  user_id             uuid unique references users (id) on delete set null,

  customer_code       text not null,

  -- Identity
  first_name          text not null,
  middle_name         text,
  last_name           text,
  date_of_birth       date,
  gender              gender_type,
  marital_status      marital_status_type,
  father_or_spouse_name text,
  dependents_count    smallint check (dependents_count is null or dependents_count >= 0),

  -- Contact
  phone               text not null,
  alternate_phone     text,
  email               text,
  preferred_language  text default 'en',

  -- Statutory identifiers.
  -- PAN is stored (required on every loan application and bureau pull).
  -- Aadhaar is NOT stored in full anywhere in this schema — only the last four
  -- digits plus a provider reference, held in customer_kyc.
  -- Ref: Phase 19 §3/§4 — Aadhaar is Restricted data.
  pan                 text,

  -- Classification
  category            customer_category,
  occupation_id       uuid references occupations (id) on delete set null,
  constitution_id     uuid references constitutions (id) on delete set null,
  industry_id         uuid references industries (id) on delete set null,

  -- Ownership
  relationship_manager_id uuid references employees (id) on delete set null,
  org_unit_id         uuid references org_units (id) on delete set null,
  -- The partner who originally introduced this customer, if any. Retained for
  -- attribution even after the relationship moves in-house.
  source_partner_id   uuid references partners (id) on delete set null,

  -- Ref: Phase 13 — customer lifecycle
  is_vip              boolean not null default false,
  kyc_status          kyc_status not null default 'not_started',

  -- Ref: Phase 19 fraud controls
  is_blacklisted      boolean not null default false,
  blacklist_reason    text,
  blacklisted_at      timestamptz,

  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  created_by          uuid references users (id) on delete set null,
  updated_by          uuid references users (id) on delete set null,
  deleted_at          timestamptz,

  constraint customers_phone_format check (phone ~ '^[6-9][0-9]{9}$'),
  constraint customers_pan_format   check (pan is null or pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
  constraint customers_email_format check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  constraint customers_dob_sane     check (date_of_birth is null or
                                           date_of_birth between '1900-01-01' and current_date),
  constraint customers_blacklist    check (is_blacklisted = false or blacklist_reason is not null)
);

-- Ref: Phase 19 fraud controls — duplicate PAN / mobile detection.
-- PAN is unique across live customers; mobile is NOT (family members legitimately
-- share a number), so mobile duplication is surfaced as a warning, not blocked.
create unique index uq_customers_pan  on customers (pan) where deleted_at is null and pan is not null;
create unique index uq_customers_code on customers (company_id, customer_code) where deleted_at is null;
create index idx_customers_phone      on customers (phone) where deleted_at is null;
create index idx_customers_rm         on customers (relationship_manager_id) where deleted_at is null;
create index idx_customers_org_unit   on customers (org_unit_id) where deleted_at is null;
create index idx_customers_partner    on customers (source_partner_id) where deleted_at is null;
create index idx_customers_kyc_status on customers (kyc_status) where deleted_at is null;
create index idx_customers_name_trgm  on customers using gin (
  (coalesce(first_name,'') || ' ' || coalesce(last_name,'')) gin_trgm_ops);

comment on index uq_customers_pan is
  'Enforces the documented duplicate-PAN fraud control (Phase 19 §6). Partial '
  'so a soft-deleted record does not permanently block the PAN.';

-- ═══════════════════════════════════════════════════════════════════════════
-- ADDRESSES   (Ref: Phase 13 §Address Information)
-- ═══════════════════════════════════════════════════════════════════════════

create table customer_addresses (
  id              uuid primary key default gen_random_uuid(),
  customer_id     uuid not null references customers (id) on delete cascade,
  -- current | permanent | office | property | mailing
  address_type    text not null,

  line1           text not null,
  line2           text,
  landmark        text,
  area            text,
  city_id         uuid references cities (id) on delete set null,
  district_id     uuid references districts (id) on delete set null,
  state_id        uuid references states (id) on delete set null,
  pincode         char(6),

  -- Residence stability materially affects eligibility (Phase 5).
  residing_since  date,
  ownership       text,      -- owned | rented | parental | company_provided | leased

  is_verified     boolean not null default false,
  verified_at     timestamptz,
  verified_by     uuid references employees (id) on delete set null,

  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  created_by      uuid references users (id) on delete set null,
  updated_by      uuid references users (id) on delete set null,
  deleted_at      timestamptz,

  constraint customer_addresses_type check (address_type in
    ('current','permanent','office','property','mailing')),
  constraint customer_addresses_ownership check (ownership is null or ownership in
    ('owned','rented','parental','company_provided','leased')),
  constraint customer_addresses_pincode check (pincode is null or pincode ~ '^[1-9][0-9]{5}$')
);

create index idx_customer_addresses_customer on customer_addresses (customer_id) where deleted_at is null;
-- One live address of each type per customer.
create unique index uq_customer_address_type on customer_addresses (customer_id, address_type)
  where deleted_at is null;

-- ═══════════════════════════════════════════════════════════════════════════
-- EMPLOYMENT / BUSINESS PROFILE
-- Ref: Phase 5 §1 Employment Profile; Phase 13 §Employment/Business Profile
-- ═══════════════════════════════════════════════════════════════════════════

create table customer_employments (
  id                    uuid primary key default gen_random_uuid(),
  customer_id           uuid not null references customers (id) on delete cascade,

  -- salaried | self_employed_professional | self_employed_business | pensioner
  profile_type          text not null,
  is_current            boolean not null default true,

  -- Salaried
  employer_name         text,
  employer_category     text,     -- government | psu | mnc | listed | private_ltd | partnership | proprietorship | trust
  designation           text,
  department            text,
  date_of_joining       date,
  total_experience_months  integer check (total_experience_months is null or total_experience_months >= 0),
  current_experience_months integer check (current_experience_months is null or current_experience_months >= 0),

  -- Self-employed
  business_name         text,
  constitution_id       uuid references constitutions (id) on delete set null,
  industry_id           uuid references industries (id) on delete set null,
  nature_of_business    text,
  business_vintage_months integer check (business_vintage_months is null or business_vintage_months >= 0),
  annual_turnover       numeric(18,2),
  office_ownership      text,
  gstin                 text,
  udyam_number          text,

  -- Income (declared; assessed values live in income_assessments)
  gross_monthly_income  numeric(18,2),
  net_monthly_income    numeric(18,2),

  is_verified           boolean not null default false,
  verified_at           timestamptz,
  verified_by           uuid references employees (id) on delete set null,

  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  created_by            uuid references users (id) on delete set null,
  updated_by            uuid references users (id) on delete set null,
  deleted_at            timestamptz,

  constraint customer_employments_profile_type check (profile_type in
    ('salaried','self_employed_professional','self_employed_business','pensioner')),
  constraint customer_employments_gstin check (
    gstin is null or gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]{3}$'),
  constraint customer_employments_income check (
    gross_monthly_income is null or net_monthly_income is null
    or net_monthly_income <= gross_monthly_income)
);

create index idx_customer_employments_customer on customer_employments (customer_id) where deleted_at is null;
create unique index uq_customer_employment_current on customer_employments (customer_id)
  where is_current and deleted_at is null;

-- ═══════════════════════════════════════════════════════════════════════════
-- CUSTOMER KYC   (Ref: Phase 13 §Customer KYC Workflow; Phase 17 §1)
-- ═══════════════════════════════════════════════════════════════════════════

create table customer_kyc (
  id                  uuid primary key default gen_random_uuid(),
  customer_id         uuid not null references customers (id) on delete cascade,

  status              kyc_status not null default 'not_started',
  -- Ref: Phase 17 — CKYC identifier once retrieved.
  ckyc_number         text,

  pan_status          verification_status not null default 'pending',
  pan_verified_at     timestamptz,
  pan_name_match      boolean,
  pan_dob_match       boolean,

  aadhaar_status      verification_status not null default 'pending',
  aadhaar_verified_at timestamptz,
  aadhaar_last4       char(4),
  aadhaar_reference   text,        -- provider transaction reference ONLY
  aadhaar_consent_id  uuid,        -- FK added in 0017 (consents)

  address_status      verification_status not null default 'pending',
  address_verified_at timestamptz,

  photo_status        verification_status not null default 'pending',
  liveness_passed     boolean,
  face_match_score    numeric(5,2) check (face_match_score is null or face_match_score between 0 and 100),

  reviewed_by         uuid references employees (id) on delete set null,
  reviewed_at         timestamptz,
  approved_by         uuid references employees (id) on delete set null,
  approved_at         timestamptz,
  rejection_reason_id uuid references reason_codes (id) on delete set null,
  rejection_notes     text,

  valid_until         date,

  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  created_by          uuid references users (id) on delete set null,
  updated_by          uuid references users (id) on delete set null,

  constraint customer_kyc_aadhaar_last4 check (aadhaar_last4 is null or aadhaar_last4 ~ '^[0-9]{4}$'),
  constraint customer_kyc_rejection check (status <> 'rejected' or rejection_reason_id is not null)
);

create unique index uq_customer_kyc on customer_kyc (customer_id);
create index idx_customer_kyc_status on customer_kyc (status);
create unique index uq_customer_kyc_ckyc on customer_kyc (ckyc_number) where ckyc_number is not null;

comment on table customer_kyc is
  'Verification OUTCOMES only. The full Aadhaar number is never persisted — '
  'Ref: Phase 19 §4 Sensitive Data Handling. aadhaar_reference is the KYC '
  'provider''s transaction id, which is not itself an identity document.';

-- ═══════════════════════════════════════════════════════════════════════════
-- EXISTING LIABILITIES   (Ref: Phase 5 §5 Existing Liability Assessment)
-- ═══════════════════════════════════════════════════════════════════════════
-- Held at customer level (not application level) because the same obligations
-- apply across every concurrent application; FOIR must not be computed twice.

create table customer_liabilities (
  id                  uuid primary key default gen_random_uuid(),
  customer_id         uuid not null references customers (id) on delete cascade,

  -- Where this record came from: bureau pull or customer declaration.
  source              text not null default 'declared',
  bureau_report_id    uuid,        -- FK added in 0009

  loan_type           text not null,   -- home_loan | lap | personal_loan | business_loan | vehicle | credit_card | gold | consumer
  lender_name         text,
  account_number_masked text,

  sanctioned_amount   numeric(18,2),
  outstanding_amount  numeric(18,2),
  emi_amount          numeric(18,2),
  remaining_tenure_months integer,

  is_closed           boolean not null default false,
  closed_on           date,
  will_be_foreclosed  boolean not null default false,

  -- Ref: Phase 5 §3 DPD Analysis
  worst_dpd_bucket    dpd_bucket,
  is_settled          boolean not null default false,
  is_written_off      boolean not null default false,
  is_suit_filed       boolean not null default false,

  -- Whether this EMI counts toward FOIR (a loan being foreclosed does not).
  include_in_foir     boolean not null default true,

  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  created_by          uuid references users (id) on delete set null,
  updated_by          uuid references users (id) on delete set null,
  deleted_at          timestamptz,

  constraint customer_liabilities_source check (source in ('declared','bureau','bank_statement')),
  constraint customer_liabilities_closed check (is_closed = false or closed_on is not null)
);

create index idx_customer_liabilities_customer on customer_liabilities (customer_id) where deleted_at is null;
create index idx_customer_liabilities_foir on customer_liabilities (customer_id)
  where include_in_foir and not is_closed and deleted_at is null;

-- ═══════════════════════════════════════════════════════════════════════════
-- CUSTOMER RELATIONSHIPS  (co-applicant / guarantor)
-- Ref: Phase 5 §1 — Applicant, Co-Applicant, Guarantor
-- ═══════════════════════════════════════════════════════════════════════════
-- A co-applicant is itself a customer record, so its income, KYC and
-- liabilities reuse the same tables rather than being duplicated.

create table customer_relations (
  id                  uuid primary key default gen_random_uuid(),
  customer_id         uuid not null references customers (id) on delete cascade,
  related_customer_id uuid not null references customers (id) on delete cascade,
  -- spouse | father | mother | son | daughter | sibling | business_partner | other
  relationship        text not null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),

  constraint customer_relations_not_self check (customer_id <> related_customer_id)
);

create unique index uq_customer_relations on customer_relations (customer_id, related_customer_id);
create index idx_customer_relations_related on customer_relations (related_customer_id);
