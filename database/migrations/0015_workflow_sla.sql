-- ═══════════════════════════════════════════════════════════════════════════
-- 0015 — WORKFLOW ENGINE, SLA & APPROVAL MATRIX
-- Ref: Phase 14 §SLA & TAT Engine; Phase 20 §6 Workflow Designer, §7 Rule Engine
-- ═══════════════════════════════════════════════════════════════════════════
-- Phase 20 requires administrators to "Add stages / Remove stages / Change
-- routing / Configure parallel approvals" without a deployment. The workflow
-- is therefore DATA, not code: definitions and transitions are rows.
-- ═══════════════════════════════════════════════════════════════════════════

create table workflow_definitions (
  id                uuid primary key default gen_random_uuid(),
  company_id        uuid not null references companies (id) on delete restrict,
  code              text not null,
  name              text not null,
  description       text,
  -- What kind of object this workflow drives.
  entity_type       text not null,
  version           integer not null default 1 check (version > 0),
  is_current        boolean not null default true,

  approval_status   approval_status not null default 'pending',
  approved_by       uuid references users (id) on delete set null,
  approved_at       timestamptz,

  is_active         boolean not null default true,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  created_by        uuid references users (id) on delete set null,
  updated_by        uuid references users (id) on delete set null,

  constraint workflow_definitions_entity_type check (entity_type in
    ('application','lead','partner_onboarding','customer_onboarding',
     'payout','leave','deviation','ticket','document_verification','employee_onboarding'))
);

create unique index uq_workflow_definitions on workflow_definitions (company_id, code, version);
create unique index uq_workflow_definitions_current on workflow_definitions (company_id, code)
  where is_current;

-- ── Deferred FK from 0004 ─────────────────────────────────────────────────
alter table products add constraint fk_products_workflow
  foreign key (workflow_definition_id) references workflow_definitions (id) on delete set null;

create table workflow_stages (
  id                    uuid primary key default gen_random_uuid(),
  workflow_definition_id uuid not null references workflow_definitions (id) on delete cascade,
  code                  text not null,
  name                  text not null,
  sequence              integer not null,

  department_id         uuid references departments (id) on delete set null,
  -- The application_stage this workflow stage maps onto, when entity is an
  -- application. Keeps the configurable workflow aligned with the typed enum.
  application_stage     application_stage,

  is_initial            boolean not null default false,
  is_terminal           boolean not null default false,
  -- Stages that may run at the same time (Legal and Technical run in parallel).
  is_parallel           boolean not null default false,
  parallel_group        text,

  -- Conditional stages: only entered when the condition holds (e.g. legal
  -- review only for secured products). Evaluated by the workflow service.
  entry_condition       jsonb,

  requires_approval     boolean not null default false,
  -- Ref: Phase 6/10 "Four-eye review" — approver must differ from actor.
  requires_maker_checker boolean not null default false,

  -- SLA for this stage, in WORKING hours (holidays/working_hours honoured).
  sla_hours             integer check (sla_hours is null or sla_hours > 0),
  warn_at_percent       smallint not null default 80
                          check (warn_at_percent between 1 and 100),

  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),

  constraint workflow_stages_parallel_group check (
    is_parallel = false or parallel_group is not null)
);

create unique index uq_workflow_stages_code on workflow_stages (workflow_definition_id, code);
create unique index uq_workflow_stages_seq on workflow_stages (workflow_definition_id, sequence);
create unique index uq_workflow_stages_initial on workflow_stages (workflow_definition_id)
  where is_initial;
create index idx_workflow_stages_definition on workflow_stages (workflow_definition_id, sequence);

create table workflow_transitions (
  id                uuid primary key default gen_random_uuid(),
  workflow_definition_id uuid not null references workflow_definitions (id) on delete cascade,
  from_stage_id     uuid references workflow_stages (id) on delete cascade,
  to_stage_id       uuid not null references workflow_stages (id) on delete cascade,
  -- forward | backward | reject | cancel | hold | resume
  action            text not null default 'forward',
  label             text,
  -- Which permission the actor needs to fire this transition.
  required_permission_id uuid references permissions (id) on delete set null,
  condition         jsonb,
  requires_note     boolean not null default false,
  sort_order        integer not null default 0,
  created_at        timestamptz not null default now(),

  constraint workflow_transitions_action check (action in
    ('forward','backward','reject','cancel','hold','resume')),
  constraint workflow_transitions_distinct check (from_stage_id is distinct from to_stage_id)
);

create unique index uq_workflow_transitions on workflow_transitions (
  workflow_definition_id,
  coalesce(from_stage_id, '00000000-0000-0000-0000-000000000000'::uuid),
  to_stage_id, action);
create index idx_workflow_transitions_from on workflow_transitions (from_stage_id);

-- ═══════════════════════════════════════════════════════════════════════════
-- WORKFLOW INSTANCES  (a live run of a definition against one entity)
-- ═══════════════════════════════════════════════════════════════════════════

create table workflow_instances (
  id                    uuid primary key default gen_random_uuid(),
  workflow_definition_id uuid not null references workflow_definitions (id) on delete restrict,
  entity_type           text not null,
  entity_id             uuid not null,

  current_stage_id      uuid references workflow_stages (id) on delete set null,
  status                workflow_instance_status not null default 'active',

  started_at            timestamptz not null default now(),
  completed_at          timestamptz,
  cancelled_at          timestamptz,
  cancellation_reason   text,

  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  created_by            uuid references users (id) on delete set null
);

create unique index uq_workflow_instance_entity on workflow_instances (entity_type, entity_id)
  where status = 'active';
create index idx_workflow_instances_entity on workflow_instances (entity_type, entity_id);
create index idx_workflow_instances_stage on workflow_instances (current_stage_id) where status = 'active';

create table workflow_history (
  id                uuid primary key default gen_random_uuid(),
  workflow_instance_id uuid not null references workflow_instances (id) on delete cascade,
  from_stage_id     uuid references workflow_stages (id) on delete set null,
  to_stage_id       uuid not null references workflow_stages (id) on delete restrict,
  transition_id     uuid references workflow_transitions (id) on delete set null,
  action            text,
  performed_by      uuid references users (id) on delete set null,
  notes             text,
  occurred_at       timestamptz not null default now(),
  duration_seconds  integer check (duration_seconds is null or duration_seconds >= 0)
);

create index idx_workflow_history_instance on workflow_history (workflow_instance_id, occurred_at desc);

-- ═══════════════════════════════════════════════════════════════════════════
-- SLA TRACKING & ESCALATION
-- Ref: Phase 4 §15 / Phase 6 / Phase 7 Escalation Matrices
-- ═══════════════════════════════════════════════════════════════════════════

create table sla_trackers (
  id                uuid primary key default gen_random_uuid(),
  entity_type       text not null,
  entity_id         uuid not null,
  workflow_stage_id uuid references workflow_stages (id) on delete set null,
  department_id     uuid references departments (id) on delete set null,

  started_at        timestamptz not null default now(),
  target_at         timestamptz not null,
  warn_at           timestamptz,
  completed_at      timestamptz,

  status            sla_status not null default 'on_track',
  breach_minutes    integer,
  waived_by         uuid references users (id) on delete set null,
  waiver_reason     text,

  owner_employee_id uuid references employees (id) on delete set null,

  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create index idx_sla_trackers_entity on sla_trackers (entity_type, entity_id);
create index idx_sla_trackers_due on sla_trackers (target_at)
  where status in ('on_track','at_risk');
create index idx_sla_trackers_owner on sla_trackers (owner_employee_id)
  where status in ('on_track','at_risk','breached');

-- Configurable escalation ladder.
create table escalation_rules (
  id                uuid primary key default gen_random_uuid(),
  company_id        uuid not null references companies (id) on delete restrict,
  code              text not null,
  name              text not null,
  entity_type       text not null,
  -- Which condition triggers it, e.g. 'sla_breach', 'no_contact', 'query_ageing'
  trigger_type      text not null,
  -- Delay after the trigger condition before escalating.
  after_minutes     integer not null check (after_minutes >= 0),
  level             smallint not null default 1 check (level between 1 and 5),

  -- Escalate to a designation (resolved against the case's org unit) or to a
  -- specific employee.
  escalate_to_designation_id uuid references designations (id) on delete set null,
  escalate_to_employee_id    uuid references employees (id) on delete set null,
  notify_channels   notification_channel[] not null default '{in_app,email}',

  is_active         boolean not null default true,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  created_by        uuid references users (id) on delete set null,

  constraint escalation_rules_target check (
    escalate_to_designation_id is not null or escalate_to_employee_id is not null)
);

create unique index uq_escalation_rules on escalation_rules (company_id, code);
create index idx_escalation_rules_entity on escalation_rules (entity_type, trigger_type) where is_active;

create table escalations (
  id                uuid primary key default gen_random_uuid(),
  escalation_rule_id uuid references escalation_rules (id) on delete set null,
  entity_type       text not null,
  entity_id         uuid not null,
  sla_tracker_id    uuid references sla_trackers (id) on delete set null,

  level             smallint not null default 1,
  raised_at         timestamptz not null default now(),
  raised_to_employee_id uuid references employees (id) on delete set null,

  status            escalation_status not null default 'raised',
  acknowledged_at   timestamptz,
  acknowledged_by   uuid references users (id) on delete set null,
  resolved_at       timestamptz,
  resolution_notes  text,

  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create index idx_escalations_entity on escalations (entity_type, entity_id);
create index idx_escalations_open on escalations (raised_to_employee_id)
  where status in ('raised','acknowledged');

-- ═══════════════════════════════════════════════════════════════════════════
-- APPROVAL MATRIX
-- Ref: Phase 5 §13 Credit Approval Matrix; Phase 10 §Payout Approval Matrix;
--      Phase 14 §Approval Matrix; Phase 3 §Master Approval Matrix
-- ═══════════════════════════════════════════════════════════════════════════
-- The documented thresholds (credit: 25L / 75L / 2Cr; payout: 25k / 1L) live
-- here as DATA so Finance and Credit can revise them without a release.

create table approval_matrix (
  id                uuid primary key default gen_random_uuid(),
  company_id        uuid not null references companies (id) on delete restrict,
  -- credit_decision | payout | deviation | commission_rule | master_data
  -- | workflow_change | lender_onboarding | partner_onboarding | salary_revision
  activity          text not null,
  level             smallint not null check (level between 1 and 6),

  -- Amount band this authority covers (null = unbounded).
  min_amount        numeric(18,2),
  max_amount        numeric(18,2),

  -- Who may approve: a role, a designation, or a named employee.
  role_id           uuid references roles (id) on delete cascade,
  designation_id    uuid references designations (id) on delete cascade,
  employee_id       uuid references employees (id) on delete cascade,

  -- Number of distinct approvers needed at this level.
  approvers_required smallint not null default 1 check (approvers_required >= 1),
  -- Ref: Phase 10 — approver must not be the preparer.
  enforce_segregation boolean not null default true,

  effective_from    date not null default current_date,
  effective_to      date,
  is_active         boolean not null default true,

  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  created_by        uuid references users (id) on delete set null,

  constraint approval_matrix_activity check (activity in
    ('credit_decision','payout','deviation','commission_rule','master_data',
     'workflow_change','lender_onboarding','partner_onboarding','salary_revision',
     'legal_clearance','technical_clearance','case_closure')),
  constraint approval_matrix_authority check (
    num_nonnulls(role_id, designation_id, employee_id) = 1),
  constraint approval_matrix_amount_range check (
    min_amount is null or max_amount is null or max_amount >= min_amount)
);

-- `min_amount` is part of the key, not merely a filter.
--
-- `request_approval()` selects EVERY row matching the amount band and builds a
-- ladder ordered by `level`. A documented matrix like Phase 10's —
--
--     up to  ₹25,000        Finance Manager
--     ₹25,001–₹1,00,000     CFO
--     above  ₹1,00,000      MD / CFO
--
-- is three bands each needing a single approver at level 1. Keying on
-- (activity, level) alone would let only the first band exist and silently
-- drop the other two, leaving every payout above ₹25,000 with no configured
-- authority. Discovered when Phase 10 became the first phase to seed this
-- table — Phase 08 could not, because MB-02 is unresolved.
create unique index uq_approval_matrix
  on approval_matrix (company_id, activity, level, min_amount, effective_from);
create index idx_approval_matrix_lookup on approval_matrix (activity, min_amount, max_amount)
  where is_active;

comment on table approval_matrix is
  'Ref: Phase 5 §13 (credit: <=25L Credit Manager, 25-75L Senior Credit Manager, '
  '75L-2Cr Head Credit, >2Cr Credit Committee) and Phase 10 (payout: <=25k '
  'Finance Manager, 25k-1L CFO, >1L MD/CFO). Seeded in 0022.';

-- Generic approval requests, so any entity can enter an approval chain.
create table approval_requests (
  id                uuid primary key default gen_random_uuid(),
  activity          text not null,
  entity_type       text not null,
  entity_id         uuid not null,
  amount            numeric(18,2),

  level             smallint not null default 1,
  status            approval_status not null default 'pending',

  requested_by      uuid references users (id) on delete set null,
  requested_at      timestamptz not null default now(),
  decided_by        uuid references users (id) on delete set null,
  decided_at        timestamptz,
  decision_notes    text,

  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create index idx_approval_requests_entity on approval_requests (entity_type, entity_id);
create index idx_approval_requests_pending on approval_requests (activity, level)
  where status = 'pending';
