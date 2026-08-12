-- ═══════════════════════════════════════════════════════════════════════════
-- 0008 — LOAN ORIGINATION SYSTEM (LOS) — the central orchestration table
-- Ref: Phase 14 LOS; Phase 6 Operations
-- ═══════════════════════════════════════════════════════════════════════════

create table applications (
  id                    uuid primary key default gen_random_uuid(),
  company_id            uuid not null references companies (id) on delete restrict,
  application_number    text not null,

  lead_id               uuid references leads (id) on delete set null,
  customer_id           uuid not null references customers (id) on delete restrict,

  -- Product
  product_id            uuid not null references products (id) on delete restrict,
  product_variant_id    uuid references product_variants (id) on delete set null,
  income_program_id     uuid references income_programs (id) on delete set null,

  -- Selected lender. Null until Credit recommends and Banking selects.
  lender_id             uuid references lenders (id) on delete set null,
  lender_product_id     uuid references lender_products (id) on delete set null,

  -- Commercials
  requested_amount      numeric(18,2) not null check (requested_amount > 0),
  approved_amount       numeric(18,2) check (approved_amount is null or approved_amount >= 0),
  disbursed_amount      numeric(18,2) not null default 0 check (disbursed_amount >= 0),
  property_value        numeric(18,2),
  requested_tenure_months integer check (requested_tenure_months is null or requested_tenure_months > 0),
  approved_tenure_months  integer,
  interest_rate         numeric(7,4),
  processing_fee        numeric(18,2),
  loan_purpose          text,

  -- Ownership & routing
  partner_id            uuid references partners (id) on delete set null,
  org_unit_id           uuid not null references org_units (id) on delete restrict,
  assigned_to_id        uuid references employees (id) on delete set null,
  current_department_id uuid references departments (id) on delete set null,

  -- Lifecycle
  stage                 application_stage not null default 'draft',
  status_group          application_status_group not null default 'lead',
  priority              priority_level not null default 'medium',

  -- SLA (Ref: Phase 14 §SLA & TAT Engine)
  sla_due_at            timestamptz,
  sla_state             sla_status not null default 'on_track',

  -- Terminal outcomes
  rejected_at           timestamptz,
  rejection_reason_id   uuid references reason_codes (id) on delete set null,
  rejection_notes       text,
  cancelled_at          timestamptz,
  closed_at             timestamptz,

  -- Milestone timestamps, denormalised for funnel/TAT reporting. Maintained by
  -- the stage-transition trigger (0019) — never written by application code.
  submitted_at          timestamptz,
  credit_approved_at    timestamptz,
  logged_in_at          timestamptz,
  sanctioned_at         timestamptz,
  first_disbursed_at    timestamptz,
  fully_disbursed_at    timestamptz,

  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  created_by            uuid references users (id) on delete set null,
  updated_by            uuid references users (id) on delete set null,
  deleted_at            timestamptz,

  constraint applications_disbursed_within_approved check (
    approved_amount is null or disbursed_amount <= approved_amount),
  constraint applications_rejection check (
    stage <> 'rejected' or rejection_reason_id is not null),
  constraint applications_property_required check (
    property_value is null or property_value > 0)
);

create unique index uq_applications_number on applications (company_id, application_number)
  where deleted_at is null;
create index idx_applications_customer   on applications (customer_id) where deleted_at is null;
create index idx_applications_stage      on applications (stage) where deleted_at is null;
create index idx_applications_status_grp on applications (status_group) where deleted_at is null;
create index idx_applications_assigned   on applications (assigned_to_id) where deleted_at is null;
create index idx_applications_partner    on applications (partner_id) where deleted_at is null;
create index idx_applications_lender     on applications (lender_id) where deleted_at is null;
create index idx_applications_product    on applications (product_id) where deleted_at is null;
create index idx_applications_org_unit   on applications (org_unit_id) where deleted_at is null;
create index idx_applications_department on applications (current_department_id) where deleted_at is null;
create index idx_applications_sla        on applications (sla_due_at)
  where deleted_at is null and sla_state in ('on_track','at_risk');
create index idx_applications_created    on applications (created_at desc) where deleted_at is null;
-- Supports the pipeline dashboards: open work per branch, newest first.
create index idx_applications_pipeline   on applications (org_unit_id, status_group, created_at desc)
  where deleted_at is null;

comment on table applications is
  'Central LOS record. One row per (customer, product, lender attempt). A '
  'rejected case re-submitted to a different lender is a NEW application row '
  'linked via applications_resubmissions, so lender-wise conversion metrics '
  'stay correct.';

-- Re-submission chain (a declined case retried with another lender).
create table application_resubmissions (
  id                  uuid primary key default gen_random_uuid(),
  original_application_id uuid not null references applications (id) on delete cascade,
  new_application_id  uuid not null unique references applications (id) on delete cascade,
  reason              text,
  created_at          timestamptz not null default now(),
  created_by          uuid references users (id) on delete set null,

  constraint application_resubmissions_distinct
    check (original_application_id <> new_application_id)
);

create index idx_app_resubmissions_original on application_resubmissions (original_application_id);

-- ── Deferred FKs from 0007 ─────────────────────────────────────────────────
alter table activities add constraint fk_activities_application
  foreign key (application_id) references applications (id) on delete cascade;
alter table followups  add constraint fk_followups_application
  foreign key (application_id) references applications (id) on delete cascade;

-- ═══════════════════════════════════════════════════════════════════════════
-- APPLICANTS  (applicant / co-applicant / guarantor on a given application)
-- Ref: Phase 5 §1 — Applicant, Co-Applicant, Guarantor
-- ═══════════════════════════════════════════════════════════════════════════

create table application_applicants (
  id              uuid primary key default gen_random_uuid(),
  application_id  uuid not null references applications (id) on delete cascade,
  customer_id     uuid not null references customers (id) on delete restrict,
  -- primary | co_applicant | guarantor
  applicant_role  text not null,
  -- Whether this person's income is counted toward eligibility (clubbing).
  include_income  boolean not null default true,
  relationship_to_primary text,
  sort_order      smallint not null default 0,

  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  created_by      uuid references users (id) on delete set null,

  constraint application_applicants_role check (applicant_role in
    ('primary','co_applicant','guarantor'))
);

create unique index uq_application_applicant on application_applicants (application_id, customer_id);
-- Exactly one primary applicant per application.
create unique index uq_application_primary_applicant on application_applicants (application_id)
  where applicant_role = 'primary';
create index idx_application_applicants_customer on application_applicants (customer_id);

-- ═══════════════════════════════════════════════════════════════════════════
-- STAGE HISTORY  (Ref: Phase 14 §Audit Trail — "Every action must be recorded")
-- ═══════════════════════════════════════════════════════════════════════════

create table application_stage_history (
  id                uuid primary key default gen_random_uuid(),
  application_id    uuid not null references applications (id) on delete cascade,

  from_stage        application_stage,
  to_stage          application_stage not null,
  from_department_id uuid references departments (id) on delete set null,
  to_department_id   uuid references departments (id) on delete set null,

  changed_by        uuid references users (id) on delete set null,
  remarks           text,

  -- TAT measurement: how long the case sat in from_stage.
  entered_at        timestamptz not null default now(),
  duration_seconds  integer check (duration_seconds is null or duration_seconds >= 0),

  -- SLA outcome for the stage being left.
  sla_target_at     timestamptz,
  sla_met           boolean,

  ip_address        inet,

  constraint application_stage_history_progress check (from_stage is distinct from to_stage)
);

create index idx_app_stage_history_app on application_stage_history (application_id, entered_at desc);
create index idx_app_stage_history_stage on application_stage_history (to_stage, entered_at desc);
create index idx_app_stage_history_dept on application_stage_history (to_department_id, entered_at desc);

-- ═══════════════════════════════════════════════════════════════════════════
-- APPLICATION ASSIGNMENTS (per-department ownership over the case lifetime)
-- ═══════════════════════════════════════════════════════════════════════════

create table application_assignments (
  id              uuid primary key default gen_random_uuid(),
  application_id  uuid not null references applications (id) on delete cascade,
  department_id   uuid not null references departments (id) on delete restrict,
  assigned_to_id  uuid not null references employees (id) on delete restrict,
  assigned_by_id  uuid references users (id) on delete set null,
  assignment_type text not null default 'manual',
  assigned_at     timestamptz not null default now(),
  released_at     timestamptz,
  notes           text,

  constraint application_assignments_type check (assignment_type in
    ('auto','manual','reassignment','escalation','round_robin')),
  constraint application_assignments_period check (released_at is null or released_at >= assigned_at)
);

create index idx_app_assignments_app on application_assignments (application_id, assigned_at desc);
create index idx_app_assignments_employee on application_assignments (assigned_to_id)
  where released_at is null;
-- One open owner per department per application.
create unique index uq_app_assignment_open
  on application_assignments (application_id, department_id) where released_at is null;

-- ═══════════════════════════════════════════════════════════════════════════
-- QUERIES  (Ref: Phase 6 §Query Management; Phase 7 §Query Management)
-- ═══════════════════════════════════════════════════════════════════════════

create table application_queries (
  id                uuid primary key default gen_random_uuid(),
  application_id    uuid not null references applications (id) on delete cascade,
  query_number      text not null,

  source            query_source not null,
  reason_id         uuid references reason_codes (id) on delete set null,
  subject           text not null,
  description       text,

  raised_by_user_id uuid references users (id) on delete set null,
  -- Populated when the lender raised it.
  raised_by_lender_contact_id uuid references lender_contacts (id) on delete set null,
  raised_at         timestamptz not null default now(),

  assigned_to_id    uuid references employees (id) on delete set null,
  assigned_department_id uuid references departments (id) on delete set null,

  status            query_status not null default 'open',
  priority          priority_level not null default 'medium',

  due_at            timestamptz,
  responded_at      timestamptz,
  response_notes    text,
  resolved_at       timestamptz,
  resolved_by       uuid references users (id) on delete set null,

  -- Ref: Phase 6 Escalation Matrix — "Query Pending > 2 Days"
  escalated_at      timestamptz,
  escalated_to_id   uuid references employees (id) on delete set null,

  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),

  constraint application_queries_resolution check (
    status <> 'resolved' or resolved_at is not null)
);

create unique index uq_application_queries_number on application_queries (application_id, query_number);
create index idx_app_queries_app     on application_queries (application_id, raised_at desc);
create index idx_app_queries_status  on application_queries (status) where status in ('open','assigned','escalated');
create index idx_app_queries_assigned on application_queries (assigned_to_id) where status <> 'closed';
create index idx_app_queries_due     on application_queries (due_at) where status in ('open','assigned');

-- Documents supplied in answer to a query are linked in 0012 via
-- document_links; the query thread itself is captured here.
create table application_query_responses (
  id            uuid primary key default gen_random_uuid(),
  query_id      uuid not null references application_queries (id) on delete cascade,
  responded_by  uuid references users (id) on delete set null,
  body          text not null,
  responded_at  timestamptz not null default now()
);

create index idx_query_responses_query on application_query_responses (query_id, responded_at);
