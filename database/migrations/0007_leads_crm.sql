-- ═══════════════════════════════════════════════════════════════════════════
-- 0007 — LEAD MANAGEMENT & CRM
-- Ref: Phase 4 Lead Management & CRM
-- ═══════════════════════════════════════════════════════════════════════════
-- A LEAD is an enquiry. An APPLICATION (0008) is a funded request against a
-- product and lender. One lead may produce several applications (multi-lender
-- submission, or a second product cross-sold later), so they are separate
-- tables rather than one row mutating through both lifecycles.
-- ═══════════════════════════════════════════════════════════════════════════

create table leads (
  id                  uuid primary key default gen_random_uuid(),
  company_id          uuid not null references companies (id) on delete restrict,
  lead_number         text not null,

  -- Becomes non-null once the enquiry is converted to a customer record.
  customer_id         uuid references customers (id) on delete set null,

  -- Raw capture fields — retained verbatim even after conversion so lead
  -- quality by source can be audited against what was actually submitted.
  first_name          text not null,
  last_name           text,
  phone               text not null,
  alternate_phone     text,
  email               text,
  pan                 text,
  city_id             uuid references cities (id) on delete set null,
  state_id            uuid references states (id) on delete set null,
  pincode             char(6),
  preferred_language  text,

  -- Requirement (Ref: Phase 4 §2 Loan Requirement)
  product_id          uuid references products (id) on delete set null,
  product_variant_id  uuid references product_variants (id) on delete set null,
  requested_amount    numeric(18,2) check (requested_amount is null or requested_amount > 0),
  property_value      numeric(18,2) check (property_value is null or property_value > 0),
  property_location   text,
  occupation_id       uuid references occupations (id) on delete set null,
  customer_category   customer_category,
  preferred_lender_id uuid references lenders (id) on delete set null,

  -- Attribution
  lead_source_id      uuid not null references lead_sources (id) on delete restrict,
  campaign_id         uuid references campaigns (id) on delete set null,
  partner_id          uuid references partners (id) on delete set null,
  referred_by_customer_id uuid references customers (id) on delete set null,
  referred_by_employee_id uuid references employees (id) on delete set null,
  utm_source          text,
  utm_medium          text,
  utm_campaign        text,

  -- Assignment
  assigned_to_id      uuid references employees (id) on delete set null,
  assigned_at         timestamptz,
  org_unit_id         uuid references org_units (id) on delete set null,

  -- Lifecycle
  status              lead_status not null default 'new',
  priority            priority_level not null default 'medium',
  grade               lead_grade,
  score               smallint check (score is null or score between 0 and 100),

  -- Ref: Phase 4 §Duplicate lead detection
  is_duplicate        boolean not null default false,
  duplicate_of_lead_id uuid references leads (id) on delete set null,

  first_contacted_at  timestamptz,
  next_followup_at    timestamptz,
  converted_at        timestamptz,
  lost_at             timestamptz,
  lost_reason_id      uuid references reason_codes (id) on delete set null,
  lost_notes          text,

  notes               text,

  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  created_by          uuid references users (id) on delete set null,
  updated_by          uuid references users (id) on delete set null,
  deleted_at          timestamptz,

  constraint leads_phone_format   check (phone ~ '^[6-9][0-9]{9}$'),
  constraint leads_pan_format     check (pan is null or pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
  constraint leads_email_format   check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  constraint leads_pincode_format check (pincode is null or pincode ~ '^[1-9][0-9]{5}$'),
  constraint leads_not_self_duplicate check (duplicate_of_lead_id is null or duplicate_of_lead_id <> id),
  constraint leads_lost_reason  check (status <> 'lost' or lost_reason_id is not null),
  constraint leads_assignment   check (assigned_to_id is null or assigned_at is not null)
);

create unique index uq_leads_number on leads (company_id, lead_number) where deleted_at is null;
create index idx_leads_status      on leads (status)      where deleted_at is null;
create index idx_leads_assigned    on leads (assigned_to_id) where deleted_at is null;
create index idx_leads_partner     on leads (partner_id) where deleted_at is null;
create index idx_leads_customer    on leads (customer_id) where deleted_at is null;
create index idx_leads_source      on leads (lead_source_id) where deleted_at is null;
create index idx_leads_org_unit    on leads (org_unit_id) where deleted_at is null;
create index idx_leads_created     on leads (created_at desc) where deleted_at is null;
create index idx_leads_followup    on leads (next_followup_at)
  where deleted_at is null and next_followup_at is not null;
-- Duplicate detection support: phone is the documented dedupe key.
create index idx_leads_phone       on leads (phone) where deleted_at is null;
create index idx_leads_pan         on leads (pan)   where deleted_at is null and pan is not null;

comment on table leads is
  'Ref: Phase 4. NOTE: the documentation requires a "Duplicate Check" step but '
  'does NOT define the dedupe key, the lookback window, or who owns a '
  'contested lead. See docs/21-missing-business-information.md item MB-04. '
  'is_duplicate is therefore set by application logic, not by a DB constraint.';

-- ═══════════════════════════════════════════════════════════════════════════
-- LEAD ASSIGNMENT HISTORY   (Ref: Phase 4 §4 Lead Assignment Workflow)
-- ═══════════════════════════════════════════════════════════════════════════

create table lead_assignments (
  id              uuid primary key default gen_random_uuid(),
  lead_id         uuid not null references leads (id) on delete cascade,
  assigned_to_id  uuid not null references employees (id) on delete restrict,
  assigned_from_id uuid references employees (id) on delete set null,
  assigned_by_id  uuid references users (id) on delete set null,
  -- auto | manual | reassignment | escalation | round_robin
  assignment_type text not null default 'manual',
  assignment_rule text,          -- which rule fired, for auditability
  reason          text,
  assigned_at     timestamptz not null default now(),
  released_at     timestamptz,

  constraint lead_assignments_type check (assignment_type in
    ('auto','manual','reassignment','escalation','round_robin')),
  constraint lead_assignments_period check (released_at is null or released_at >= assigned_at)
);

create index idx_lead_assignments_lead on lead_assignments (lead_id, assigned_at desc);
create index idx_lead_assignments_employee on lead_assignments (assigned_to_id);
-- Only one open assignment per lead.
create unique index uq_lead_assignment_open on lead_assignments (lead_id) where released_at is null;

-- ═══════════════════════════════════════════════════════════════════════════
-- CRM ACTIVITIES   (Ref: Phase 4 §10 — "Every interaction should be recorded")
-- ═══════════════════════════════════════════════════════════════════════════

create table activities (
  id              uuid primary key default gen_random_uuid(),
  -- Polymorphic subject. Exactly one of these must be set.
  lead_id         uuid references leads (id) on delete cascade,
  customer_id     uuid references customers (id) on delete cascade,
  application_id  uuid,        -- FK added in 0008
  partner_id      uuid references partners (id) on delete cascade,

  activity_type   activity_type not null,
  direction       text,        -- inbound | outbound
  subject         text,
  body            text,
  outcome         text,

  -- Telephony (Ref: Phase 4 Enterprise Features — click-to-call, recording)
  duration_seconds integer check (duration_seconds is null or duration_seconds >= 0),
  call_recording_path text,

  -- Field visits (Ref: Phase 18 — GPS check-in)
  latitude        numeric(10,7),
  longitude       numeric(10,7),
  location_label  text,

  performed_by_id uuid references employees (id) on delete set null,
  performed_by_partner_id uuid references partners (id) on delete set null,
  occurred_at     timestamptz not null default now(),

  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  created_by      uuid references users (id) on delete set null,

  constraint activities_direction check (direction is null or direction in ('inbound','outbound')),
  constraint activities_subject_present check (
    num_nonnulls(lead_id, customer_id, application_id, partner_id) >= 1)
);

create index idx_activities_lead        on activities (lead_id, occurred_at desc) where lead_id is not null;
create index idx_activities_customer    on activities (customer_id, occurred_at desc) where customer_id is not null;
create index idx_activities_application on activities (application_id, occurred_at desc) where application_id is not null;
create index idx_activities_performer   on activities (performed_by_id, occurred_at desc);

-- ═══════════════════════════════════════════════════════════════════════════
-- FOLLOW-UPS   (Ref: Phase 4 §7 Follow-up Management, §11 Reminder System)
-- ═══════════════════════════════════════════════════════════════════════════

create table followups (
  id              uuid primary key default gen_random_uuid(),
  lead_id         uuid references leads (id) on delete cascade,
  customer_id     uuid references customers (id) on delete cascade,
  application_id  uuid,        -- FK added in 0008

  followup_type   activity_type not null default 'call',
  scheduled_at    timestamptz not null,
  assigned_to_id  uuid not null references employees (id) on delete restrict,

  status          followup_status not null default 'scheduled',
  completed_at    timestamptz,
  outcome_notes   text,
  rescheduled_to  timestamptz,

  -- Reminder dispatch state
  reminder_sent_at timestamptz,

  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  created_by      uuid references users (id) on delete set null,
  updated_by      uuid references users (id) on delete set null,

  constraint followups_subject_present check (
    num_nonnulls(lead_id, customer_id, application_id) >= 1),
  constraint followups_completed check (status <> 'completed' or completed_at is not null)
);

create index idx_followups_assigned  on followups (assigned_to_id, scheduled_at)
  where status in ('scheduled','rescheduled');
create index idx_followups_lead      on followups (lead_id) where lead_id is not null;
create index idx_followups_due       on followups (scheduled_at) where status = 'scheduled';

-- ═══════════════════════════════════════════════════════════════════════════
-- LEAD SCORING   (Ref: Phase 4 §9 Lead Scoring)
-- ═══════════════════════════════════════════════════════════════════════════
-- Weights are configuration, not code. The documentation gives the parameter
-- weights (CIBIL 20, Income 20, Property 15, Documents 15, Employment 10,
-- Existing Relationship 10, Loan Amount 10) but NOT the rules that award
-- points within each parameter — see MB-06 in the missing-information register.

create table lead_score_parameters (
  id            uuid primary key default gen_random_uuid(),
  code          text not null unique,
  name          text not null,
  max_points    smallint not null check (max_points between 0 and 100),
  sort_order    integer not null default 0,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table lead_scores (
  id            uuid primary key default gen_random_uuid(),
  lead_id       uuid not null references leads (id) on delete cascade,
  parameter_id  uuid not null references lead_score_parameters (id) on delete cascade,
  points_awarded smallint not null check (points_awarded >= 0),
  basis         text,          -- why these points were awarded (auditability)
  computed_at   timestamptz not null default now()
);

create unique index uq_lead_scores on lead_scores (lead_id, parameter_id);
create index idx_lead_scores_lead on lead_scores (lead_id);
