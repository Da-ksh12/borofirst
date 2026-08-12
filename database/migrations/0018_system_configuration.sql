-- ═══════════════════════════════════════════════════════════════════════════
-- 0018 — SYSTEM CONFIGURATION, INTEGRATIONS, JOBS & REPORTING
-- Ref: Phase 20 Enterprise Administration Console; Phase 17 §13; Phase 16 MIS
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══════════════════════════════════════════════════════════════════════════
-- SETTINGS  (Ref: Phase 20 §System Parameters)
-- ═══════════════════════════════════════════════════════════════════════════

create table settings (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid references companies (id) on delete cascade,
  -- Null org_unit = company-wide; set = branch-level override.
  org_unit_id     uuid references org_units (id) on delete cascade,

  category        text not null,
  key             text not null,
  value           jsonb not null,
  data_type       text not null default 'string',
  description     text,

  -- Ref: Phase 20 §12 — critical settings require approval before taking effect.
  is_sensitive    boolean not null default false,
  requires_approval boolean not null default false,

  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  created_by      uuid references users (id) on delete set null,
  updated_by      uuid references users (id) on delete set null,

  constraint settings_data_type check (data_type in
    ('string','number','boolean','json','date','duration'))
);

create unique index uq_settings on settings (
  coalesce(company_id,  '00000000-0000-0000-0000-000000000000'::uuid),
  coalesce(org_unit_id, '00000000-0000-0000-0000-000000000000'::uuid),
  category, key);
create index idx_settings_category on settings (category, key);

-- Ref: Phase 20 §12 Audit Configuration — configuration changes are versioned
-- and, for critical keys, approved before becoming effective.
create table setting_change_requests (
  id              uuid primary key default gen_random_uuid(),
  setting_id      uuid references settings (id) on delete cascade,
  category        text not null,
  key             text not null,
  old_value       jsonb,
  new_value       jsonb not null,
  reason          text,
  status          approval_status not null default 'pending',
  requested_by    uuid references users (id) on delete set null,
  requested_at    timestamptz not null default now(),
  approved_by     uuid references users (id) on delete set null,
  approved_at     timestamptz,
  applied_at      timestamptz
);

create index idx_setting_change_requests_pending on setting_change_requests (status)
  where status = 'pending';

create table feature_flags (
  id            uuid primary key default gen_random_uuid(),
  code          text not null unique,
  name          text not null,
  description   text,
  is_enabled    boolean not null default false,
  -- Optional targeting: enable for specific roles/org units only.
  enabled_for_roles uuid[] not null default '{}',
  enabled_for_org_units uuid[] not null default '{}',
  rollout_percent smallint check (rollout_percent is null or rollout_percent between 0 and 100),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  updated_by    uuid references users (id) on delete set null
);

-- ═══════════════════════════════════════════════════════════════════════════
-- INTEGRATIONS  (Ref: Phase 17 §13 Administration)
-- ═══════════════════════════════════════════════════════════════════════════
-- "No source code changes should be required to switch providers."
--
-- SECRETS ARE NOT STORED IN THIS TABLE. Only a reference to the secret's name
-- in the platform secret store (Supabase Edge Function secrets / Vault) is
-- kept, so a database dump never leaks live API credentials.

create table integrations (
  id                uuid primary key default gen_random_uuid(),
  company_id        uuid not null references companies (id) on delete restrict,
  -- kyc_pan | kyc_aadhaar | ckyc | credit_bureau | bank_verification | ocr
  -- | esign | sms | whatsapp | email | payment | payout | maps | lender_api
  category          text not null,
  provider          text not null,
  display_name      text not null,

  environment       integration_environment not null default 'production',
  base_url          text,
  -- Names of secrets in the platform secret store; NEVER the secrets themselves.
  credential_ref    text,

  timeout_ms        integer not null default 15000 check (timeout_ms > 0),
  max_retries       smallint not null default 3 check (max_retries >= 0),
  retry_backoff_ms  integer not null default 30000,
  rate_limit_per_minute integer,

  -- Provider fail-over ordering within a category (Ref: Phase 17 "Provider
  -- priority", "Failover support").
  priority          smallint not null default 100,
  is_enabled        boolean not null default false,

  -- Circuit breaker state (Ref: Phase 17 §Reliability)
  is_circuit_open   boolean not null default false,
  circuit_opened_at timestamptz,
  consecutive_failures integer not null default 0,

  health_checked_at timestamptz,
  is_healthy        boolean,

  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  created_by        uuid references users (id) on delete set null,
  updated_by        uuid references users (id) on delete set null,

  constraint integrations_category check (category in
    ('kyc_pan','kyc_aadhaar','ckyc','credit_bureau','bank_verification','ocr',
     'esign','sms','whatsapp','email','payment','payout','maps','lender_api','other'))
);

create unique index uq_integrations on integrations (company_id, category, provider, environment);
create index idx_integrations_active on integrations (category, priority) where is_enabled;

comment on column integrations.credential_ref is
  'Reference (name) of the secret in the platform secret store. Storing live '
  'API keys in the database would place them in every backup and read replica; '
  'Phase 19 §Secrets management forbids it.';

-- ── Deferred FK from 0017 ──────────────────────────────────────────────────
alter table audit.api_logs add constraint fk_api_logs_integration
  foreign key (integration_id) references integrations (id) on delete set null;

-- ═══════════════════════════════════════════════════════════════════════════
-- COMPANY BANK ACCOUNTS  (where lender payouts land, and payouts are made from)
-- ═══════════════════════════════════════════════════════════════════════════

create table company_bank_accounts (
  id                  uuid primary key default gen_random_uuid(),
  company_id          uuid not null references companies (id) on delete restrict,
  account_name        text not null,
  bank_name           text not null,
  branch_name         text,
  account_number      text not null,
  ifsc_code           text not null,
  account_type        text,
  -- current | escrow | payout | collection
  purpose             text not null default 'current',
  ledger_account_id   uuid references ledger_accounts (id) on delete set null,
  is_primary          boolean not null default false,
  is_active           boolean not null default true,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  deleted_at          timestamptz,

  constraint company_bank_ifsc check (ifsc_code ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
  constraint company_bank_purpose check (purpose in ('current','escrow','payout','collection'))
);

create unique index uq_company_bank_primary on company_bank_accounts (company_id)
  where is_primary and deleted_at is null;

alter table lender_receipts add constraint fk_lender_receipts_bank_account
  foreign key (bank_account_id) references company_bank_accounts (id) on delete set null;

-- ═══════════════════════════════════════════════════════════════════════════
-- SCHEDULED JOBS  (Ref: Phase 20 §9 Scheduler & Automation)
-- ═══════════════════════════════════════════════════════════════════════════
-- Supabase provides no durable job scheduler; these rows are the job registry
-- driven by pg_cron (see docs/17-database-schema.md §Scheduler).

create table scheduled_jobs (
  id                uuid primary key default gen_random_uuid(),
  code              text not null unique,
  name              text not null,
  description       text,
  -- Standard cron expression, interpreted in the company timezone.
  cron_expression   text not null,
  timezone          text not null default 'Asia/Kolkata',
  handler           text not null,        -- edge function name or SQL routine
  payload           jsonb,
  timeout_seconds   integer not null default 300,
  max_retries       smallint not null default 2,
  is_enabled        boolean not null default true,
  last_run_at       timestamptz,
  next_run_at       timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create index idx_scheduled_jobs_due on scheduled_jobs (next_run_at) where is_enabled;

create table job_runs (
  id                uuid primary key default gen_random_uuid(),
  scheduled_job_id  uuid references scheduled_jobs (id) on delete cascade,
  job_code          text not null,
  -- running | succeeded | failed | timed_out | cancelled
  status            text not null default 'running',
  started_at        timestamptz not null default now(),
  finished_at       timestamptz,
  duration_ms       integer,
  attempt_number    smallint not null default 1,
  records_processed integer,
  error_message     text,
  output            jsonb,

  constraint job_runs_status check (status in
    ('running','succeeded','failed','timed_out','cancelled'))
);

create index idx_job_runs_job on job_runs (scheduled_job_id, started_at desc);
create index idx_job_runs_failed on job_runs (started_at desc) where status in ('failed','timed_out');

-- Generic durable work queue. This is the replacement for Convex's
-- ctx.scheduler.runAfter (see PHASE_03_MIGRATION_REPORT §2.1) — a worker
-- polls due rows, so retries survive a process restart.
create table job_queue (
  id                uuid primary key default gen_random_uuid(),
  queue             text not null default 'default',
  job_type          text not null,
  payload           jsonb not null default '{}',

  run_after         timestamptz not null default now(),
  attempt_number    smallint not null default 0,
  max_attempts      smallint not null default 3,
  -- queued | processing | succeeded | failed | dead
  status            text not null default 'queued',
  locked_at         timestamptz,
  locked_by         text,
  last_error        text,

  entity_type       text,
  entity_id         uuid,

  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),

  constraint job_queue_status check (status in
    ('queued','processing','succeeded','failed','dead'))
);

create index idx_job_queue_ready on job_queue (queue, run_after)
  where status = 'queued';
create index idx_job_queue_entity on job_queue (entity_type, entity_id);

comment on table job_queue is
  'Durable work queue with exponential back-off. Replaces the Convex scheduler; '
  'a worker (pg_cron or an Edge Function) claims rows with FOR UPDATE SKIP '
  'LOCKED so multiple workers can run safely.';

-- ═══════════════════════════════════════════════════════════════════════════
-- REPORTING  (Ref: Phase 16 MIS/BI; Phase 20 §11 Report Configuration)
-- ═══════════════════════════════════════════════════════════════════════════

create table report_definitions (
  id                uuid primary key default gen_random_uuid(),
  company_id        uuid not null references companies (id) on delete restrict,
  code              text not null,
  name              text not null,
  description       text,
  -- sales | credit | operations | banking | legal | technical | finance
  -- | partner | hr | compliance | executive
  module            text not null,
  -- The stored query or view this report reads. Never raw user SQL.
  source_view       text,
  default_filters   jsonb,
  available_columns jsonb,
  -- Which permission a user must hold to run it.
  required_permission_id uuid references permissions (id) on delete set null,
  is_active         boolean not null default true,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  created_by        uuid references users (id) on delete set null
);

create unique index uq_report_definitions on report_definitions (company_id, code);
create index idx_report_definitions_module on report_definitions (module) where is_active;

create table report_schedules (
  id                uuid primary key default gen_random_uuid(),
  report_definition_id uuid not null references report_definitions (id) on delete cascade,
  name              text not null,
  cron_expression   text not null,
  filters           jsonb,
  -- pdf | excel | csv
  export_format     text not null default 'excel',
  recipient_user_ids uuid[] not null default '{}',
  recipient_emails  text[] not null default '{}',
  is_enabled        boolean not null default true,
  last_run_at       timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  created_by        uuid references users (id) on delete set null,

  constraint report_schedules_format check (export_format in ('pdf','excel','csv'))
);

create index idx_report_schedules_enabled on report_schedules (report_definition_id) where is_enabled;

-- Generated report artefacts (stored in the `reports` bucket).
create table report_runs (
  id                uuid primary key default gen_random_uuid(),
  report_definition_id uuid references report_definitions (id) on delete set null,
  report_schedule_id uuid references report_schedules (id) on delete set null,
  requested_by      uuid references users (id) on delete set null,
  filters           jsonb,
  -- running | succeeded | failed
  status            text not null default 'running',
  row_count         integer,
  document_id       uuid references documents (id) on delete set null,
  started_at        timestamptz not null default now(),
  finished_at       timestamptz,
  error_message     text,

  constraint report_runs_status check (status in ('running','succeeded','failed'))
);

create index idx_report_runs_definition on report_runs (report_definition_id, started_at desc);
create index idx_report_runs_user on report_runs (requested_by, started_at desc);

-- ═══════════════════════════════════════════════════════════════════════════
-- NUMBER SERIES  (lead / application / invoice / payout numbering)
-- ═══════════════════════════════════════════════════════════════════════════
-- Business identifiers must be gapless-ish, prefixed and per-financial-year.
-- A dedicated table with row-level locking is used rather than a sequence
-- because sequences are not transactional and cannot be reset per year.

create table number_series (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid not null references companies (id) on delete cascade,
  -- lead | application | invoice | payout | ticket | query | customer
  -- | partner | employee | property | disbursement
  series_type     text not null,
  prefix          text not null default '',
  suffix          text not null default '',
  financial_year  text,
  -- Optional per-branch series.
  org_unit_id     uuid references org_units (id) on delete cascade,
  padding         smallint not null default 6 check (padding between 1 and 12),
  current_value   bigint not null default 0 check (current_value >= 0),
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create unique index uq_number_series on number_series (
  company_id, series_type,
  coalesce(financial_year, ''),
  coalesce(org_unit_id, '00000000-0000-0000-0000-000000000000'::uuid));
