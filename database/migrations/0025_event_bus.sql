-- ═══════════════════════════════════════════════════════════════════════════
-- 0025 — EVENT BUS
-- Phase 06 · Step 1
-- ═══════════════════════════════════════════════════════════════════════════
--
-- ── THE PATTERN: TRANSACTIONAL OUTBOX ────────────────────────────────────────
-- `emit_event()` writes to `domain_events` inside the SAME transaction as the
-- business change that caused it. Either both commit or neither does.
--
-- This is what makes the engine a genuine replacement for Make.com. A webhook
-- fired from application code after a COMMIT can be lost — the process dies,
-- the network drops, the remote 500s — and nothing knows. An outbox row cannot
-- be lost: it is part of the same write. A worker then fans it out to
-- subscribers with retry and back-off.
--
-- Consequence: emitting an event NEVER performs I/O. It inserts a row. All
-- delivery happens asynchronously, so a slow WhatsApp API can never slow down
-- (or roll back) a loan disbursement.
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══════════════════════════════════════════════════════════════════════════
-- 1. EVENT TYPE REGISTRY  (configuration, not an enum)
-- ═══════════════════════════════════════════════════════════════════════════
-- An enum would require ALTER TYPE + a release for every new business event.
-- Phase 06 forbids hardcoding; the catalogue is data.

create table event_types (
  id              uuid primary key default gen_random_uuid(),
  -- Dotted, past-tense: 'lead.created', 'application.credit_approved'
  code            text not null unique,
  name            text not null,
  description     text,
  -- Owning domain: lead | customer | partner | application | document | credit
  -- | banking | finance | task | iam | system
  domain          text not null,
  -- Which entity the payload's entity_id refers to.
  entity_type     text,

  -- JSON Schema for the payload. Validated by the emitter in strict mode.
  payload_schema  jsonb,

  -- Realtime broadcast: should subscribed clients be pushed this event?
  is_broadcast    boolean not null default false,
  -- Retained for this long in domain_events before archival.
  retention_days  integer,

  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),

  constraint event_types_code_format check (code ~ '^[a-z_]+\.[a-z_]+$'),
  constraint event_types_domain check (domain in (
    'lead','customer','partner','application','document','credit','operations',
    'banking','legal','technical','finance','task','workflow','approval',
    'assignment','comment','iam','system','notification'))
);

create index idx_event_types_domain on event_types (domain) where is_active;

-- ═══════════════════════════════════════════════════════════════════════════
-- 2. DOMAIN EVENTS  (append-only outbox — the source of truth for "what happened")
-- ═══════════════════════════════════════════════════════════════════════════

create table domain_events (
  id                bigserial primary key,
  event_id          uuid not null default gen_random_uuid() unique,
  event_type_id     uuid not null references event_types (id) on delete restrict,
  event_code        text not null,          -- denormalised: survives type rename

  -- What it happened to
  entity_type       text not null,
  entity_id         uuid,
  -- Secondary subject, e.g. the application a document belongs to.
  parent_entity_type text,
  parent_entity_id  uuid,

  -- Who caused it. Null for system-generated events.
  actor_user_id     uuid references users (id) on delete set null,
  actor_role        text,
  on_behalf_of_user_id uuid references users (id) on delete set null,

  -- Business context, captured at emit time so downstream handlers need no joins.
  company_id        uuid references companies (id) on delete set null,
  org_unit_id       uuid references org_units (id) on delete set null,
  department_id     uuid references departments (id) on delete set null,

  payload           jsonb not null default '{}',
  -- Prior state, when the event represents a change.
  previous_state    jsonb,

  -- Causation / correlation: lets a whole cascade be traced to its origin.
  correlation_id    uuid,
  causation_event_id uuid,

  -- Idempotency: a caller may supply a key to make retries safe.
  idempotency_key   text,

  occurred_at       timestamptz not null default now(),

  -- Dispatch state. The worker claims rows with FOR UPDATE SKIP LOCKED.
  -- pending | dispatching | dispatched | failed | skipped
  dispatch_status   text not null default 'pending',
  dispatched_at     timestamptz,
  subscriber_count  integer,

  constraint domain_events_dispatch_status check (dispatch_status in
    ('pending','dispatching','dispatched','failed','skipped'))
);

create index idx_domain_events_pending on domain_events (occurred_at)
  where dispatch_status = 'pending';
create index idx_domain_events_entity on domain_events (entity_type, entity_id, occurred_at desc);
create index idx_domain_events_code on domain_events (event_code, occurred_at desc);
create index idx_domain_events_actor on domain_events (actor_user_id, occurred_at desc);
create index idx_domain_events_correlation on domain_events (correlation_id)
  where correlation_id is not null;
create index idx_domain_events_occurred on domain_events (occurred_at desc);
create unique index uq_domain_events_idempotency on domain_events (event_code, idempotency_key)
  where idempotency_key is not null;
create index idx_domain_events_payload on domain_events using gin (payload);

comment on table domain_events is
  'Append-only outbox. Written in the same transaction as the business change, '
  'so an event can never be lost. bigserial rather than uuid PK: this is a '
  'high-volume, insert-heavy, strictly-ordered log. Partition by month once '
  'volume justifies it.';

-- ═══════════════════════════════════════════════════════════════════════════
-- 3. SUBSCRIPTIONS  (which handler reacts to which event)
-- ═══════════════════════════════════════════════════════════════════════════

create table event_subscriptions (
  id                uuid primary key default gen_random_uuid(),
  code              text not null unique,
  name              text not null,
  description       text,

  -- Matching. `event_pattern` supports a trailing wildcard: 'application.*'.
  event_pattern     text not null,
  -- Extra predicate evaluated against the payload, e.g.
  -- {"product_category": "HL"} — all keys must match.
  payload_filter    jsonb,

  -- What to run.
  -- workflow_advance | notification | task_create | timeline_write
  -- | webhook | edge_function | sql_function | realtime_broadcast
  handler_type      text not null,
  handler_ref       text not null,
  handler_config    jsonb not null default '{}',

  -- Ordering when several subscriptions match. Lower runs first.
  priority          integer not null default 100,
  -- Halt the remaining subscribers if this one fails.
  is_blocking       boolean not null default false,

  max_attempts      smallint not null default 3 check (max_attempts >= 1),
  -- Back-off seconds per attempt; last value repeats.
  retry_backoff_seconds integer[] not null default '{30,300,1800}',
  timeout_seconds   integer not null default 30,

  is_active         boolean not null default true,

  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  created_by        uuid references users (id) on delete set null,
  updated_by        uuid references users (id) on delete set null,

  constraint event_subscriptions_handler_type check (handler_type in
    ('workflow_advance','notification','task_create','timeline_write',
     'webhook','edge_function','sql_function','realtime_broadcast','assignment')),
  constraint event_subscriptions_pattern check (
    event_pattern ~ '^[a-z_]+\.([a-z_]+|\*)$' or event_pattern = '*')
);

create index idx_event_subscriptions_pattern on event_subscriptions (event_pattern)
  where is_active;
create index idx_event_subscriptions_priority on event_subscriptions (priority)
  where is_active;

comment on column event_subscriptions.is_blocking is
  'A blocking subscriber that fails halts the rest for that event. Use for '
  'ordering-critical chains (write the timeline before notifying about it); '
  'leave false for independent side-effects so one failing channel does not '
  'suppress the others.';

-- ═══════════════════════════════════════════════════════════════════════════
-- 4. DELIVERIES  (one row per event × subscription, with retry state)
-- ═══════════════════════════════════════════════════════════════════════════

create table event_deliveries (
  id                bigserial primary key,
  event_id          uuid not null,
  domain_event_id   bigint not null references domain_events (id) on delete cascade,
  subscription_id   uuid not null references event_subscriptions (id) on delete cascade,

  -- pending | running | succeeded | failed | dead | skipped
  status            text not null default 'pending',
  attempt_number    smallint not null default 0,
  max_attempts      smallint not null default 3,
  next_attempt_at   timestamptz not null default now(),

  started_at        timestamptz,
  completed_at      timestamptz,
  duration_ms       integer,

  result            jsonb,
  error_code        text,
  error_message     text,

  -- Worker lease, so a crashed worker's rows become claimable again.
  locked_by         text,
  locked_at         timestamptz,

  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),

  constraint event_deliveries_status check (status in
    ('pending','running','succeeded','failed','dead','skipped'))
);

create unique index uq_event_delivery on event_deliveries (domain_event_id, subscription_id);
create index idx_event_deliveries_due on event_deliveries (next_attempt_at)
  where status in ('pending','failed');
create index idx_event_deliveries_event on event_deliveries (domain_event_id);
create index idx_event_deliveries_dead on event_deliveries (created_at desc)
  where status = 'dead';

comment on index idx_event_deliveries_dead is
  'Dead-letter queue. A row here means a side-effect never happened and a human '
  'must decide. Monitor this count — it is the health metric for the engine.';

-- ═══════════════════════════════════════════════════════════════════════════
-- 5. emit_event()  — the single entry point
-- ═══════════════════════════════════════════════════════════════════════════
-- Called from triggers, RPCs and Edge Functions. Never performs I/O.

create or replace function emit_event(
  p_event_code        text,
  p_entity_type       text,
  p_entity_id         uuid  default null,
  p_payload           jsonb default '{}',
  p_previous_state    jsonb default null,
  p_parent_entity_type text default null,
  p_parent_entity_id  uuid  default null,
  p_correlation_id    uuid  default null,
  p_causation_event_id uuid default null,
  p_idempotency_key   text  default null,
  p_actor_user_id     uuid  default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_type      event_types%rowtype;
  v_actor     uuid;
  v_event_id  uuid;
  v_domain_id bigint;
  v_org       uuid;
  v_dept      uuid;
  v_company   uuid;
  v_role      text;
  v_subs      integer := 0;
begin
  select * into v_type from event_types where code = p_event_code and is_active;
  if not found then
    raise exception 'Unknown or inactive event type: %', p_event_code
      using errcode = 'P0002',
            hint = 'Register it in event_types before emitting.';
  end if;

  -- Actor: explicit argument wins, then the session GUC, then auth.uid().
  v_actor := coalesce(
    p_actor_user_id,
    nullif(current_setting('app.current_user_id', true), '')::uuid,
    auth_user_id()
  );

  if v_actor is not null then
    select e.org_unit_id, e.department_id, e.company_id
      into v_org, v_dept, v_company
    from employees e where e.user_id = v_actor and e.deleted_at is null
    limit 1;

    select r.code into v_role
    from user_roles ur join roles r on r.id = ur.role_id
    where ur.user_id = v_actor
      and (ur.valid_until is null or ur.valid_until > now())
    order by case r.scope_level
      when 'company' then 1 when 'department' then 2 when 'branch' then 3
      when 'team' then 4 else 5 end
    limit 1;
  end if;

  if v_company is null then
    select id into v_company from companies where deleted_at is null
    order by created_at limit 1;
  end if;

  -- Idempotency: return the existing event rather than creating a duplicate.
  if p_idempotency_key is not null then
    select de.event_id into v_event_id
    from domain_events de
    where de.event_code = p_event_code and de.idempotency_key = p_idempotency_key;
    if found then
      return v_event_id;
    end if;
  end if;

  insert into domain_events (
    event_type_id, event_code, entity_type, entity_id,
    parent_entity_type, parent_entity_id,
    actor_user_id, actor_role, company_id, org_unit_id, department_id,
    payload, previous_state, correlation_id, causation_event_id, idempotency_key
  ) values (
    v_type.id, p_event_code, p_entity_type, p_entity_id,
    p_parent_entity_type, p_parent_entity_id,
    v_actor, v_role, v_company, v_org, v_dept,
    coalesce(p_payload, '{}'), p_previous_state,
    -- An event with no correlation starts its own chain.
    coalesce(p_correlation_id, gen_random_uuid()),
    p_causation_event_id, p_idempotency_key
  )
  returning id, event_id into v_domain_id, v_event_id;

  -- Fan out to matching subscriptions, in the SAME transaction. The delivery
  -- rows are therefore as durable as the event itself.
  insert into event_deliveries (
    event_id, domain_event_id, subscription_id, max_attempts, next_attempt_at
  )
  select v_event_id, v_domain_id, s.id, s.max_attempts, now()
  from event_subscriptions s
  where s.is_active
    and (
      s.event_pattern = '*'
      or s.event_pattern = p_event_code
      or (s.event_pattern like '%.*'
          and split_part(s.event_pattern, '.', 1) = split_part(p_event_code, '.', 1))
    )
    and (
      s.payload_filter is null
      or coalesce(p_payload, '{}') @> s.payload_filter
    );

  get diagnostics v_subs = row_count;

  update domain_events
     set subscriber_count = v_subs,
         dispatch_status  = case when v_subs = 0 then 'skipped' else 'pending' end,
         dispatched_at    = case when v_subs = 0 then now() else null end
   where id = v_domain_id;

  return v_event_id;
end;
$$;

comment on function emit_event is
  'Single entry point for the event bus. Inserts the event and its delivery '
  'rows in the caller''s transaction — no I/O, no network, no possibility of '
  'a lost event. Delivery is performed asynchronously by claim_event_deliveries().';

-- ═══════════════════════════════════════════════════════════════════════════
-- 6. WORKER API
-- ═══════════════════════════════════════════════════════════════════════════

-- Claim a batch of due deliveries. FOR UPDATE SKIP LOCKED makes this safe for
-- any number of concurrent workers without a distributed lock.
create or replace function claim_event_deliveries(
  p_worker_id text,
  p_batch_size integer default 20
)
returns table (
  delivery_id     bigint,
  event_id        uuid,
  event_code      text,
  entity_type     text,
  entity_id       uuid,
  payload         jsonb,
  previous_state  jsonb,
  actor_user_id   uuid,
  correlation_id  uuid,
  handler_type    text,
  handler_ref     text,
  handler_config  jsonb,
  attempt_number  smallint,
  max_attempts    smallint
)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  return query
  -- 1. Claim: lock only the delivery rows, skipping any another worker holds.
  with claimed as (
    select d.id, d.domain_event_id, d.subscription_id
    from event_deliveries d
    join event_subscriptions s on s.id = d.subscription_id
    where d.status in ('pending','failed')
      and d.next_attempt_at <= now()
      and d.attempt_number < d.max_attempts
      and s.is_active
    order by d.next_attempt_at, d.id
    limit p_batch_size
    for update of d skip locked
  ),
  -- 2. Mark them running, returning what the worker needs to look them up.
  marked as (
    update event_deliveries d
       set status         = 'running',
           attempt_number = d.attempt_number + 1,
           started_at     = now(),
           locked_by      = p_worker_id,
           locked_at      = now()
      from claimed c
     where d.id = c.id
    returning d.id, d.domain_event_id, d.subscription_id,
              d.attempt_number, d.max_attempts
  )
  -- 3. Join out the event and handler detail.
  select
    m.id, de.event_id, de.event_code, de.entity_type, de.entity_id,
    de.payload, de.previous_state, de.actor_user_id, de.correlation_id,
    s.handler_type, s.handler_ref, s.handler_config,
    m.attempt_number, m.max_attempts
  from marked m
  join domain_events de       on de.id = m.domain_event_id
  join event_subscriptions s  on s.id  = m.subscription_id;
end;
$$;

-- Report the outcome of one delivery attempt.
create or replace function complete_event_delivery(
  p_delivery_id bigint,
  p_succeeded   boolean,
  p_result      jsonb default null,
  p_error_code  text default null,
  p_error_message text default null
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_row     event_deliveries%rowtype;
  v_backoff integer[];
  v_delay   integer;
begin
  select * into v_row from event_deliveries where id = p_delivery_id for update;
  if not found then
    raise exception 'Unknown delivery %', p_delivery_id using errcode = 'P0002';
  end if;

  if p_succeeded then
    update event_deliveries
       set status = 'succeeded',
           completed_at = now(),
           duration_ms = extract(epoch from (now() - started_at))::integer * 1000,
           result = p_result,
           locked_by = null, locked_at = null
     where id = p_delivery_id;
  else
    select s.retry_backoff_seconds into v_backoff
    from event_subscriptions s where s.id = v_row.subscription_id;

    -- Exhausted: move to the dead-letter queue. A human must intervene.
    if v_row.attempt_number >= v_row.max_attempts then
      update event_deliveries
         set status = 'dead',
             completed_at = now(),
             error_code = p_error_code,
             error_message = p_error_message,
             locked_by = null, locked_at = null
       where id = p_delivery_id;
    else
      v_delay := coalesce(
        v_backoff[least(v_row.attempt_number, array_length(v_backoff, 1))],
        300);
      update event_deliveries
         set status = 'failed',
             next_attempt_at = now() + make_interval(secs => v_delay),
             error_code = p_error_code,
             error_message = p_error_message,
             locked_by = null, locked_at = null
       where id = p_delivery_id;
    end if;
  end if;

  -- Mark the parent event dispatched once nothing is outstanding.
  update domain_events de
     set dispatch_status = 'dispatched', dispatched_at = now()
   where de.id = v_row.domain_event_id
     and not exists (
       select 1 from event_deliveries d
       where d.domain_event_id = de.id
         and d.status in ('pending','running','failed')
     );
end;
$$;

-- Release deliveries whose worker died mid-flight.
create or replace function reclaim_stale_deliveries(p_stale_minutes integer default 10)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_count integer;
begin
  update event_deliveries
     set status = 'failed',
         next_attempt_at = now(),
         locked_by = null, locked_at = null,
         error_code = 'worker_timeout',
         error_message = format('Reclaimed after %s minutes', p_stale_minutes)
   where status = 'running'
     and locked_at < now() - make_interval(mins => p_stale_minutes);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Manual replay of a dead delivery, after the underlying fault is fixed.
create or replace function replay_event_delivery(p_delivery_id bigint)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  update event_deliveries
     set status = 'pending',
         attempt_number = 0,
         next_attempt_at = now(),
         error_code = null, error_message = null,
         locked_by = null, locked_at = null
   where id = p_delivery_id and status = 'dead';

  if not found then
    raise exception 'Delivery % is not in the dead-letter queue', p_delivery_id
      using errcode = 'P0002';
  end if;
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 7. HEALTH VIEW
-- ═══════════════════════════════════════════════════════════════════════════

create or replace view v_event_bus_health as
select
  (select count(*) from domain_events where dispatch_status = 'pending')      as events_pending,
  (select count(*) from event_deliveries where status = 'pending')            as deliveries_pending,
  (select count(*) from event_deliveries where status = 'running')            as deliveries_running,
  (select count(*) from event_deliveries where status = 'failed')             as deliveries_retrying,
  (select count(*) from event_deliveries where status = 'dead')               as deliveries_dead,
  (select count(*) from event_deliveries
     where status = 'running' and locked_at < now() - interval '10 minutes')  as deliveries_stale,
  (select max(occurred_at) from domain_events)                                as last_event_at,
  (select round(avg(duration_ms)) from event_deliveries
     where status = 'succeeded' and completed_at > now() - interval '1 hour') as avg_duration_ms_1h;

comment on view v_event_bus_health is
  'Operational dashboard for the engine. deliveries_dead > 0 means a business '
  'side-effect did not happen and needs a human.';

-- ═══════════════════════════════════════════════════════════════════════════
-- 8. SCHEDULED JOBS
-- ═══════════════════════════════════════════════════════════════════════════

insert into scheduled_jobs (code, name, description, cron_expression, handler, is_enabled)
values
  ('dispatch_events', 'Dispatch pending events',
   'Claims and delivers due event_deliveries.',
   '* * * * *', 'edge:event-worker', true),
  ('reclaim_stale_deliveries', 'Reclaim stale deliveries',
   'Requeues deliveries whose worker died.',
   '*/5 * * * *', 'sql:reclaim_stale_deliveries', true)
on conflict (code) do nothing;

-- ═══════════════════════════════════════════════════════════════════════════
-- 9. GRANTS
-- ═══════════════════════════════════════════════════════════════════════════

grant execute on function emit_event(text,text,uuid,jsonb,jsonb,text,uuid,uuid,uuid,text,uuid)
  to authenticated;
grant select on v_event_bus_health to authenticated;

-- Worker API is service_role only.
revoke execute on function claim_event_deliveries(text,integer) from public, anon, authenticated;
revoke execute on function complete_event_delivery(bigint,boolean,jsonb,text,text) from public, anon, authenticated;
revoke execute on function reclaim_stale_deliveries(integer) from public, anon, authenticated;
revoke execute on function replay_event_delivery(bigint) from public, anon, authenticated;
