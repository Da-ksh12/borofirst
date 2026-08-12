-- ═══════════════════════════════════════════════════════════════════════════
-- 0010 — PROPERTY, LEGAL & TECHNICAL
-- Ref: Phase 8 Property Legal Department; Phase 9 Property Technical Department
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══════════════════════════════════════════════════════════════════════════
-- PROPERTIES
-- ═══════════════════════════════════════════════════════════════════════════
-- A property is an entity in its own right, not a column on the application:
-- the same collateral may back a top-up, a balance transfer, or a second loan
-- years later, and Phase 8 requires duplicate-property detection across cases.

create table properties (
  id                  uuid primary key default gen_random_uuid(),
  company_id          uuid not null references companies (id) on delete restrict,
  property_code       text not null,

  property_type_id    uuid not null references property_types (id) on delete restrict,
  ownership_type      property_ownership_type,
  stage               property_stage,

  -- Location
  address_line1       text not null,
  address_line2       text,
  landmark            text,
  city_id             uuid references cities (id) on delete set null,
  district_id         uuid references districts (id) on delete set null,
  state_id            uuid references states (id) on delete set null,
  pincode             char(6),
  latitude            numeric(10,7),
  longitude           numeric(10,7),

  -- Identification (used for duplicate-property detection)
  survey_number       text,
  plot_number         text,
  khata_number        text,
  registration_number text,
  sub_registrar_office text,

  -- Measurements
  plot_area_sqft      numeric(14,2) check (plot_area_sqft is null or plot_area_sqft > 0),
  builtup_area_sqft   numeric(14,2) check (builtup_area_sqft is null or builtup_area_sqft > 0),
  carpet_area_sqft    numeric(14,2) check (carpet_area_sqft is null or carpet_area_sqft > 0),
  super_builtup_area_sqft numeric(14,2),
  floors_total        smallint,
  floor_number        smallint,
  age_years           smallint check (age_years is null or age_years >= 0),

  -- Builder / project linkage
  builder_name        text,
  project_name        text,

  occupancy           occupancy_status,

  -- Ref: Phase 8/9 risk controls — blacklisted property database
  is_blacklisted      boolean not null default false,
  blacklist_reason    text,

  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  created_by          uuid references users (id) on delete set null,
  updated_by          uuid references users (id) on delete set null,
  deleted_at          timestamptz,

  constraint properties_pincode_format check (pincode is null or pincode ~ '^[1-9][0-9]{5}$'),
  constraint properties_area_consistency check (
    carpet_area_sqft is null or builtup_area_sqft is null
    or carpet_area_sqft <= builtup_area_sqft),
  constraint properties_blacklist check (is_blacklisted = false or blacklist_reason is not null)
);

create unique index uq_properties_code on properties (company_id, property_code) where deleted_at is null;
create index idx_properties_city on properties (city_id) where deleted_at is null;
-- Duplicate-property detection support (Ref: Phase 8/9 risk controls).
create unique index uq_properties_registration on properties (registration_number)
  where deleted_at is null and registration_number is not null;
create index idx_properties_survey on properties (state_id, survey_number)
  where deleted_at is null and survey_number is not null;
create index idx_properties_addr_trgm on properties using gin (address_line1 gin_trgm_ops);

-- An application may be secured by one or more properties.
create table application_properties (
  id              uuid primary key default gen_random_uuid(),
  application_id  uuid not null references applications (id) on delete cascade,
  property_id     uuid not null references properties (id) on delete restrict,
  -- primary_collateral | additional_collateral | subject_property
  role            text not null default 'primary_collateral',
  -- Declared value at application time; assessed values live in valuations.
  declared_value  numeric(18,2),
  created_at      timestamptz not null default now(),
  created_by      uuid references users (id) on delete set null,

  constraint application_properties_role check (role in
    ('primary_collateral','additional_collateral','subject_property'))
);

create unique index uq_application_property on application_properties (application_id, property_id);
create index idx_application_properties_property on application_properties (property_id);

-- Property ownership (who legally owns the collateral).
create table property_owners (
  id              uuid primary key default gen_random_uuid(),
  property_id     uuid not null references properties (id) on delete cascade,
  -- Owner may or may not be a Borofirst customer.
  customer_id     uuid references customers (id) on delete set null,
  owner_name      text not null,
  share_percent   numeric(7,4) check (share_percent is null or share_percent between 0 and 100),
  is_applicant    boolean not null default false,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index idx_property_owners_property on property_owners (property_id);
create index idx_property_owners_customer on property_owners (customer_id) where customer_id is not null;

-- ═══════════════════════════════════════════════════════════════════════════
-- PANEL VENDORS  (advocates and valuers)
-- Ref: Phase 8 Panel Advocate; Phase 9 Panel Valuer
-- ═══════════════════════════════════════════════════════════════════════════

create table panel_vendors (
  id                  uuid primary key default gen_random_uuid(),
  company_id          uuid not null references companies (id) on delete restrict,
  -- advocate | valuer | agency
  vendor_type         text not null,
  vendor_code         text not null,

  full_name           text not null,
  firm_name           text,
  registration_number text,        -- bar council / valuer registration
  phone               text not null,
  email               text,
  pan                 text,
  gstin               text,

  -- Coverage
  state_id            uuid references states (id) on delete set null,
  city_id             uuid references cities (id) on delete set null,

  -- Empanelment
  empanelled_on       date,
  empanelment_valid_till date,
  is_active           boolean not null default true,

  -- Performance (maintained by scheduled job)
  avg_tat_days        numeric(6,2),
  reports_submitted   integer not null default 0,
  quality_score       numeric(5,2),

  standard_fee        numeric(18,2),

  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  created_by          uuid references users (id) on delete set null,
  updated_by          uuid references users (id) on delete set null,
  deleted_at          timestamptz,

  constraint panel_vendors_type check (vendor_type in ('advocate','valuer','agency')),
  constraint panel_vendors_phone check (phone ~ '^[6-9][0-9]{9}$'),
  constraint panel_vendors_pan check (pan is null or pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$')
);

create unique index uq_panel_vendors_code on panel_vendors (company_id, vendor_code) where deleted_at is null;
create index idx_panel_vendors_type on panel_vendors (vendor_type) where deleted_at is null and is_active;
create index idx_panel_vendors_city on panel_vendors (city_id) where deleted_at is null and is_active;

-- ═══════════════════════════════════════════════════════════════════════════
-- LEGAL REVIEW   (Ref: Phase 8)
-- ═══════════════════════════════════════════════════════════════════════════

create table legal_reviews (
  id                  uuid primary key default gen_random_uuid(),
  application_id      uuid not null references applications (id) on delete cascade,
  property_id         uuid not null references properties (id) on delete restrict,

  version             smallint not null default 1 check (version > 0),
  is_current          boolean not null default true,

  assigned_to_id      uuid references employees (id) on delete set null,
  panel_advocate_id   uuid references panel_vendors (id) on delete set null,
  assigned_at         timestamptz,

  -- Title verification outcomes (Ref: Phase 8 §Title Verification)
  title_clear         boolean,
  chain_verified      boolean,
  chain_years_verified smallint,
  ownership_verified  boolean,
  boundaries_verified boolean,
  area_consistent     boolean,

  -- Encumbrance (Ref: Phase 8 §Encumbrance Verification)
  has_existing_mortgage boolean,
  existing_mortgage_lender text,
  has_court_attachment  boolean,
  has_govt_acquisition  boolean,
  has_tax_dues        boolean,
  has_society_dues    boolean,
  encumbrance_period_verified text,

  -- Litigation (Ref: Phase 8 §Litigation Check)
  has_litigation      boolean,
  litigation_details  text,

  -- Approvals (Ref: Phase 8 §Government Approval Verification)
  building_plan_approved boolean,
  layout_approved     boolean,
  land_use_compliant  boolean,
  has_occupancy_certificate boolean,
  has_completion_certificate boolean,

  risk_grade          legal_risk_grade,
  opinion_summary     text,
  conditions          text,

  status              approval_status not null default 'pending',
  reviewed_by         uuid references employees (id) on delete set null,
  reviewed_at         timestamptz,
  approved_by         uuid references employees (id) on delete set null,
  approved_at         timestamptz,
  rejection_reason_id uuid references reason_codes (id) on delete set null,

  opinion_document_id uuid,        -- FK added in 0012

  -- TAT
  target_completion_at timestamptz,
  completed_at        timestamptz,

  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  created_by          uuid references users (id) on delete set null,
  updated_by          uuid references users (id) on delete set null
);

create unique index uq_legal_reviews_version on legal_reviews (application_id, property_id, version);
create unique index uq_legal_reviews_current on legal_reviews (application_id, property_id) where is_current;
create index idx_legal_reviews_app on legal_reviews (application_id);
create index idx_legal_reviews_advocate on legal_reviews (panel_advocate_id);
create index idx_legal_reviews_pending on legal_reviews (status) where status = 'pending';

-- ═══════════════════════════════════════════════════════════════════════════
-- TECHNICAL REVIEW / VALUATION   (Ref: Phase 9)
-- ═══════════════════════════════════════════════════════════════════════════

create table technical_reviews (
  id                  uuid primary key default gen_random_uuid(),
  application_id      uuid not null references applications (id) on delete cascade,
  property_id         uuid not null references properties (id) on delete restrict,

  version             smallint not null default 1 check (version > 0),
  is_current          boolean not null default true,
  is_reinspection     boolean not null default false,

  assigned_to_id      uuid references employees (id) on delete set null,
  panel_valuer_id     uuid references panel_vendors (id) on delete set null,
  assigned_at         timestamptz,

  -- Site visit (Ref: Phase 9 §Technical Inspection Checklist)
  site_visit_scheduled_at timestamptz,
  site_visit_at       timestamptz,
  visit_latitude      numeric(10,7),
  visit_longitude     numeric(10,7),
  address_matched     boolean,
  road_access         boolean,
  access_road_width_ft numeric(8,2),
  encroachment_observed boolean,

  -- Measurements verified on site
  measured_plot_area_sqft    numeric(14,2),
  measured_builtup_area_sqft numeric(14,2),
  measured_carpet_area_sqft  numeric(14,2),
  construction_stage_percent numeric(5,2)
    check (construction_stage_percent is null or construction_stage_percent between 0 and 100),

  -- Construction quality (Ref: Phase 9 §Construction Quality Assessment)
  quality_foundation  quality_rating,
  quality_rcc         quality_rating,
  quality_brickwork   quality_rating,
  quality_roofing     quality_rating,
  quality_flooring    quality_rating,
  electrical_status   utility_status,
  plumbing_status     utility_status,

  occupancy           occupancy_status,
  neighbourhood       neighbourhood_grade,

  -- Marketability (Ref: Phase 9 §Marketability Assessment)
  demand_rating       quality_rating,
  resale_potential    quality_rating,
  rental_potential    quality_rating,

  -- Valuation (Ref: Phase 9 §Property Valuation)
  circle_rate_value   numeric(18,2),
  land_value          numeric(18,2),
  construction_value  numeric(18,2),
  market_value        numeric(18,2),
  distress_value      numeric(18,2),
  forced_sale_value   numeric(18,2),
  insurance_value     numeric(18,2),
  -- The value the lender will actually lend against.
  eligible_value      numeric(18,2),

  risk_grade          technical_risk_grade,
  risk_observations   text,
  recommendation      text,
  conditions          text,

  status              approval_status not null default 'pending',
  reviewed_by         uuid references employees (id) on delete set null,
  reviewed_at         timestamptz,
  approved_by         uuid references employees (id) on delete set null,
  approved_at         timestamptz,
  rejection_reason_id uuid references reason_codes (id) on delete set null,

  report_document_id  uuid,        -- FK added in 0012

  target_completion_at timestamptz,
  completed_at        timestamptz,

  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  created_by          uuid references users (id) on delete set null,
  updated_by          uuid references users (id) on delete set null,

  constraint technical_reviews_distress_lte_market check (
    distress_value is null or market_value is null or distress_value <= market_value)
);

create unique index uq_technical_reviews_version on technical_reviews (application_id, property_id, version);
create unique index uq_technical_reviews_current on technical_reviews (application_id, property_id) where is_current;
create index idx_technical_reviews_app on technical_reviews (application_id);
create index idx_technical_reviews_valuer on technical_reviews (panel_valuer_id);
create index idx_technical_reviews_pending on technical_reviews (status) where status = 'pending';

-- Mandatory site photographs (Ref: Phase 9 §Photographic Evidence).
create table technical_review_photos (
  id                  uuid primary key default gen_random_uuid(),
  technical_review_id uuid not null references technical_reviews (id) on delete cascade,
  -- front_elevation | rear_view | left_side | right_side | interior | kitchen
  -- | bedroom | hall | staircase | terrace | road_access | neighbourhood | other
  photo_type          text not null,
  document_id         uuid,        -- FK added in 0012
  storage_path        text not null,
  captured_at         timestamptz,
  latitude            numeric(10,7),
  longitude           numeric(10,7),
  created_at          timestamptz not null default now(),
  created_by          uuid references users (id) on delete set null,

  constraint technical_review_photos_type check (photo_type in
    ('front_elevation','rear_view','left_side','right_side','interior','kitchen',
     'bedroom','hall','staircase','terrace','road_access','neighbourhood','other'))
);

create index idx_tech_photos_review on technical_review_photos (technical_review_id);
