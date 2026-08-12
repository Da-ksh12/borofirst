-- ═══════════════════════════════════════════════════════════════════════════
-- 0030 — NOTIFICATION ENGINE, FILE EVENTS, ACTIVITY FEED, BUSINESS ERRORS
-- Phase 06 · Steps 7, 9, 13, 14
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══════════════════════════════════════════════════════════════════════════
-- PART A — BUSINESS ERROR REGISTRY  (Step 14)
-- ═══════════════════════════════════════════════════════════════════════════
-- Business failures need stable, documented codes. A raw Postgres message is
-- not something a UI can branch on or a support engineer can search for.

create table business_error_codes (
  code            text primary key,
  http_status     integer not null default 400,
  sqlstate        text not null default '22023',
  -- Message shown to the end user. Must never leak internals.
  user_message    text not null,
  -- Guidance for the developer or support engineer.
  developer_hint  text,
  category        text not null,
  is_retryable    boolean not null default false,
  created_at      timestamptz not null default now(),

  constraint business_error_category check (category in
    ('authorization','validation','workflow','status','assignment',
     'approval','concurrency','configuration','integration','rollback'))
);

insert into business_error_codes (code, http_status, sqlstate, user_message, developer_hint, category, is_retryable)
values
  ('PERMISSION_DENIED',        403, '42501', 'You do not have permission to perform this action.', 'Check has_permission() for the required resource.action.', 'authorization', false),
  ('ROLE_DENIED',              403, '42501', 'Your role may not perform this action.',            'status_transitions.allowed_role_codes excluded the caller.', 'authorization', false),
  ('NOT_OWNER',                403, '42501', 'You are not assigned to this record.',              'RLS or can_access_case() denied.',                          'authorization', false),
  ('INVALID_STATUS_TRANSITION',422,'22023', 'This status change is not allowed.',                'No matching row in status_transitions.',                    'status',        false),
  ('REASON_REQUIRED',          422, '23514', 'A reason is required for this action.',            'The transition sets requires_reason.',                      'validation',    false),
  ('CONDITION_NOT_MET',        422, '22023', 'The preconditions for this action are not met.',    'wf_evaluate_condition() returned false.',                   'workflow',      false),
  ('WORKFLOW_BLOCKED',         409, '22023', 'This case cannot move forward yet.',               'A blocking task or approval is outstanding.',               'workflow',      true),
  ('NO_SUCH_TRANSITION',       422, '22023', 'That step is not available from here.',            'Declare it in workflow_transitions.',                       'workflow',      false),
  ('DUPLICATE_ACTION',         409, '23505', 'This action has already been performed.',          'Unique constraint or idempotency key hit.',                 'concurrency',   false),
  ('CONCURRENT_UPDATE',        409, '40001', 'Someone else changed this record. Please reload.',  'Serialisation failure or stale row version.',               'concurrency',   true),
  ('INVALID_ASSIGNMENT',       422, '22023', 'That assignment is not valid.',                    'Exactly one assignment target is required.',                'assignment',    false),
  ('ALREADY_ASSIGNED',         409, '23505', 'This record is already assigned.',                 'uq_assignment_active prevents two live owners.',            'assignment',    false),
  ('NO_APPROVAL_AUTHORITY',    500, 'P0002', 'Approval routing is not configured.',              'Add a row to approval_matrix for this activity/amount.',    'configuration', false),
  ('SELF_APPROVAL_DENIED',     403, '42501', 'You cannot approve your own request.',             'Maker-checker: requested_by = caller.',                     'approval',      false),
  ('APPROVAL_CLOSED',          409, '22023', 'This request has already been decided.',           'approval_requests.status is not pending.',                  'approval',      false),
  ('ROLLBACK_NOT_PERMITTED',   403, '42501', 'You may not roll back this workflow.',             'Requires workflow.configure or super_admin.',               'rollback',      false),
  ('ROLLBACK_INVALID_TARGET',  422, '22023', 'That stage was never reached.',                    'Rollback target must appear in workflow_history.',          'rollback',      false),
  ('EVENT_TYPE_UNKNOWN',       500, 'P0002', 'Internal configuration error.',                    'Register the event in event_types before emitting.',        'configuration', false),
  ('WORKFLOW_NOT_CONFIGURED',  500, 'P0002', 'This process is not configured yet.',              'No approved current workflow_definition for the entity.',   'configuration', false),
  ('INTEGRATION_FAILED',       502, '22023', 'An external service is unavailable.',              'Check audit.api_logs and the dead-letter queue.',           'integration',   true)
on conflict (code) do update
  set user_message = excluded.user_message,
      developer_hint = excluded.developer_hint,
      http_status = excluded.http_status;

-- Raise a registered business error. Callers use this instead of ad-hoc
-- RAISE EXCEPTION so every failure has a code the UI can map.
create or replace function raise_business_error(
  p_code    text,
  p_detail  text default null,
  p_context jsonb default null
)
returns void
language plpgsql
set search_path = pg_catalog, public
as $$
declare v_err business_error_codes%rowtype;
begin
  select * into v_err from business_error_codes where code = p_code;

  if not found then
    raise exception 'Unregistered business error code: %', p_code
      using errcode = 'P0002';
  end if;

  raise exception '%', v_err.user_message
    using errcode = v_err.sqlstate,
          detail  = coalesce(p_detail, ''),
          hint    = coalesce(v_err.developer_hint, ''),
          -- The machine-readable code travels in the COLUMN field of the error
          -- so the client can branch on it without parsing the message text.
          -- (PL/pgSQL spells this option `COLUMN`, not `COLUMN_NAME`.)
          column = p_code;
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- PART B — NOTIFICATION ENGINE  (Step 7)
-- ═══════════════════════════════════════════════════════════════════════════
-- Notifications are produced by event subscriptions, never by business code
-- calling a "send" function inline. That keeps a failing SMS gateway from
-- rolling back a disbursement.

-- Which recipients an event should reach, expressed declaratively.
create table notification_rules (
  id              uuid primary key default gen_random_uuid(),
  code            text not null unique,
  name            text not null,
  event_pattern   text not null,
  payload_filter  jsonb,

  -- Recipient resolution. Any combination; results are unioned then deduped.
  notify_actor            boolean not null default false,
  notify_assignee         boolean not null default false,
  notify_assignee_manager boolean not null default false,
  notify_entity_customer  boolean not null default false,
  notify_entity_partner   boolean not null default false,
  notify_department_id    uuid references departments (id) on delete cascade,
  notify_role_codes       text[],
  notify_user_ids         uuid[],
  -- Read user/employee id(s) from the payload. Handles BOTH a scalar
  -- ('escalated_to_employee_id') and an array ('mentioned_user_ids').
  notify_payload_path     text,
  -- Resolve whoever can currently decide an approval request. Structural —
  -- reads approval_steps, so it works in a background worker with no auth
  -- context (can_decide_step() cannot: it depends on auth.uid()).
  notify_pending_approvers boolean not null default false,
  -- Whoever raised the approval request (for decision outcomes).
  notify_requester        boolean not null default false,

  channels        notification_channel[] not null default '{in_app}',
  template_code   text,
  priority        priority_level not null default 'medium',

  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  created_by      uuid references users (id) on delete set null
);

create index idx_notification_rules_pattern on notification_rules (event_pattern)
  where is_active;

-- Resolve an event to a distinct set of recipient user ids.
create or replace function resolve_notification_recipients(
  p_rule_id  uuid,
  p_event_id uuid
)
returns setof uuid
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_rule  notification_rules%rowtype;
  v_ev    domain_events%rowtype;
  v_emp   uuid;
  v_found boolean;
  v_ent_type text;
  v_ent_id   uuid;
begin
  select * into v_rule from notification_rules where id = p_rule_id;
  select * into v_ev   from domain_events where event_id = p_event_id;
  if not found then return; end if;

  -- An event on a child entity is still an event about its file. A document
  -- rejection carries entity_type='document', and nobody is assigned to a
  -- document — the assignment, the customer and the partner all live on the
  -- application. emit_event() records that link as parent_entity_*; resolving
  -- through it is what makes those rules reach anyone at all.
  v_ent_type := coalesce(v_ev.parent_entity_type, v_ev.entity_type);
  v_ent_id   := coalesce(v_ev.parent_entity_id,   v_ev.entity_id);

  if v_rule.notify_actor and v_ev.actor_user_id is not null then
    return next v_ev.actor_user_id;
  end if;

  if v_rule.notify_assignee then
    v_found := false;
    for v_emp in
      select e.user_id
      from assignments a join employees e on e.id = a.assigned_to_employee_id
      where a.entity_type = v_ent_type and a.entity_id = v_ent_id
        and a.released_at is null
    loop
      v_found := true;
      return next v_emp;
    end loop;

    -- Fall back to the owning DEPARTMENT. Work routed to a queue has no
    -- individual owner until someone picks it up — which is the normal state
    -- for Legal, Technical and Credit — and "notify the assignee" resolving to
    -- nobody means the notification silently vanishes exactly when the work is
    -- unclaimed and most needs attention.
    if not v_found then
      for v_emp in
        select e.user_id
        from assignments a
        join employees e on e.department_id = a.assigned_to_department_id
        where a.entity_type = v_ent_type and a.entity_id = v_ent_id
          and a.released_at is null
          and a.assigned_to_department_id is not null
          and e.deleted_at is null
          and e.user_id is not null
      loop
        return next v_emp;
      end loop;
    end if;
  end if;

  if v_rule.notify_assignee_manager then
    for v_emp in
      select mu.user_id
      from assignments a
      join employees e  on e.id = a.assigned_to_employee_id
      join employees mu on mu.id = e.reporting_manager_id
      where a.entity_type = v_ent_type and a.entity_id = v_ent_id
        and a.released_at is null
    loop
      return next v_emp;
    end loop;
  end if;

  -- External parties. Resolution is entity-aware: an application reaches its
  -- customer/partner through the application row; a lead through the lead row.
  -- Without this, both flags are columns that quietly resolve to nobody.
  if v_rule.notify_entity_customer then
    for v_emp in
      select c.user_id
      from customers c
      where c.deleted_at is null and c.user_id is not null
        and (
          (v_ent_type = 'customer' and c.id = v_ent_id)
          or (v_ent_type = 'application' and c.id = (
                select a.customer_id from applications a where a.id = v_ent_id))
          or (v_ent_type = 'lead' and c.id = (
                select l.customer_id from leads l where l.id = v_ent_id))
        )
    loop
      return next v_emp;
    end loop;
  end if;

  if v_rule.notify_entity_partner then
    for v_emp in
      select p.user_id
      from partners p
      where p.deleted_at is null and p.user_id is not null
        and (
          (v_ent_type = 'partner' and p.id = v_ent_id)
          or (v_ent_type = 'application' and p.id = (
                select a.partner_id from applications a where a.id = v_ent_id))
          or (v_ent_type = 'lead' and p.id = (
                select l.partner_id from leads l where l.id = v_ent_id))
        )
    loop
      return next v_emp;
    end loop;
  end if;

  if v_rule.notify_department_id is not null then
    for v_emp in
      select e.user_id from employees e
      where e.department_id = v_rule.notify_department_id
        and e.deleted_at is null
        and e.status in ('joined','probation','confirmed')
    loop
      return next v_emp;
    end loop;
  end if;

  if v_rule.notify_role_codes is not null then
    for v_emp in
      select ur.user_id
      from user_roles ur join roles r on r.id = ur.role_id
      where r.code = any (v_rule.notify_role_codes)
        and (ur.valid_until is null or ur.valid_until > now())
    loop
      return next v_emp;
    end loop;
  end if;

  if v_rule.notify_user_ids is not null then
    for v_emp in select unnest(v_rule.notify_user_ids) loop
      return next v_emp;
    end loop;
  end if;

  if v_rule.notify_payload_path is not null then
    -- The value may be a single id or an array of ids, and each may be an
    -- employee id or a user id. Normalise all four cases.
    for v_emp in
      with raw as (
        select case
          when jsonb_typeof(v_ev.payload -> v_rule.notify_payload_path) = 'array'
            then v_ev.payload -> v_rule.notify_payload_path
          when (v_ev.payload -> v_rule.notify_payload_path) is null then '[]'::jsonb
          else jsonb_build_array(v_ev.payload -> v_rule.notify_payload_path)
        end as arr
      ),
      ids as (
        select nullif(value #>> '{}', '')::uuid as id
        from raw, jsonb_array_elements(raw.arr) as value
      )
      select coalesce(e.user_id, i.id)
      from ids i
      left join employees e on e.id = i.id and e.deleted_at is null
      where i.id is not null
    loop
      return next v_emp;
    end loop;
  end if;

  -- Whoever can currently act on the approval this event refers to.
  if v_rule.notify_pending_approvers then
    for v_emp in
      select distinct u.id
      from approval_steps s
      join users u on true
      left join employees e on e.user_id = u.id and e.deleted_at is null
      left join user_roles ur on ur.user_id = u.id
        and (ur.valid_until is null or ur.valid_until > now())
      where s.approval_request_id = nullif(v_ev.payload ->> 'request_id', '')::uuid
        and s.is_active and s.status = 'pending'
        and u.deleted_at is null and u.status = 'active'
        and (
          (s.employee_id     is not null and s.employee_id     = e.id)
          or (s.role_id      is not null and s.role_id         = ur.role_id)
          or (s.designation_id is not null and s.designation_id = e.designation_id)
          or (s.department_id  is not null and s.department_id  = e.department_id)
        )
    loop
      return next v_emp;
    end loop;
  end if;

  -- The person who raised the approval request (for decision notifications).
  if v_rule.notify_requester then
    for v_emp in
      select ar.requested_by
      from approval_requests ar
      where ar.id = nullif(v_ev.payload ->> 'request_id', '')::uuid
        and ar.requested_by is not null
    loop
      return next v_emp;
    end loop;
  end if;
end;
$$;

-- Create notifications for one event under one rule.
create or replace function dispatch_notification(
  p_rule_id  uuid,
  p_event_id uuid
)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_rule    notification_rules%rowtype;
  v_ev      domain_events%rowtype;
  v_tpl     notification_templates%rowtype;
  v_user    uuid;
  v_title   text;
  v_body    text;
  v_notif   uuid;
  v_ch      notification_channel;
  v_count   integer := 0;
begin
  select * into v_rule from notification_rules where id = p_rule_id and is_active;
  if not found then return 0; end if;

  select * into v_ev from domain_events where event_id = p_event_id;
  if not found then return 0; end if;

  if v_rule.template_code is not null then
    select * into v_tpl from notification_templates
    where code = v_rule.template_code and is_active
    limit 1;
  end if;

  v_title := coalesce(tl_render(v_tpl.subject_template, v_ev.payload),
                      initcap(replace(split_part(v_ev.event_code, '.', 2), '_', ' ')));
  v_body  := coalesce(tl_render(v_tpl.body_template, v_ev.payload),
                      format('%s on %s', v_ev.event_code, v_ev.entity_type));

  for v_user in
    select distinct r from resolve_notification_recipients(p_rule_id, p_event_id) r
  loop
    -- Never notify someone about their own action unless the rule says so.
    if v_user = v_ev.actor_user_id and not v_rule.notify_actor then
      continue;
    end if;

    insert into notifications (
      recipient_user_id, template_id, event_key, title, body,
      entity_type, entity_id, priority
    ) values (
      v_user, v_tpl.id, v_ev.event_code, v_title, v_body,
      v_ev.entity_type, v_ev.entity_id, v_rule.priority
    )
    returning id into v_notif;

    foreach v_ch in array v_rule.channels loop
      -- Respect the user's per-channel preference, unless the template is
      -- marked mandatory (contractual or regulatory messages).
      if v_ch <> 'in_app'
         and not coalesce(v_tpl.is_mandatory, false)
         and exists (
           select 1 from notification_preferences np
           where np.user_id = v_user
             and np.channel = v_ch
             and (np.event_key is null or np.event_key = v_ev.event_code)
             and not np.is_enabled)
      then
        continue;
      end if;

      insert into notification_deliveries (
        notification_id, recipient_user_id, channel, status
      ) values (v_notif, v_user, v_ch, 'queued');
    end loop;

    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

-- Unread badge count, used on every page.
create or replace function my_unread_notification_count()
returns integer
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select count(*)::integer
  from notifications
  where recipient_user_id = auth_user_id()
    and not is_read
    and (expires_at is null or expires_at > now());
$$;

create or replace function mark_notifications_read(p_ids uuid[] default null)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_count integer;
begin
  update notifications
     set is_read = true, read_at = now()
   where recipient_user_id = auth_user_id()
     and not is_read
     and (p_ids is null or id = any (p_ids));
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- PART C — FILE EVENT ENGINE  (Step 9)
-- ═══════════════════════════════════════════════════════════════════════════
-- Every document lifecycle change emits an event, which then produces the
-- timeline entry, notification and workflow advance through the ordinary
-- subscription path — no bespoke document plumbing.

create or replace function document_lifecycle_event()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_code   text;
  v_parent_type text;
  v_parent_id   uuid;
  v_type_name   text;
begin
  select dt.name into v_type_name
  from document_types dt where dt.id = new.document_type_id;

  -- Surface the entry on the linked application's timeline too.
  select dl.application_id into v_parent_id
  from document_links dl
  where dl.document_id = new.id and dl.application_id is not null
  limit 1;
  if v_parent_id is not null then v_parent_type := 'application'; end if;

  if tg_op = 'INSERT' then
    v_code := case when new.version > 1 then 'document.replaced' else 'document.uploaded' end;
  elsif new.status is distinct from old.status then
    v_code := case new.status
      when 'approved'  then 'document.verified'
      when 'rejected'  then 'document.rejected'
      when 'expired'   then 'document.expired'
      when 'archived'  then 'document.archived'
      when 'superseded' then 'document.superseded'
      else null end;
  elsif new.deleted_at is not null and old.deleted_at is null then
    v_code := 'document.deleted';
  end if;

  if v_code is null then return new; end if;

  perform emit_event(
    v_code, 'document', new.id,
    jsonb_build_object(
      'title', new.title,
      'file_name', new.file_name,
      'document_type', v_type_name,
      'version', new.version,
      'status', new.status,
      'classification', new.classification,
      'file_size_bytes', new.file_size_bytes,
      'rejection_notes', new.rejection_notes,
      'customer_id', new.customer_id,
      'partner_id', new.partner_id),
    case when tg_op = 'UPDATE' then jsonb_build_object('status', old.status) end,
    v_parent_type, v_parent_id
  );

  return new;
end;
$$;

create trigger trg_documents_lifecycle_event
  after insert or update on documents
  for each row execute function document_lifecycle_event();

-- ═══════════════════════════════════════════════════════════════════════════
-- PART D — ACTIVITY FEED  (Step 13)
-- ═══════════════════════════════════════════════════════════════════════════
-- Built on domain_events, so a new module's activity appears in the feed the
-- moment it emits events — with no feed code to write.

create or replace view v_activity_feed as
select
  de.event_id,
  de.event_code,
  et.domain,
  et.name              as event_name,
  de.entity_type,
  de.entity_id,
  de.actor_user_id,
  u.full_name          as actor_name,
  de.actor_role,
  de.department_id,
  d.name               as department_name,
  de.org_unit_id,
  de.payload,
  de.occurred_at
from domain_events de
join event_types et on et.id = de.event_type_id
left join users u   on u.id = de.actor_user_id
left join departments d on d.id = de.department_id;

comment on view v_activity_feed is
  'Underlying feed. RLS on domain_events (0031) restricts which rows a caller '
  'sees; this view only shapes them.';

-- Today's activity, grouped — the shape every dashboard wants.
create or replace function activity_summary(
  p_from timestamptz default date_trunc('day', now()),
  p_to   timestamptz default now()
)
returns table (domain text, event_code text, event_name text, event_count bigint)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select et.domain, de.event_code, et.name, count(*)
  from domain_events de
  join event_types et on et.id = de.event_type_id
  where de.occurred_at >= p_from and de.occurred_at <= p_to
  group by et.domain, de.event_code, et.name
  order by count(*) desc;
$$;

-- Feed scoped to what the caller may actually see.
create or replace function my_activity_feed(
  p_limit  integer default 50,
  p_domain text default null,
  p_before timestamptz default null
)
returns setof v_activity_feed
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select *
  from v_activity_feed f
  where (p_domain is null or f.domain = p_domain)
    and (p_before is null or f.occurred_at < p_before)
    and (
      is_super_admin()
      or auth_scope_level() = 'company'
      or f.actor_user_id = auth_user_id()
      or f.org_unit_id in (select unnest(auth_org_unit_scope()))
      or f.department_id = auth_department_id()
    )
  order by f.occurred_at desc
  limit greatest(1, least(p_limit, 200));
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- GRANTS
-- ═══════════════════════════════════════════════════════════════════════════

grant execute on function raise_business_error(text,text,jsonb) to authenticated;
grant execute on function my_unread_notification_count() to authenticated;
grant execute on function mark_notifications_read(uuid[]) to authenticated;
grant execute on function activity_summary(timestamptz,timestamptz) to authenticated;
grant execute on function my_activity_feed(integer,text,timestamptz) to authenticated;
grant select on v_activity_feed to authenticated;
grant select on business_error_codes to authenticated;

revoke execute on function dispatch_notification(uuid,uuid) from public, anon, authenticated;
revoke execute on function resolve_notification_recipients(uuid,uuid) from public, anon, authenticated;
