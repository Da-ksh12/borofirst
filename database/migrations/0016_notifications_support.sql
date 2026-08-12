-- ═══════════════════════════════════════════════════════════════════════════
-- 0016 — NOTIFICATIONS & CUSTOMER SUPPORT
-- Ref: Phase 20 §8 Notification Management; Phase 13 §Complaint Management
-- ═══════════════════════════════════════════════════════════════════════════

create table notification_templates (
  id                uuid primary key default gen_random_uuid(),
  company_id        uuid not null references companies (id) on delete restrict,
  code              text not null,
  name              text not null,
  -- Business event that fires this template.
  event_key         text not null,
  channel           notification_channel not null,
  -- Audience filter: employee | partner | customer | any
  audience          principal_type,

  subject_template  text,
  body_template     text not null,
  -- Provider-registered template id (WhatsApp/DLT SMS require pre-approval).
  provider_template_id text,
  language          text not null default 'en',

  -- Ref: Phase 19 — some notifications are contractual/regulatory and may not
  -- be disabled by user preference.
  is_mandatory      boolean not null default false,
  is_active         boolean not null default true,

  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  created_by        uuid references users (id) on delete set null,
  updated_by        uuid references users (id) on delete set null
);

create unique index uq_notification_templates on notification_templates
  (company_id, event_key, channel, language);
create index idx_notification_templates_event on notification_templates (event_key) where is_active;

comment on column notification_templates.provider_template_id is
  'WhatsApp Business and Indian DLT SMS both require templates to be registered '
  'with the provider before use. Storing the id here keeps the mapping in '
  'configuration rather than code.';

create table notifications (
  id                uuid primary key default gen_random_uuid(),
  recipient_user_id uuid not null references users (id) on delete cascade,
  template_id       uuid references notification_templates (id) on delete set null,

  event_key         text,
  title             text not null,
  body              text not null,

  -- What the notification is about, for deep-linking.
  entity_type       text,
  entity_id         uuid,
  action_url        text,
  action_label      text,

  priority          priority_level not null default 'medium',
  is_read           boolean not null default false,
  read_at           timestamptz,
  expires_at        timestamptz,

  created_at        timestamptz not null default now()
);

create index idx_notifications_recipient on notifications (recipient_user_id, created_at desc);
create index idx_notifications_unread on notifications (recipient_user_id)
  where not is_read;
create index idx_notifications_entity on notifications (entity_type, entity_id);

-- Per-channel dispatch attempts. Separate from `notifications` because one
-- logical notification fans out to in-app + WhatsApp + email, each with its
-- own delivery outcome.
create table notification_deliveries (
  id                uuid primary key default gen_random_uuid(),
  notification_id   uuid references notifications (id) on delete cascade,
  recipient_user_id uuid references users (id) on delete cascade,
  channel           notification_channel not null,
  -- Denormalised destination as sent (a later profile edit must not rewrite
  -- history of where a message actually went).
  destination       text,

  status            notification_status not null default 'queued',
  provider          text,
  provider_message_id text,
  attempt_number    smallint not null default 1 check (attempt_number > 0),
  sent_at           timestamptz,
  delivered_at      timestamptz,
  failed_at         timestamptz,
  error_code        text,
  error_message     text,
  cost_amount       numeric(12,4),

  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create index idx_notification_deliveries_notification on notification_deliveries (notification_id);
create index idx_notification_deliveries_status on notification_deliveries (status)
  where status in ('queued','failed');
create unique index uq_notification_delivery_provider on notification_deliveries
  (provider, provider_message_id) where provider_message_id is not null;

create table notification_preferences (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references users (id) on delete cascade,
  event_key     text,
  channel       notification_channel not null,
  is_enabled    boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create unique index uq_notification_preferences on notification_preferences
  (user_id, coalesce(event_key, '*'), channel);

-- ═══════════════════════════════════════════════════════════════════════════
-- SUPPORT TICKETS  (Ref: Phase 13 §Complaint Management, §Service Requests)
-- ═══════════════════════════════════════════════════════════════════════════

create table ticket_categories (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid not null references companies (id) on delete restrict,
  ticket_type   ticket_type not null,
  code          text not null,
  name          text not null,
  department_id uuid references departments (id) on delete set null,
  -- Target first-response and resolution SLAs, in working hours.
  response_sla_hours   integer,
  resolution_sla_hours integer,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create unique index uq_ticket_categories on ticket_categories (company_id, ticket_type, code);

create table tickets (
  id                uuid primary key default gen_random_uuid(),
  company_id        uuid not null references companies (id) on delete restrict,
  ticket_number     text not null,
  ticket_type       ticket_type not null,
  category_id       uuid references ticket_categories (id) on delete set null,

  -- Raiser: a customer, a partner, or an internal user.
  raised_by_user_id uuid references users (id) on delete set null,
  customer_id       uuid references customers (id) on delete set null,
  partner_id        uuid references partners (id) on delete set null,
  application_id    uuid references applications (id) on delete set null,

  subject           text not null,
  description       text,
  priority          priority_level not null default 'medium',
  status            ticket_status not null default 'open',

  assigned_to_id    uuid references employees (id) on delete set null,
  assigned_department_id uuid references departments (id) on delete set null,
  assigned_at       timestamptz,

  first_responded_at timestamptz,
  resolved_at       timestamptz,
  resolution_notes  text,
  closed_at         timestamptz,
  reopened_count    smallint not null default 0,

  -- SLA
  response_due_at   timestamptz,
  resolution_due_at timestamptz,

  -- Ref: Phase 13 §Customer KPIs
  csat_rating       smallint check (csat_rating is null or csat_rating between 1 and 5),
  csat_comment      text,

  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  created_by        uuid references users (id) on delete set null,
  updated_by        uuid references users (id) on delete set null,
  deleted_at        timestamptz,

  constraint tickets_resolution check (status <> 'resolved' or resolved_at is not null)
);

create unique index uq_tickets_number on tickets (company_id, ticket_number) where deleted_at is null;
create index idx_tickets_status on tickets (status) where deleted_at is null;
create index idx_tickets_assigned on tickets (assigned_to_id)
  where deleted_at is null and status not in ('closed','resolved');
create index idx_tickets_customer on tickets (customer_id) where deleted_at is null;
create index idx_tickets_partner on tickets (partner_id) where deleted_at is null;
create index idx_tickets_due on tickets (resolution_due_at)
  where deleted_at is null and status not in ('closed','resolved');

create table ticket_comments (
  id            uuid primary key default gen_random_uuid(),
  ticket_id     uuid not null references tickets (id) on delete cascade,
  author_user_id uuid references users (id) on delete set null,
  body          text not null,
  -- Internal notes are never shown to the customer/partner.
  is_internal   boolean not null default false,
  document_id   uuid references documents (id) on delete set null,
  created_at    timestamptz not null default now()
);

create index idx_ticket_comments_ticket on ticket_comments (ticket_id, created_at);

-- ═══════════════════════════════════════════════════════════════════════════
-- CROSS-SELL  (Ref: Phase 13 §Cross-Sell Opportunities; contract §Cross-selling)
-- ═══════════════════════════════════════════════════════════════════════════

create table cross_sell_opportunities (
  id                uuid primary key default gen_random_uuid(),
  customer_id       uuid not null references customers (id) on delete cascade,
  -- The disbursed loan that triggered the opportunity.
  source_application_id uuid references applications (id) on delete set null,
  product_id        uuid not null references products (id) on delete restrict,

  -- system_rule | manual | campaign
  origin            text not null default 'system_rule',
  rule_note         text,
  score             smallint check (score is null or score between 0 and 100),

  assigned_to_id    uuid references employees (id) on delete set null,
  -- identified | contacted | interested | converted | declined | expired
  status            text not null default 'identified',
  converted_application_id uuid references applications (id) on delete set null,
  declined_reason   text,
  expires_on        date,

  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  created_by        uuid references users (id) on delete set null,

  constraint cross_sell_origin check (origin in ('system_rule','manual','campaign')),
  constraint cross_sell_status check (status in
    ('identified','contacted','interested','converted','declined','expired')),
  constraint cross_sell_converted check (
    status <> 'converted' or converted_application_id is not null)
);

create index idx_cross_sell_customer on cross_sell_opportunities (customer_id);
create index idx_cross_sell_open on cross_sell_opportunities (assigned_to_id)
  where status in ('identified','contacted','interested');
