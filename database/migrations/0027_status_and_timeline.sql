-- ═══════════════════════════════════════════════════════════════════════════
-- 0027 — STATUS ENGINE & TIMELINE ENGINE
-- Phase 06 · Steps 3, 4
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══════════════════════════════════════════════════════════════════════════
-- PART A — STATUS ENGINE
-- ═══════════════════════════════════════════════════════════════════════════
-- Phase 04 defined statuses as PostgreSQL enums, which is correct: they are
-- fixed state machines that application code branches on.
--
-- What was missing is governance of the TRANSITIONS between them. Without it,
-- every module writes its own `if status = 'x' then allow 'y'` logic, and they
-- drift. The registry below is the single place that answers "may this record
-- move from A to B, and who may do it?".
--
-- Statuses stay as enums; this table references their LABELS as text.
-- ═══════════════════════════════════════════════════════════════════════════

create table status_transitions (
  id                uuid primary key default gen_random_uuid(),
  -- lead | application | document | kyc | partner | commission | payout
  -- | task | approval | bank_login
  status_domain     text not null,
  -- Null from_status = the initial state.
  from_status       text,
  to_status         text not null,

  -- Authority required to make this move.
  required_permission_id uuid references permissions (id) on delete set null,
  -- Optional narrower gate: only these roles, regardless of permission.
  allowed_role_codes text[],

  -- Terminal states cannot be left except by rollback.
  is_terminal       boolean not null default false,
  -- Forces a reason to be supplied (rejections, cancellations).
  requires_reason   boolean not null default false,
  -- Human label for the action button.
  action_label      text,

  -- Guard evaluated against the entity context, same syntax as workflow
  -- conditions (see wf_evaluate_condition).
  condition         jsonb,

  sort_order        integer not null default 100,
  is_active         boolean not null default true,

  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  created_by        uuid references users (id) on delete set null,

  constraint status_transitions_domain check (status_domain in (
    'lead','application','document','kyc','partner','customer','commission',
    'payout','task','approval','bank_login','invoice','ticket')),
  constraint status_transitions_distinct check (from_status is distinct from to_status)
);

create unique index uq_status_transitions on status_transitions (
  status_domain, coalesce(from_status, '__initial__'), to_status);
create index idx_status_transitions_lookup on status_transitions (status_domain, from_status)
  where is_active;

comment on table status_transitions is
  'The single source of truth for "which status change is legal". Every module '
  'calls validate_status_change() instead of embedding its own rules.';

-- ── Validation ──────────────────────────────────────────────────────────────

create or replace function validate_status_change(
  p_domain      text,
  p_from_status text,
  p_to_status   text,
  p_context     jsonb default '{}',
  p_reason      text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_row  status_transitions%rowtype;
  v_perm permissions%rowtype;
  v_roles text[];
begin
  -- A no-op change is legal and silent; callers frequently re-save a form.
  if p_from_status is not distinct from p_to_status then
    return jsonb_build_object('allowed', true, 'no_op', true);
  end if;

  select * into v_row
  from status_transitions
  where status_domain = p_domain
    and from_status is not distinct from p_from_status
    and to_status = p_to_status
    and is_active;

  if not found then
    return jsonb_build_object(
      'allowed', false,
      'error_code', 'INVALID_STATUS_TRANSITION',
      'message', format('%s cannot move from %s to %s',
                        p_domain, coalesce(p_from_status, '(initial)'), p_to_status));
  end if;

  if v_row.requires_reason and (p_reason is null or btrim(p_reason) = '') then
    return jsonb_build_object(
      'allowed', false,
      'error_code', 'REASON_REQUIRED',
      'message', format('Moving to %s requires a reason', p_to_status));
  end if;

  if v_row.required_permission_id is not null then
    select * into v_perm from permissions where id = v_row.required_permission_id;
    if not has_permission(v_perm.resource, v_perm.action) then
      return jsonb_build_object(
        'allowed', false,
        'error_code', 'PERMISSION_DENIED',
        'message', format('Permission %s is required', v_perm.code),
        'required_permission', v_perm.code);
    end if;
  end if;

  if v_row.allowed_role_codes is not null then
    select coalesce(array_agg(r.code), '{}') into v_roles
    from user_roles ur join roles r on r.id = ur.role_id
    where ur.user_id = auth_user_id()
      and (ur.valid_until is null or ur.valid_until > now());

    if not (v_roles && v_row.allowed_role_codes) then
      return jsonb_build_object(
        'allowed', false,
        'error_code', 'ROLE_DENIED',
        'message', 'Your role may not perform this status change');
    end if;
  end if;

  if not wf_evaluate_condition(v_row.condition, coalesce(p_context, '{}')) then
    return jsonb_build_object(
      'allowed', false,
      'error_code', 'CONDITION_NOT_MET',
      'message', 'Preconditions for this status change are not satisfied');
  end if;

  return jsonb_build_object('allowed', true, 'is_terminal', v_row.is_terminal);
end;
$$;

-- Which moves are available from here — drives the UI.
create or replace function available_status_changes(
  p_domain      text,
  p_from_status text,
  p_context     jsonb default '{}'
)
returns table (
  to_status       text,
  action_label    text,
  requires_reason boolean,
  is_terminal     boolean,
  permitted       boolean
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select
    st.to_status,
    coalesce(st.action_label, initcap(replace(st.to_status, '_', ' '))),
    st.requires_reason,
    st.is_terminal,
    (st.required_permission_id is null or has_permission(p.resource, p.action))
  from status_transitions st
  left join permissions p on p.id = st.required_permission_id
  where st.status_domain = p_domain
    and st.from_status is not distinct from p_from_status
    and st.is_active
    and wf_evaluate_condition(st.condition, coalesce(p_context, '{}'))
  order by st.sort_order, st.to_status;
$$;

-- ── Status history (domain-agnostic) ────────────────────────────────────────

create table status_history (
  id            bigserial primary key,
  status_domain text not null,
  entity_type   text not null,
  entity_id     uuid not null,

  from_status   text,
  to_status     text not null,
  reason        text,
  notes         text,

  changed_by    uuid references users (id) on delete set null,
  changed_at    timestamptz not null default now(),
  -- How long the record sat in from_status.
  duration_seconds integer,

  event_id      uuid,
  ip_address    inet
);

create index idx_status_history_entity on status_history (entity_type, entity_id, changed_at desc);
create index idx_status_history_domain on status_history (status_domain, to_status, changed_at desc);

comment on table status_history is
  'One row per status change across every domain. Because it is domain-agnostic '
  '"how long do applications sit in credit_review?" is one query, not one per '
  'module.';

-- ── The single entry point for a status change ──────────────────────────────
-- Validates, records history, emits an event. Modules call this; they never
-- write a status column directly.

create or replace function change_status(
  p_domain      text,
  p_entity_type text,
  p_entity_id   uuid,
  p_from_status text,
  p_to_status   text,
  p_reason      text default null,
  p_notes       text default null,
  p_context     jsonb default '{}',
  p_event_code  text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_check    jsonb;
  v_actor    uuid := coalesce(
                nullif(current_setting('app.current_user_id', true), '')::uuid,
                auth_user_id());
  v_last     timestamptz;
  v_duration integer;
  v_event    uuid;
begin
  v_check := validate_status_change(p_domain, p_from_status, p_to_status, p_context, p_reason);

  if not (v_check ->> 'allowed')::boolean then
    raise exception '%', v_check ->> 'message'
      using errcode = case v_check ->> 'error_code'
              when 'PERMISSION_DENIED' then '42501'
              when 'ROLE_DENIED'       then '42501'
              else '22023' end,
            detail = v_check::text;
  end if;

  if coalesce((v_check ->> 'no_op')::boolean, false) then
    return jsonb_build_object('changed', false, 'reason', 'no_op');
  end if;

  select max(changed_at) into v_last
  from status_history
  where entity_type = p_entity_type and entity_id = p_entity_id
    and status_domain = p_domain;

  v_duration := case when v_last is not null
    then extract(epoch from (now() - v_last))::integer else null end;

  insert into status_history (
    status_domain, entity_type, entity_id, from_status, to_status,
    reason, notes, changed_by, duration_seconds
  ) values (
    p_domain, p_entity_type, p_entity_id, p_from_status, p_to_status,
    p_reason, p_notes, v_actor, v_duration
  );

  if p_event_code is not null then
    v_event := emit_event(
      p_event_code, p_entity_type, p_entity_id,
      jsonb_build_object(
        'domain', p_domain,
        'from_status', p_from_status,
        'to_status', p_to_status,
        'reason', p_reason,
        'notes', p_notes),
      jsonb_build_object('status', p_from_status)
    );
  end if;

  return jsonb_build_object(
    'changed', true,
    'from_status', p_from_status,
    'to_status', p_to_status,
    'is_terminal', coalesce((v_check ->> 'is_terminal')::boolean, false),
    'event_id', v_event);
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- PART B — TIMELINE ENGINE
-- ═══════════════════════════════════════════════════════════════════════════
-- A read-optimised projection of what happened to one record.
--
-- Written SYNCHRONOUSLY by emit_event() for event types flagged
-- `writes_timeline`, because users expect a timeline entry the instant they
-- act. Notifications remain asynchronous — nobody minds an email arriving two
-- seconds later, but a timeline that lags looks broken.
-- ═══════════════════════════════════════════════════════════════════════════

alter table event_types
  add column if not exists writes_timeline boolean not null default false,
  add column if not exists timeline_template text,
  add column if not exists timeline_icon text,
  add column if not exists timeline_severity text
    check (timeline_severity is null or timeline_severity in ('info','success','warning','error'));

comment on column event_types.timeline_template is
  'Message template with {placeholders} resolved from the event payload, '
  'e.g. "Moved from {from_stage} to {to_stage}".';

create table timeline_entries (
  id              bigserial primary key,

  entity_type     text not null,
  entity_id       uuid not null,
  -- Lets a document's entry also surface on its application's timeline.
  parent_entity_type text,
  parent_entity_id uuid,

  event_id        uuid,
  event_code      text not null,

  title           text not null,
  description     text,
  icon            text,
  severity        text not null default 'info',

  -- Denormalised actor: the timeline must render without joins, and must keep
  -- reading correctly after a user is deleted.
  actor_user_id   uuid,
  actor_name      text,
  actor_role      text,
  department_id   uuid,
  department_name text,

  metadata        jsonb,

  -- Internal entries are hidden from customer/partner-facing views.
  is_internal     boolean not null default false,

  occurred_at     timestamptz not null default now(),

  constraint timeline_entries_severity check (severity in ('info','success','warning','error'))
);

create index idx_timeline_entity on timeline_entries (entity_type, entity_id, occurred_at desc);
create index idx_timeline_parent on timeline_entries (parent_entity_type, parent_entity_id, occurred_at desc)
  where parent_entity_id is not null;
create index idx_timeline_actor on timeline_entries (actor_user_id, occurred_at desc);
create index idx_timeline_occurred on timeline_entries (occurred_at desc);
create index idx_timeline_external on timeline_entries (entity_type, entity_id, occurred_at desc)
  where not is_internal;

comment on table timeline_entries is
  'Read-optimised projection of domain_events. Denormalised on purpose: a '
  'timeline is rendered constantly and must not join five tables to do it.';

-- Render {placeholders} from the payload.
create or replace function tl_render(p_template text, p_payload jsonb)
returns text
language plpgsql
immutable
set search_path = pg_catalog, public
as $$
declare
  v_out text := p_template;
  k text;
  v jsonb;
begin
  if p_template is null then return null; end if;
  for k, v in select * from jsonb_each(coalesce(p_payload, '{}')) loop
    v_out := replace(v_out, '{' || k || '}',
                     coalesce(case jsonb_typeof(v)
                       when 'string' then v #>> '{}'
                       when 'null' then ''
                       else v::text end, ''));
  end loop;
  -- Unresolved placeholders would look broken in the UI.
  v_out := regexp_replace(v_out, '\{[a-z_]+\}', '', 'g');
  return btrim(v_out);
end;
$$;

-- Append to a timeline. Called by emit_event(); also usable directly.
create or replace function write_timeline(
  p_entity_type text,
  p_entity_id   uuid,
  p_event_code  text,
  p_title       text,
  p_description text default null,
  p_severity    text default 'info',
  p_icon        text default null,
  p_metadata    jsonb default null,
  p_is_internal boolean default false,
  p_event_id    uuid default null,
  p_parent_entity_type text default null,
  p_parent_entity_id uuid default null,
  p_actor_user_id uuid default null
)
returns bigint
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor uuid := coalesce(
            p_actor_user_id,
            nullif(current_setting('app.current_user_id', true), '')::uuid,
            auth_user_id());
  v_name  text;
  v_role  text;
  v_dept  uuid;
  v_dname text;
  v_id    bigint;
begin
  if v_actor is not null then
    select u.full_name, e.department_id, d.name
      into v_name, v_dept, v_dname
    from users u
    left join employees e on e.user_id = u.id and e.deleted_at is null
    left join departments d on d.id = e.department_id
    where u.id = v_actor;

    select r.code into v_role
    from user_roles ur join roles r on r.id = ur.role_id
    where ur.user_id = v_actor
      and (ur.valid_until is null or ur.valid_until > now())
    limit 1;
  end if;

  insert into timeline_entries (
    entity_type, entity_id, parent_entity_type, parent_entity_id,
    event_id, event_code, title, description, icon, severity,
    actor_user_id, actor_name, actor_role, department_id, department_name,
    metadata, is_internal
  ) values (
    p_entity_type, p_entity_id, p_parent_entity_type, p_parent_entity_id,
    p_event_id, p_event_code, p_title, p_description, p_icon, p_severity,
    v_actor, coalesce(v_name, 'System'), v_role, v_dept, v_dname,
    p_metadata, p_is_internal
  )
  returning id into v_id;

  return v_id;
end;
$$;

-- ── Hook emit_event() into the timeline ─────────────────────────────────────
-- A trigger rather than an edit to emit_event(), so the two concerns stay
-- separable and the timeline can be disabled per event type by configuration.

create or replace function domain_event_write_timeline()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_type event_types%rowtype;
begin
  select * into v_type from event_types where id = new.event_type_id;
  if not found or not v_type.writes_timeline then
    return new;
  end if;

  perform write_timeline(
    new.entity_type, new.entity_id, new.event_code,
    coalesce(tl_render(v_type.timeline_template, new.payload), v_type.name),
    nullif(new.payload ->> 'notes', ''),
    coalesce(v_type.timeline_severity, 'info'),
    v_type.timeline_icon,
    new.payload,
    coalesce((new.payload ->> 'is_internal')::boolean, false),
    new.event_id,
    new.parent_entity_type, new.parent_entity_id,
    new.actor_user_id
  );

  return new;
end;
$$;

create trigger trg_domain_events_timeline
  after insert on domain_events
  for each row execute function domain_event_write_timeline();

-- ── Read API ────────────────────────────────────────────────────────────────

create or replace function get_timeline(
  p_entity_type      text,
  p_entity_id        uuid,
  p_include_internal boolean default true,
  p_include_children boolean default true,
  p_limit            integer default 100,
  p_before           timestamptz default null
)
returns setof timeline_entries
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select *
  from timeline_entries t
  where (
      (t.entity_type = p_entity_type and t.entity_id = p_entity_id)
      or (p_include_children
          and t.parent_entity_type = p_entity_type
          and t.parent_entity_id = p_entity_id)
    )
    and (p_include_internal or not t.is_internal)
    and (p_before is null or t.occurred_at < p_before)
  order by t.occurred_at desc, t.id desc
  limit greatest(1, least(p_limit, 500));
$$;

comment on function get_timeline is
  'p_include_internal MUST be false for customer- and partner-facing views. '
  'RLS restricts which entities are visible; this flag restricts which entries '
  'within a visible entity are shown.';

-- ═══════════════════════════════════════════════════════════════════════════
-- GRANTS
-- ═══════════════════════════════════════════════════════════════════════════

grant execute on function validate_status_change(text,text,text,jsonb,text) to authenticated;
grant execute on function available_status_changes(text,text,jsonb) to authenticated;
grant execute on function change_status(text,text,uuid,text,text,text,text,jsonb,text) to authenticated;
grant execute on function get_timeline(text,uuid,boolean,boolean,integer,timestamptz) to authenticated;
grant execute on function tl_render(text,jsonb) to authenticated;
grant execute on function write_timeline(text,uuid,text,text,text,text,text,jsonb,boolean,uuid,text,uuid,uuid)
  to authenticated;
