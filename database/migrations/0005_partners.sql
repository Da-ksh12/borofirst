-- ═══════════════════════════════════════════════════════════════════════════
-- 0005 — PARTNER MANAGEMENT (PMS)
-- Ref: Phase 12 Partner Management System; "required information 2" §1
-- ═══════════════════════════════════════════════════════════════════════════

-- Partner categories are configurable (Master DSA, Branch DSA, Connector,
-- Referral, Builder, Property Dealer, Corporate, Channel, Professional,
-- Insurance/POSP...). Not an enum — Phase 12 expects new categories over time.
create table partner_categories (
  id                    uuid primary key default gen_random_uuid(),
  code                  text not null unique,
  name                  text not null,
  description           text,
  -- Category groupings from Phase 12.
  category_group        text not null,
  -- Whether partners in this category may recruit sub-partners beneath them
  -- (Master DSA -> Branch DSA). Ref: Phase 12 partner hierarchy.
  allows_sub_partners   boolean not null default false,
  requires_gst          boolean not null default false,
  requires_agreement    boolean not null default true,
  sort_order            integer not null default 0,
  is_active             boolean not null default true,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),

  constraint partner_categories_group check (category_group in
    ('corporate','dsa','channel','professional','real_estate','referral','insurance'))
);

-- ═══════════════════════════════════════════════════════════════════════════
-- PARTNERS
-- ═══════════════════════════════════════════════════════════════════════════

create table partners (
  id                  uuid primary key default gen_random_uuid(),
  -- Every partner has a login. Null only for legacy/offline partners pending
  -- portal activation.
  user_id             uuid unique references users (id) on delete restrict,
  company_id          uuid not null references companies (id) on delete restrict,
  category_id         uuid not null references partner_categories (id) on delete restrict,

  partner_code        text not null,

  -- Ref: Phase 12 partner hierarchy — Master DSA supervises Branch DSAs.
  parent_partner_id   uuid references partners (id) on delete set null,

  -- Ownership inside Borofirst
  relationship_manager_id uuid references employees (id) on delete set null,
  org_unit_id         uuid references org_units (id) on delete set null,

  -- Identity
  full_name           text not null,
  business_name       text,
  constitution_id     uuid references constitutions (id) on delete set null,
  phone               text not null,
  alternate_phone     text,
  email               text,

  -- Statutory identifiers.
  -- NOTE: PAN is stored here because it is the partner's invoicing identity
  -- and is required on every commission invoice. Aadhaar is NOT stored — only
  -- its verification outcome, in partner_kyc.
  pan                 text,
  gstin               text,

  -- Address
  address_line1       text,
  address_line2       text,
  city_id             uuid references cities (id) on delete set null,
  district_id         uuid references districts (id) on delete set null,
  state_id            uuid references states (id) on delete set null,
  pincode             char(6),

  -- Business profile (Ref: Phase 12 Business Information)
  business_vintage_months integer check (business_vintage_months is null or business_vintage_months >= 0),
  employee_count      integer check (employee_count is null or employee_count >= 0),
  annual_business_volume numeric(18,2),

  -- Status & tiering
  status              partner_status not null default 'prospect',
  tier                partner_tier not null default 'bronze',
  onboarded_on        date,
  activated_on        date,
  suspended_on        date,
  suspension_reason   text,
  blacklisted_on      date,
  blacklist_reason    text,

  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  created_by          uuid references users (id) on delete set null,
  updated_by          uuid references users (id) on delete set null,
  deleted_at          timestamptz,

  constraint partners_no_self_parent check (parent_partner_id is null or parent_partner_id <> id),
  constraint partners_pan_format   check (pan   is null or pan   ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
  constraint partners_gstin_format check (gstin is null or gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]{3}$'),
  constraint partners_phone_format check (phone ~ '^[6-9][0-9]{9}$'),
  constraint partners_pincode_format check (pincode is null or pincode ~ '^[1-9][0-9]{5}$'),
  constraint partners_blacklist_reason check (blacklisted_on is null or blacklist_reason is not null)
);

create unique index uq_partners_code  on partners (company_id, partner_code) where deleted_at is null;
create unique index uq_partners_pan   on partners (pan)   where deleted_at is null and pan is not null;
create unique index uq_partners_phone on partners (phone) where deleted_at is null;
create index idx_partners_category on partners (category_id) where deleted_at is null;
create index idx_partners_status   on partners (status)      where deleted_at is null;
create index idx_partners_parent   on partners (parent_partner_id) where deleted_at is null;
create index idx_partners_rm       on partners (relationship_manager_id) where deleted_at is null;
create index idx_partners_name_trgm on partners using gin (full_name gin_trgm_ops);

comment on column partners.pan is
  'Unique across active partners — prevents the same person being onboarded '
  'twice under different codes. Ref: Phase 19 fraud controls, duplicate PAN.';

-- Closure over the Master DSA -> Branch DSA tree, for override commission and
-- RLS ("a Master DSA sees its sub-partners' cases"). Maintained by trigger.
create table partner_hierarchy_closure (
  ancestor_id   uuid not null references partners (id) on delete cascade,
  descendant_id uuid not null references partners (id) on delete cascade,
  depth         integer not null check (depth >= 0),
  primary key (ancestor_id, descendant_id)
);

create index idx_partner_closure_descendant on partner_hierarchy_closure (descendant_id);

-- ═══════════════════════════════════════════════════════════════════════════
-- PARTNER KYC   (Ref: Phase 12 Partner KYC Workflow)
-- ═══════════════════════════════════════════════════════════════════════════

create table partner_kyc (
  id                  uuid primary key default gen_random_uuid(),
  partner_id          uuid not null references partners (id) on delete cascade,

  status              kyc_status not null default 'not_started',

  -- Per-check outcomes. The identifiers themselves are deliberately NOT
  -- duplicated here; only masked fragments and the verification result.
  pan_status          verification_status not null default 'pending',
  pan_verified_at     timestamptz,
  pan_name_match      boolean,

  aadhaar_status      verification_status not null default 'pending',
  aadhaar_verified_at timestamptz,
  aadhaar_last4       char(4),
  aadhaar_reference   text,       -- provider reference, not the Aadhaar number

  gst_status          verification_status not null default 'pending',
  gst_verified_at     timestamptz,

  bank_status         verification_status not null default 'pending',
  bank_verified_at    timestamptz,
  penny_drop_reference text,

  reviewed_by         uuid references employees (id) on delete set null,
  reviewed_at         timestamptz,
  approved_by         uuid references employees (id) on delete set null,
  approved_at         timestamptz,
  rejection_reason_id uuid references reason_codes (id) on delete set null,
  rejection_notes     text,

  -- Ref: Phase 12 compliance — periodic KYC renewal.
  valid_until         date,

  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  created_by          uuid references users (id) on delete set null,
  updated_by          uuid references users (id) on delete set null,

  constraint partner_kyc_aadhaar_last4 check (aadhaar_last4 is null or aadhaar_last4 ~ '^[0-9]{4}$'),
  constraint partner_kyc_rejection check (
    status <> 'rejected' or rejection_reason_id is not null)
);

create unique index uq_partner_kyc_partner on partner_kyc (partner_id);
create index idx_partner_kyc_status on partner_kyc (status);
create index idx_partner_kyc_expiry on partner_kyc (valid_until) where valid_until is not null;

-- ═══════════════════════════════════════════════════════════════════════════
-- PARTNER BANK ACCOUNTS   (payout destinations)
-- ═══════════════════════════════════════════════════════════════════════════

create table partner_bank_accounts (
  id                  uuid primary key default gen_random_uuid(),
  partner_id          uuid not null references partners (id) on delete cascade,

  account_holder_name text not null,
  bank_name           text not null,
  branch_name         text,
  -- Ref: Phase 19 §4 — bank account number is Restricted data. Stored here
  -- because payouts require it; access is restricted by RLS to Finance.
  account_number      text not null,
  ifsc_code           text not null,
  account_type        text,           -- savings | current
  upi_id              text,

  is_verified         boolean not null default false,
  verified_at         timestamptz,
  verification_reference text,        -- penny-drop reference

  is_primary          boolean not null default false,
  is_active           boolean not null default true,

  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  created_by          uuid references users (id) on delete set null,
  updated_by          uuid references users (id) on delete set null,
  deleted_at          timestamptz,

  constraint partner_bank_ifsc_format check (ifsc_code ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
  constraint partner_bank_account_type check (account_type is null or account_type in ('savings','current'))
);

-- Exactly one primary account per partner.
create unique index uq_partner_bank_primary on partner_bank_accounts (partner_id)
  where is_primary and deleted_at is null;
create index idx_partner_bank_partner on partner_bank_accounts (partner_id) where deleted_at is null;

-- ═══════════════════════════════════════════════════════════════════════════
-- PARTNER AGREEMENTS   (Ref: Phase 12 §Partner Agreement)
-- ═══════════════════════════════════════════════════════════════════════════

create table partner_agreements (
  id                uuid primary key default gen_random_uuid(),
  partner_id        uuid not null references partners (id) on delete cascade,
  -- dsa | referral | nda | code_of_conduct | commission_terms
  -- | data_privacy | compliance_declaration
  agreement_type    text not null,
  version           text not null default '1.0',

  signed_on         date,
  effective_from    date not null,
  valid_until       date,

  -- e-Sign (Ref: Phase 17 §6)
  esign_provider    text,
  esign_reference   text,
  esign_completed_at timestamptz,

  document_id       uuid,        -- FK added in 0012 (documents)

  status            approval_status not null default 'pending',
  approved_by       uuid references employees (id) on delete set null,
  approved_at       timestamptz,

  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  created_by        uuid references users (id) on delete set null,
  updated_by        uuid references users (id) on delete set null,
  deleted_at        timestamptz,

  constraint partner_agreements_type check (agreement_type in
    ('dsa','referral','nda','code_of_conduct','commission_terms',
     'data_privacy','compliance_declaration')),
  constraint partner_agreements_period check (valid_until is null or valid_until >= effective_from)
);

create index idx_partner_agreements_partner on partner_agreements (partner_id) where deleted_at is null;
create index idx_partner_agreements_expiry  on partner_agreements (valid_until)
  where deleted_at is null and valid_until is not null;

-- ═══════════════════════════════════════════════════════════════════════════
-- PARTNER PRODUCT MAPPING   (Ref: Phase 12 §Partner Product Mapping)
-- ═══════════════════════════════════════════════════════════════════════════

create table partner_product_mappings (
  id            uuid primary key default gen_random_uuid(),
  partner_id    uuid not null references partners (id) on delete cascade,
  product_id    uuid not null references products (id) on delete cascade,
  -- Optional restriction to specific lenders for this partner+product.
  lender_id     uuid references lenders (id) on delete cascade,
  is_allowed    boolean not null default true,
  effective_from date not null default current_date,
  effective_to  date,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  created_by    uuid references users (id) on delete set null,

  constraint partner_product_period check (effective_to is null or effective_to >= effective_from)
);

create unique index uq_partner_product_mapping on partner_product_mappings (
  partner_id, product_id,
  coalesce(lender_id, '00000000-0000-0000-0000-000000000000'::uuid),
  effective_from
);
create index idx_partner_product_partner on partner_product_mappings (partner_id);

-- ═══════════════════════════════════════════════════════════════════════════
-- PARTNER TRAINING & CERTIFICATION   (Ref: Phase 12 §Training & Certification)
-- ═══════════════════════════════════════════════════════════════════════════

create table partner_certifications (
  id              uuid primary key default gen_random_uuid(),
  partner_id      uuid not null references partners (id) on delete cascade,
  -- Optional: certification gating a specific product.
  product_id      uuid references products (id) on delete set null,
  name            text not null,
  completed_on    date,
  score           numeric(5,2),
  valid_until     date,
  certificate_document_id uuid,      -- FK added in 0012
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index idx_partner_certifications_partner on partner_certifications (partner_id);

-- ═══════════════════════════════════════════════════════════════════════════
-- PARTNER PERFORMANCE SNAPSHOTS
-- Ref: Phase 12 §Partner Performance Scorecard
-- ═══════════════════════════════════════════════════════════════════════════
-- Pre-aggregated per period so partner dashboards and tier recalculation do
-- not scan the full application table. Rebuilt by a scheduled job.

create table partner_performance_snapshots (
  id                  uuid primary key default gen_random_uuid(),
  partner_id          uuid not null references partners (id) on delete cascade,
  period_start        date not null,
  period_end          date not null,

  leads_submitted     integer not null default 0,
  leads_qualified     integer not null default 0,
  applications_logged integer not null default 0,
  applications_sanctioned integer not null default 0,
  applications_disbursed  integer not null default 0,
  applications_rejected   integer not null default 0,

  disbursed_amount    numeric(18,2) not null default 0,
  commission_earned   numeric(18,2) not null default 0,
  commission_paid     numeric(18,2) not null default 0,

  conversion_ratio    numeric(7,4),
  document_quality_score numeric(5,2),
  tat_compliance_percent numeric(7,4),
  csat_score          numeric(5,2),

  computed_at         timestamptz not null default now(),

  constraint partner_perf_period check (period_end >= period_start)
);

create unique index uq_partner_perf on partner_performance_snapshots (partner_id, period_start, period_end);
create index idx_partner_perf_period on partner_performance_snapshots (period_start, period_end);
