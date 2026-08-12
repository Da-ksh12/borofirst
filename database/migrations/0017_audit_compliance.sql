-- ═══════════════════════════════════════════════════════════════════════════
-- 0017 — AUDIT, LOGGING & COMPLIANCE
-- Ref: Phase 19 Security, Compliance & Audit Framework; Phase 17 §12
-- ═══════════════════════════════════════════════════════════════════════════
-- Everything here is APPEND-ONLY and lives in the `audit` schema so that
-- retention, privileges and (later) partitioning can be governed separately
-- from business data. Phase 19: "Audit logs should be immutable."
-- No UPDATE or DELETE policy is granted on these tables to any client role.
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══════════════════════════════════════════════════════════════════════════
-- ACTIVITY LOG  (business-level "who did what")
-- ═══════════════════════════════════════════════════════════════════════════

create table audit.activity_logs (
  id              uuid primary key default gen_random_uuid(),
  actor_user_id   uuid,
  actor_name      text,           -- denormalised: survives user deletion
  actor_role      text,
  department_id   uuid,
  org_unit_id     uuid,

  action          text not null,  -- 'created_lead', 'approved_credit', ...
  entity_type     text not null,
  entity_id       uuid,
  entity_label    text,

  description     text,
  metadata        jsonb,
  severity        audit_severity not null default 'low',

  ip_address      inet,
  user_agent      text,
  device_id       text,
  session_id      text,

  occurred_at     timestamptz not null default now()
);

create index idx_activity_logs_actor on audit.activity_logs (actor_user_id, occurred_at desc);
create index idx_activity_logs_entity on audit.activity_logs (entity_type, entity_id, occurred_at desc);
create index idx_activity_logs_action on audit.activity_logs (action, occurred_at desc);
create index idx_activity_logs_time on audit.activity_logs (occurred_at desc);
create index idx_activity_logs_severity on audit.activity_logs (severity, occurred_at desc)
  where severity in ('high','critical');

-- ═══════════════════════════════════════════════════════════════════════════
-- FIELD-LEVEL AUDIT  (before/after values)
-- Ref: Phase 19 §5 — "Previous Value / New Value"
-- ═══════════════════════════════════════════════════════════════════════════

create table audit.record_changes (
  id              bigserial primary key,
  table_name      text not null,
  -- Null for tables whose primary key is composite (e.g. role_permissions);
  -- record_key then carries the full key as JSON.
  record_id       uuid,
  record_key      jsonb,
  operation       audit_operation not null,

  -- Only the columns that actually changed, as {col: {old, new}}.
  changed_fields  jsonb,
  old_values      jsonb,
  new_values      jsonb,

  actor_user_id   uuid,
  ip_address      inet,
  occurred_at     timestamptz not null default now()
);

create index idx_record_changes_record on audit.record_changes (table_name, record_id, occurred_at desc);
create index idx_record_changes_actor on audit.record_changes (actor_user_id, occurred_at desc);
create index idx_record_changes_time on audit.record_changes (occurred_at desc);

comment on table audit.record_changes is
  'Written by the audit trigger (0019) on tables flagged for field-level '
  'auditing. bigserial rather than uuid: this is the highest-volume table in '
  'the system and benefits from a monotonic key. Candidate for monthly '
  'partitioning once volume justifies it.';

-- ═══════════════════════════════════════════════════════════════════════════
-- LOGIN HISTORY  (Ref: Phase 19 §5, §11 Security Monitoring)
-- ═══════════════════════════════════════════════════════════════════════════

create table audit.login_history (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid,
  email_attempted text,
  -- password | otp_mobile | otp_email | biometric | sso | refresh
  auth_method     text,
  succeeded       boolean not null,
  failure_reason  text,

  mfa_used        boolean not null default false,
  ip_address      inet,
  user_agent      text,
  device_id       text,
  -- Populated by the application from an IP geolocation service, if enabled.
  location_label  text,
  is_suspicious   boolean not null default false,

  session_id      text,
  logged_out_at   timestamptz,
  logout_type     text,          -- manual | timeout | forced | token_expiry

  occurred_at     timestamptz not null default now()
);

create index idx_login_history_user on audit.login_history (user_id, occurred_at desc);
create index idx_login_history_failed on audit.login_history (email_attempted, occurred_at desc)
  where not succeeded;
create index idx_login_history_suspicious on audit.login_history (occurred_at desc) where is_suspicious;

-- ═══════════════════════════════════════════════════════════════════════════
-- API / INTEGRATION LOGS  (Ref: Phase 17 §8 Integration Monitoring, §12)
-- ═══════════════════════════════════════════════════════════════════════════

create table audit.api_logs (
  id                bigserial primary key,
  request_id        uuid not null default gen_random_uuid(),

  -- Which integration, resolved from integrations (0018).
  integration_id    uuid,
  provider          text not null,
  service           text not null,       -- 'pan_verify', 'cibil_pull', 'whatsapp_send'
  environment       integration_environment not null default 'production',

  direction         text not null default 'outbound',
  http_method       text,
  endpoint          text,

  -- Ref: Phase 17 §9 — "Sensitive data masking in logs". Bodies stored here
  -- MUST already be masked by the caller; the DB does not mask retroactively.
  request_summary   jsonb,
  response_summary  jsonb,

  status            api_call_status not null,
  http_status       integer,
  duration_ms       integer check (duration_ms is null or duration_ms >= 0),
  attempt_number    smallint not null default 1,
  error_code        text,
  error_message     text,

  -- Business context
  actor_user_id     uuid,
  customer_id       uuid,
  application_id    uuid,
  partner_id        uuid,

  cost_amount       numeric(12,4),
  occurred_at       timestamptz not null default now()
);

create index idx_api_logs_provider on audit.api_logs (provider, service, occurred_at desc);
create index idx_api_logs_status on audit.api_logs (status, occurred_at desc) where status <> 'success';
create index idx_api_logs_application on audit.api_logs (application_id, occurred_at desc)
  where application_id is not null;
create index idx_api_logs_time on audit.api_logs (occurred_at desc);
create index idx_api_logs_request on audit.api_logs (request_id);

-- ═══════════════════════════════════════════════════════════════════════════
-- WEBHOOK LOGS  (inbound + outbound, with retry state)
-- Carries forward the Make.com retry behaviour from the legacy Convex system.
-- ═══════════════════════════════════════════════════════════════════════════

create table audit.webhook_logs (
  id                uuid primary key default gen_random_uuid(),
  direction         text not null default 'outbound',
  provider          text not null,
  event             text not null,
  url               text,

  payload           jsonb,
  response_body     text,
  http_status       integer,

  status            api_call_status not null default 'retrying',
  attempt_number    smallint not null default 1 check (attempt_number > 0),
  max_attempts      smallint not null default 3,
  next_retry_at     timestamptz,
  error_message     text,

  entity_type       text,
  entity_id         uuid,
  triggered_by      uuid,

  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),

  constraint webhook_logs_direction check (direction in ('inbound','outbound'))
);

create index idx_webhook_logs_retry on audit.webhook_logs (next_retry_at)
  where status = 'retrying' and next_retry_at is not null;
create index idx_webhook_logs_entity on audit.webhook_logs (entity_type, entity_id);
create index idx_webhook_logs_time on audit.webhook_logs (created_at desc);

-- ═══════════════════════════════════════════════════════════════════════════
-- CONSENT MANAGEMENT  (Ref: Phase 19 §8; DPDP Act)
-- ═══════════════════════════════════════════════════════════════════════════
-- Consent is business data, not a log: it must be queried at decision time
-- (may we pull this bureau report?), so it lives in `public`.

create table consents (
  id                uuid primary key default gen_random_uuid(),
  -- Subject giving consent
  customer_id       uuid references customers (id) on delete cascade,
  partner_id        uuid references partners (id) on delete cascade,
  user_id           uuid references users (id) on delete cascade,

  purpose           consent_purpose not null,
  is_granted        boolean not null,

  -- Ref: Phase 19 §8 — required consent record fields
  consent_text_version text not null,
  consent_text_hash text,
  -- web_form | mobile_app | otp | esign | ivr | paper | api
  capture_method    text not null,

  granted_at        timestamptz not null default now(),
  expires_at        timestamptz,
  withdrawn_at      timestamptz,
  withdrawal_reason text,

  ip_address        inet,
  user_agent        text,
  -- OTP/eSign transaction reference proving the consent event.
  proof_reference   text,

  created_at        timestamptz not null default now(),

  constraint consents_subject_present check (
    num_nonnulls(customer_id, partner_id, user_id) >= 1),
  constraint consents_capture_method check (capture_method in
    ('web_form','mobile_app','otp','esign','ivr','paper','api'))
);

create index idx_consents_customer on consents (customer_id, purpose)
  where customer_id is not null and withdrawn_at is null;
create index idx_consents_partner on consents (partner_id, purpose)
  where partner_id is not null and withdrawn_at is null;

comment on table consents is
  'Append-only in practice: a withdrawal sets withdrawn_at rather than deleting '
  'the row, because proof that consent existed at the time of a bureau pull is '
  'itself a compliance artefact.';

-- ── Deferred FKs now that consents exists ─────────────────────────────────
alter table customer_kyc add constraint fk_customer_kyc_consent
  foreign key (aadhaar_consent_id) references consents (id) on delete set null;
alter table credit_bureau_reports add constraint fk_bureau_reports_consent
  foreign key (consent_id) references consents (id) on delete set null;

-- ═══════════════════════════════════════════════════════════════════════════
-- COMPLIANCE CHECKLISTS  (Ref: Phase 19 §7 Compliance Management)
-- ═══════════════════════════════════════════════════════════════════════════

create table compliance_requirements (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid not null references companies (id) on delete restrict,
  code          text not null,
  name          text not null,
  -- customer | employee | partner | company
  applies_to    text not null,
  description   text,
  is_mandatory  boolean not null default true,
  recurrence_months integer,          -- null = one-off
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),

  constraint compliance_requirements_applies_to check (applies_to in
    ('customer','employee','partner','company'))
);

create unique index uq_compliance_requirements on compliance_requirements (company_id, code);

create table compliance_records (
  id                uuid primary key default gen_random_uuid(),
  requirement_id    uuid not null references compliance_requirements (id) on delete cascade,
  customer_id       uuid references customers (id) on delete cascade,
  employee_id       uuid references employees (id) on delete cascade,
  partner_id        uuid references partners (id) on delete cascade,

  -- pending | satisfied | overdue | waived | failed
  status            text not null default 'pending',
  satisfied_on      date,
  valid_until       date,
  evidence_document_id uuid references documents (id) on delete set null,
  verified_by       uuid references users (id) on delete set null,
  notes             text,

  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),

  constraint compliance_records_subject check (
    num_nonnulls(customer_id, employee_id, partner_id) = 1),
  constraint compliance_records_status check (status in
    ('pending','satisfied','overdue','waived','failed'))
);

create index idx_compliance_records_requirement on compliance_records (requirement_id, status);
create index idx_compliance_records_expiry on compliance_records (valid_until)
  where status = 'satisfied' and valid_until is not null;

-- ═══════════════════════════════════════════════════════════════════════════
-- SECURITY INCIDENTS  (Ref: Phase 19 §13 Incident Management)
-- ═══════════════════════════════════════════════════════════════════════════

create table security_incidents (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid not null references companies (id) on delete restrict,
  incident_number text not null,
  title           text not null,
  description     text,
  severity        audit_severity not null default 'medium',
  category        text,

  detected_at     timestamptz not null default now(),
  detected_by     uuid references users (id) on delete set null,
  -- detected | classified | contained | investigating | resolved | closed
  status          text not null default 'detected',

  contained_at    timestamptz,
  resolved_at     timestamptz,
  closed_at       timestamptz,
  root_cause      text,
  corrective_action text,
  affected_records_count integer,
  -- DPDP Act may require notifying the regulator/data principals.
  requires_notification boolean not null default false,
  notified_at     timestamptz,

  assigned_to     uuid references users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),

  constraint security_incidents_status check (status in
    ('detected','classified','contained','investigating','resolved','closed'))
);

create unique index uq_security_incidents_number on security_incidents (company_id, incident_number);
create index idx_security_incidents_open on security_incidents (severity, detected_at desc)
  where status not in ('resolved','closed');
