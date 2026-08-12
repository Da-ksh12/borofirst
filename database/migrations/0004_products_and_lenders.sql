-- ═══════════════════════════════════════════════════════════════════════════
-- 0004 — PRODUCT CATALOGUE & LENDER MANAGEMENT
-- Ref: Phase 2 Product Management; Phase 7 Banking & Lender Relationship
-- ═══════════════════════════════════════════════════════════════════════════
-- Scale target from the documentation: 100+ lenders, 180+ products,
-- 300+ eligibility rules. Everything is configuration, not code.
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══════════════════════════════════════════════════════════════════════════
-- PRODUCT CATALOGUE
-- ═══════════════════════════════════════════════════════════════════════════

create table product_categories (
  id            uuid primary key default gen_random_uuid(),
  code          text not null unique,
  name          text not null,
  -- Secured products mandate Legal + Technical review before sanction.
  is_secured    boolean not null default false,
  requires_property boolean not null default false,
  sort_order    integer not null default 0,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

comment on table product_categories is
  'Home Loan, LAP, Business Loan, Personal Loan, Vehicle, Education, Gold, '
  'Professional, Agriculture, Working Capital, Project Finance, Credit Card, '
  'Insurance, Government Schemes. Ref: Phase 2 Product Hierarchy.';

create table products (
  id                  uuid primary key default gen_random_uuid(),
  category_id         uuid not null references product_categories (id) on delete restrict,
  code                text not null,               -- e.g. 'HL-01'
  name                text not null,
  description         text,

  -- Commercial envelope. Lender-specific values live in lender_products.
  min_amount          numeric(18,2),
  max_amount          numeric(18,2),
  min_tenure_months   integer check (min_tenure_months is null or min_tenure_months > 0),
  max_tenure_months   integer check (max_tenure_months is null or max_tenure_months > 0),

  -- Which customer categories may apply.
  applicable_categories customer_category[] not null default '{}',

  -- Workflow selection. Ref: Phase 2 "Department Workflow" per product.
  workflow_definition_id uuid,      -- FK added in 0015 (workflow tables)

  requires_legal_review     boolean not null default false,
  requires_technical_review boolean not null default false,
  requires_property         boolean not null default false,
  requires_insurance        boolean not null default false,

  -- Ref: Phase 2 Product Lifecycle — a product is only sellable once approved.
  is_approved         boolean not null default false,
  approved_by         uuid references users (id) on delete set null,
  approved_at         timestamptz,

  is_active           boolean not null default true,

  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  created_by          uuid references users (id) on delete set null,
  updated_by          uuid references users (id) on delete set null,
  deleted_at          timestamptz,

  constraint products_amount_range check (
    min_amount is null or max_amount is null or max_amount >= min_amount),
  constraint products_tenure_range check (
    min_tenure_months is null or max_tenure_months is null
    or max_tenure_months >= min_tenure_months),
  constraint products_approval_consistency check (
    is_approved = false or (approved_by is not null and approved_at is not null))
);

create unique index uq_products_code on products (code) where deleted_at is null;
create index idx_products_category on products (category_id) where deleted_at is null and is_active;

create table product_variants (
  id            uuid primary key default gen_random_uuid(),
  product_id    uuid not null references products (id) on delete cascade,
  code          text not null,
  name          text not null,          -- Purchase, Construction, BT, Top-Up, ...
  description   text,
  sort_order    integer not null default 0,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz
);

create unique index uq_product_variants_code on product_variants (product_id, code)
  where deleted_at is null;

-- ═══════════════════════════════════════════════════════════════════════════
-- ELIGIBILITY RULE ENGINE
-- Ref: Phase 3 §F Credit Masters; Phase 5 §6; Phase 20 §7 Business Rule Engine
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Rules are (parameter, operator, value) triples scoped to a product and
-- optionally a lender, customer category and income program, and are
-- EFFECTIVE-DATED so historic decisions remain explainable during audit.
-- ═══════════════════════════════════════════════════════════════════════════

create table eligibility_parameters (
  id            uuid primary key default gen_random_uuid(),
  code          text not null unique,   -- 'age','cibil_score','foir','ltv','abb','vintage_months'
  name          text not null,
  -- numeric | boolean | enum | text
  data_type     text not null,
  unit          text,                   -- 'years','percent','months','INR'
  description   text,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),

  constraint eligibility_parameters_data_type check (data_type in
    ('numeric','boolean','enum','text'))
);

create table eligibility_rules (
  id                uuid primary key default gen_random_uuid(),
  parameter_id      uuid not null references eligibility_parameters (id) on delete restrict,

  -- Scope. Null = applies to all at that level (most general).
  product_id        uuid references products (id) on delete cascade,
  lender_id         uuid,                            -- FK added after lenders below
  customer_category customer_category,
  income_program_id uuid references income_programs (id) on delete cascade,

  operator          text not null,
  value_numeric_min numeric(18,4),
  value_numeric_max numeric(18,4),
  value_text        text,
  value_boolean     boolean,

  -- A failing rule of severity 'hard' rejects; 'soft' raises a deviation that
  -- can be approved. Ref: Phase 5 "Auto-flag policy deviations".
  severity          text not null default 'hard',

  -- Effective dating: never UPDATE a live rule, supersede it.
  effective_from    date not null default current_date,
  effective_to      date,

  notes             text,
  is_active         boolean not null default true,

  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  created_by        uuid references users (id) on delete set null,
  updated_by        uuid references users (id) on delete set null,

  constraint eligibility_rules_operator check (operator in
    ('gte','lte','gt','lt','eq','neq','between','in','not_in','exists')),
  constraint eligibility_rules_severity check (severity in ('hard','soft')),
  constraint eligibility_rules_period check (effective_to is null or effective_to >= effective_from),
  constraint eligibility_rules_between_needs_bounds check (
    operator <> 'between' or (value_numeric_min is not null and value_numeric_max is not null)),
  constraint eligibility_rules_range_order check (
    value_numeric_min is null or value_numeric_max is null
    or value_numeric_max >= value_numeric_min)
);

create index idx_eligibility_rules_product on eligibility_rules (product_id) where is_active;
create index idx_eligibility_rules_lender  on eligibility_rules (lender_id)  where is_active;
create index idx_eligibility_rules_lookup
  on eligibility_rules (product_id, customer_category, effective_from) where is_active;

comment on table eligibility_rules is
  'Effective-dated policy rules. Supersede rather than update: a sanctioned '
  'application must remain explainable against the policy in force on its '
  'decision date. Ref: Phase 5 "Version history of recommendations".';

-- ═══════════════════════════════════════════════════════════════════════════
-- PRODUCT DOCUMENT CHECKLISTS
-- Ref: Phase 15 DMS — "configurable by Product, Lender, Customer Category,
-- Income Program, Loan Amount"
-- ═══════════════════════════════════════════════════════════════════════════

create table document_requirements (
  id                uuid primary key default gen_random_uuid(),
  document_type_id  uuid not null references document_types (id) on delete cascade,

  -- Scope (null = any)
  product_id        uuid references products (id) on delete cascade,
  lender_id         uuid,                          -- FK added after lenders
  customer_category customer_category,
  income_program_id uuid references income_programs (id) on delete cascade,
  constitution_id   uuid references constitutions (id) on delete cascade,

  -- Amount band this requirement applies to.
  min_loan_amount   numeric(18,2),
  max_loan_amount   numeric(18,2),

  -- Who the document is collected from.
  applies_to        text not null default 'applicant',

  is_mandatory      boolean not null default true,
  min_count         smallint not null default 1 check (min_count >= 0),
  -- e.g. 6 months of bank statements
  periods_required  smallint,
  notes             text,

  effective_from    date not null default current_date,
  effective_to      date,
  is_active         boolean not null default true,

  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  created_by        uuid references users (id) on delete set null,
  updated_by        uuid references users (id) on delete set null,

  constraint document_requirements_applies_to check (applies_to in
    ('applicant','co_applicant','guarantor','property','business','partner','employee')),
  constraint document_requirements_amount_band check (
    min_loan_amount is null or max_loan_amount is null or max_loan_amount >= min_loan_amount),
  constraint document_requirements_period check (
    effective_to is null or effective_to >= effective_from)
);

create index idx_document_requirements_product on document_requirements (product_id) where is_active;
create index idx_document_requirements_lookup
  on document_requirements (product_id, customer_category, income_program_id) where is_active;

-- ═══════════════════════════════════════════════════════════════════════════
-- LENDERS   (Banks / HFCs / NBFCs / Insurers)
-- Ref: Phase 7 §Lender Master; Phase 3 §D Lender Masters
-- ═══════════════════════════════════════════════════════════════════════════

create table lenders (
  id                  uuid primary key default gen_random_uuid(),
  code                text not null,
  name                text not null,
  legal_name          text,
  lender_type         lender_type not null,

  logo_path           text,
  website             text,
  login_portal_url    text,

  -- Empanelment (Ref: Phase 7 Lender Onboarding Workflow)
  is_empanelled       boolean not null default false,
  empanelled_on       date,
  agreement_valid_till date,

  -- Commercial defaults; per-product overrides live in lender_products.
  default_payout_cycle_days smallint,

  -- Ref: Phase 7 — lender performance is tracked, not assumed.
  is_active           boolean not null default true,

  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  created_by          uuid references users (id) on delete set null,
  updated_by          uuid references users (id) on delete set null,
  deleted_at          timestamptz,

  constraint lenders_empanelment_consistency
    check (is_empanelled = false or empanelled_on is not null)
);

create unique index uq_lenders_code on lenders (code) where deleted_at is null;
create index idx_lenders_type on lenders (lender_type) where deleted_at is null and is_active;

-- ── Deferred lender FKs ────────────────────────────────────────────────────
alter table eligibility_rules
  add constraint fk_eligibility_rules_lender
  foreign key (lender_id) references lenders (id) on delete cascade;

alter table document_requirements
  add constraint fk_document_requirements_lender
  foreign key (lender_id) references lenders (id) on delete cascade;

-- Lender relationship contacts (Ref: Phase 7 — National/Regional/Local RM,
-- escalation matrix).
create table lender_contacts (
  id            uuid primary key default gen_random_uuid(),
  lender_id     uuid not null references lenders (id) on delete cascade,
  -- national_rm | regional_rm | local_rm | credit | legal | technical
  -- | operations | escalation_l1 | escalation_l2 | escalation_l3
  contact_role  text not null,
  full_name     text not null,
  designation   text,
  phone         text,
  email         text,
  -- Geographic scope of this contact.
  state_id      uuid references states (id) on delete set null,
  city_id       uuid references cities (id) on delete set null,
  org_unit_id   uuid references org_units (id) on delete set null,
  escalation_level smallint check (escalation_level between 1 and 5),
  is_primary    boolean not null default false,
  is_active     boolean not null default true,

  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz
);

create index idx_lender_contacts_lender on lender_contacts (lender_id) where deleted_at is null;

-- Which lender offers which product, on what terms.
-- Ref: Phase 20 §5 Lender Configuration.
create table lender_products (
  id                    uuid primary key default gen_random_uuid(),
  lender_id             uuid not null references lenders (id) on delete cascade,
  product_id            uuid not null references products (id) on delete cascade,

  min_amount            numeric(18,2),
  max_amount            numeric(18,2),
  min_tenure_months     integer,
  max_tenure_months     integer,

  -- Headline policy caps. Detailed rules live in eligibility_rules.
  max_ltv_percent       numeric(7,4) check (max_ltv_percent is null or max_ltv_percent between 0 and 100),
  max_foir_percent      numeric(7,4) check (max_foir_percent is null or max_foir_percent between 0 and 100),
  min_cibil_score       integer check (min_cibil_score is null or min_cibil_score between 300 and 900),
  min_age_years         smallint,
  max_age_years         smallint,
  min_business_vintage_months integer,

  interest_rate_min     numeric(7,4),
  interest_rate_max     numeric(7,4),
  processing_fee_percent numeric(7,4),
  processing_fee_min    numeric(18,2),
  processing_fee_max    numeric(18,2),
  legal_charges         numeric(18,2),
  technical_charges     numeric(18,2),

  -- Ref: Phase 7 Banking TAT table — configurable per lender/product.
  login_to_sanction_tat_days   smallint,
  sanction_to_disbursement_tat_days smallint,

  requires_legal_review     boolean not null default false,
  requires_technical_review boolean not null default false,

  effective_from        date not null default current_date,
  effective_to          date,
  is_active             boolean not null default true,

  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  created_by            uuid references users (id) on delete set null,
  updated_by            uuid references users (id) on delete set null,

  constraint lender_products_amount_range check (
    min_amount is null or max_amount is null or max_amount >= min_amount),
  constraint lender_products_age_range check (
    min_age_years is null or max_age_years is null or max_age_years >= min_age_years),
  constraint lender_products_rate_range check (
    interest_rate_min is null or interest_rate_max is null
    or interest_rate_max >= interest_rate_min),
  constraint lender_products_period check (effective_to is null or effective_to >= effective_from)
);

create unique index uq_lender_products
  on lender_products (lender_id, product_id, effective_from);
create index idx_lender_products_product on lender_products (product_id) where is_active;
create index idx_lender_products_lender  on lender_products (lender_id)  where is_active;

-- Geographic serviceability of a lender (Ref: Phase 7 "States Covered").
create table lender_coverage (
  id          uuid primary key default gen_random_uuid(),
  lender_id   uuid not null references lenders (id) on delete cascade,
  state_id    uuid references states (id) on delete cascade,
  city_id     uuid references cities (id) on delete cascade,
  is_serviceable boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),

  constraint lender_coverage_scope check (state_id is not null or city_id is not null)
);

create unique index uq_lender_coverage on lender_coverage (
  lender_id,
  coalesce(state_id, '00000000-0000-0000-0000-000000000000'::uuid),
  coalesce(city_id,  '00000000-0000-0000-0000-000000000000'::uuid)
);
