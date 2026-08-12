-- ═══════════════════════════════════════════════════════════════════════════
-- 0003 — GEOGRAPHY & BUSINESS MASTERS
-- Ref: Phase 3 Master Setup; Phase 20 §10 Master Data Management
-- ═══════════════════════════════════════════════════════════════════════════
-- Every table here is administrator-maintained reference data. None of these
-- are enums, precisely because Phase 20 requires them to change without a
-- deployment.
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══════════════════════════════════════════════════════════════════════════
-- GEOGRAPHY
-- ═══════════════════════════════════════════════════════════════════════════

create table states (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique,          -- e.g. 'MH', 'UP'
  name        text not null,
  gst_state_code char(2),                    -- first 2 digits of GSTIN
  region      text,                          -- North | South | East | West | Central | North-East
  is_union_territory boolean not null default false,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create unique index uq_states_name on states (lower(name));

create table districts (
  id          uuid primary key default gen_random_uuid(),
  state_id    uuid not null references states (id) on delete restrict,
  code        text,
  name        text not null,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create unique index uq_districts_state_name on districts (state_id, lower(name));
create index idx_districts_state on districts (state_id);

create table cities (
  id           uuid primary key default gen_random_uuid(),
  district_id  uuid not null references districts (id) on delete restrict,
  name         text not null,
  -- Lender pricing and LTV frequently vary by city tier.
  tier         smallint check (tier between 1 and 4),
  is_active    boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create unique index uq_cities_district_name on cities (district_id, lower(name));
create index idx_cities_district on cities (district_id);

create table pincodes (
  id          uuid primary key default gen_random_uuid(),
  pincode     char(6) not null,
  city_id     uuid not null references cities (id) on delete restrict,
  area_name   text,
  -- Ref: Phase 5 fraud controls — "High-risk PIN code alerts"
  is_serviceable boolean not null default true,
  is_high_risk   boolean not null default false,
  high_risk_reason text,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),

  constraint pincodes_format check (pincode ~ '^[1-9][0-9]{5}$')
);

create index idx_pincodes_code on pincodes (pincode);
create unique index uq_pincodes_code_area on pincodes (pincode, coalesce(area_name, ''));
create index idx_pincodes_city on pincodes (city_id);

-- ── Deferred geography FKs on org_units (declared in 0002) ────────────────
alter table org_units
  add constraint fk_org_units_state    foreign key (state_id)    references states (id)    on delete set null,
  add constraint fk_org_units_district foreign key (district_id) references districts (id) on delete set null,
  add constraint fk_org_units_city     foreign key (city_id)     references cities (id)    on delete set null;

-- ═══════════════════════════════════════════════════════════════════════════
-- CUSTOMER / BUSINESS CLASSIFICATION MASTERS
-- ═══════════════════════════════════════════════════════════════════════════

-- Ref: Phase 3 §B Constitution Master
create table constitutions (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique,
  name        text not null,
  -- Whether this constitution requires business documents (MOA/AOA/deed).
  is_entity   boolean not null default false,
  sort_order  integer not null default 0,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

comment on table constitutions is
  'Individual, Proprietorship, Partnership, LLP, Pvt Ltd, Public Ltd, HUF, '
  'Trust, Society, Club. Ref: Phase 3 Master Setup.';

-- Ref: Phase 3 §B Occupation Master
create table occupations (
  id                 uuid primary key default gen_random_uuid(),
  code               text not null unique,
  name               text not null,
  -- Which customer category this occupation typically maps to.
  default_category   customer_category,
  -- Ref: "required information 2" §D — cash salaried occupations
  is_cash_salaried_eligible boolean not null default false,
  is_professional    boolean not null default false,
  sort_order         integer not null default 0,
  is_active          boolean not null default true,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

-- Ref: Phase 3 §B Industry Master
create table industries (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique,
  name        text not null,
  -- Lenders maintain negative/restricted industry lists.
  is_restricted boolean not null default false,
  restriction_note text,
  sort_order  integer not null default 0,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Ref: Phase 3 §G Property Masters; Phase 8/9 property categories
create table property_types (
  id            uuid primary key default gen_random_uuid(),
  code          text not null unique,
  name          text not null,
  -- residential | commercial | industrial | institutional | agricultural
  category      text not null,
  requires_legal_review     boolean not null default true,
  requires_technical_review boolean not null default true,
  sort_order    integer not null default 0,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),

  constraint property_types_category check (category in
    ('residential','commercial','industrial','institutional','agricultural'))
);

-- ═══════════════════════════════════════════════════════════════════════════
-- INCOME PROGRAMS   (Ref: "required information 2" §3; Phase 5 §2)
-- ═══════════════════════════════════════════════════════════════════════════

create table income_programs (
  id                uuid primary key default gen_random_uuid(),
  code              text not null unique,
  name              text not null,
  -- Which customer categories may use this program.
  applicable_categories customer_category[] not null default '{}',
  description       text,
  -- Documents this program requires are modelled in
  -- income_program_document_requirements below.
  sort_order        integer not null default 0,
  is_active         boolean not null default true,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  created_by        uuid references users (id) on delete set null,
  updated_by        uuid references users (id) on delete set null
);

comment on table income_programs is
  'Salary, Cash Salaried, ITR, GST, Banking Surrogate, ABB, Turnover, Gross '
  'Profit, Net Profit, Net PAT, Cash Flow, Rental, Liquid, Projected, '
  'Surrogate. Ref: "Borofirst required information 2" §3 Income Program.';

-- ═══════════════════════════════════════════════════════════════════════════
-- LEAD SOURCES   (Ref: Phase 4 §1 Lead Sources Master)
-- ═══════════════════════════════════════════════════════════════════════════

create table lead_sources (
  id            uuid primary key default gen_random_uuid(),
  code          text not null unique,
  name          text not null,
  -- digital | offline | partner | internal
  channel_group text not null,
  -- True when leads from this source arrive via API/webhook rather than a human.
  is_automated  boolean not null default false,
  -- Marketing attribution
  is_paid       boolean not null default false,
  sort_order    integer not null default 0,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),

  constraint lead_sources_channel_group check (channel_group in
    ('digital','offline','partner','internal'))
);

-- Campaign-level attribution beneath a source (Ref: Phase 3 Campaign Master).
create table campaigns (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid not null references companies (id) on delete restrict,
  lead_source_id  uuid references lead_sources (id) on delete set null,
  code            text not null,
  name            text not null,
  description     text,
  starts_on       date not null,
  ends_on         date,
  budget_amount   numeric(18,2),
  is_active       boolean not null default true,

  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  created_by      uuid references users (id) on delete set null,
  updated_by      uuid references users (id) on delete set null,
  deleted_at      timestamptz,

  constraint campaigns_period check (ends_on is null or ends_on >= starts_on)
);

create unique index uq_campaigns_code on campaigns (company_id, code) where deleted_at is null;
create index idx_campaigns_active on campaigns (starts_on, ends_on) where is_active;

-- ═══════════════════════════════════════════════════════════════════════════
-- DOCUMENT TYPES   (Ref: Phase 15 DMS §Document Categories)
-- ═══════════════════════════════════════════════════════════════════════════

create table document_categories (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique,
  name        text not null,
  sort_order  integer not null default 0,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

comment on table document_categories is
  'KYC, Address Proof, Income (Salaried), Income (Self-Employed), Business, '
  'Property, Legal, Technical, Banking, Finance. Ref: Phase 15 DMS.';

create table document_types (
  id                    uuid primary key default gen_random_uuid(),
  category_id           uuid not null references document_categories (id) on delete restrict,
  code                  text not null unique,
  name                  text not null,

  -- Ref: Phase 19 §3 Data Classification — drives storage bucket and masking.
  classification        data_classification not null default 'confidential',

  -- Ref: Phase 15 §Document Expiry Management
  has_expiry            boolean not null default false,
  default_validity_days integer check (default_validity_days is null or default_validity_days > 0),

  -- Ref: Phase 15 §OCR & Indexing
  supports_ocr          boolean not null default false,

  -- Storage constraints, enforced by application and Edge Function.
  allowed_mime_types    text[] not null default '{application/pdf,image/jpeg,image/png}',
  max_file_size_bytes   bigint not null default 26214400,

  -- Ref: Phase 19 §4 — mask when displaying (Aadhaar, PAN, bureau reports).
  requires_masking      boolean not null default false,

  sort_order            integer not null default 0,
  is_active             boolean not null default true,

  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  created_by            uuid references users (id) on delete set null,
  updated_by            uuid references users (id) on delete set null,

  constraint document_types_expiry_consistency
    check (has_expiry = true or default_validity_days is null)
);

create index idx_document_types_category on document_types (category_id) where is_active;

-- ═══════════════════════════════════════════════════════════════════════════
-- CALENDAR   (Ref: Phase 3 §L System Masters — Holiday/Working Days)
-- ═══════════════════════════════════════════════════════════════════════════
-- Required for correct "working day" TAT/SLA arithmetic. Every documented SLA
-- is expressed in WORKING days, so SLA computation cannot use calendar days.

create table holidays (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid not null references companies (id) on delete cascade,
  -- Null state_id = national holiday.
  state_id     uuid references states (id) on delete cascade,
  org_unit_id  uuid references org_units (id) on delete cascade,
  holiday_date date not null,
  name         text not null,
  is_optional  boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create unique index uq_holidays on holidays (
  company_id, holiday_date,
  coalesce(state_id,    '00000000-0000-0000-0000-000000000000'::uuid),
  coalesce(org_unit_id, '00000000-0000-0000-0000-000000000000'::uuid)
);
create index idx_holidays_date on holidays (holiday_date);

create table working_hours (
  id           uuid primary key default gen_random_uuid(),
  org_unit_id  uuid not null references org_units (id) on delete cascade,
  -- 0 = Sunday .. 6 = Saturday (matches PostgreSQL extract(dow)).
  day_of_week  smallint not null check (day_of_week between 0 and 6),
  is_working   boolean not null default true,
  opens_at     time,
  closes_at    time,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),

  constraint working_hours_times check (
    is_working = false or (opens_at is not null and closes_at is not null and closes_at > opens_at)
  )
);

create unique index uq_working_hours on working_hours (org_unit_id, day_of_week);

-- ═══════════════════════════════════════════════════════════════════════════
-- OPERATIONAL REASON MASTERS
-- Ref: Phase 3 "Credit Manager's Recommendation" — Rejection Reason Master,
-- Query Reason Master, Sanction/Disbursement Condition Master, Deviation Master
-- ═══════════════════════════════════════════════════════════════════════════

create table reason_codes (
  id           uuid primary key default gen_random_uuid(),
  -- rejection | query | deviation | sanction_condition | disbursement_condition
  -- | lost_lead | complaint | clawback
  reason_type  text not null,
  code         text not null,
  name         text not null,
  description  text,
  -- Which department typically owns resolution.
  department_id uuid references departments (id) on delete set null,
  requires_note boolean not null default false,
  sort_order   integer not null default 0,
  is_active    boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),

  constraint reason_codes_type check (reason_type in (
    'rejection','query','deviation','sanction_condition',
    'disbursement_condition','lost_lead','complaint','clawback','hold'
  ))
);

create unique index uq_reason_codes on reason_codes (reason_type, code);
create index idx_reason_codes_type on reason_codes (reason_type) where is_active;

comment on table reason_codes is
  'Single configurable table for every controlled vocabulary of "why". '
  'Avoids eight near-identical lookup tables while keeping values governed.';
