-- ═══════════════════════════════════════════════════════════════════════════
-- 0026 — WORKFLOW RUNTIME
-- Phase 06 · Step 2
-- ═══════════════════════════════════════════════════════════════════════════
-- Phase 04 delivered the workflow SCHEMA (definitions, stages, transitions,
-- instances, history). This migration adds the ENGINE that executes it:
-- start, advance, rollback, with permission checks, SLA creation, event
-- emission and full history — none of it hardcoded per module.
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══════════════════════════════════════════════════════════════════════════
-- 1. WORKFLOW ACTIONS  (what to DO, as opposed to where to GO)
-- ═══════════════════════════════════════════════════════════════════════════
-- Transitions describe movement. Actions describe side-effects. Keeping them
-- separate means a stage can gain a notification without touching its routing.

create table workflow_actions (
  id                uuid primary key default gen_random_uuid(),
  workflow_definition_id uuid not null references workflow_definitions (id) on delete cascade,
  -- Bind to a stage (on entry/exit) or to a specific transition.
  stage_id          uuid references workflow_stages (id) on delete cascade,
  transition_id     uuid references workflow_transitions (id) on delete cascade,

  -- on_enter | on_exit | on_transition | on_sla_warning | on_sla_breach
  trigger_point     text not null,

  -- emit_event | create_task | send_notification | assign | set_field
  -- | create_approval | call_function
  action_type       text not null,
  action_config     jsonb not null default '{}',

  -- Optional predicate; the action runs only when the payload matches.
  condition         jsonb,

  execution_order   integer not null default 100,
  is_active         boolean not null default true,

  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  created_by        uuid references users (id) on delete set null,

  constraint workflow_actions_trigger check (trigger_point in
    ('on_enter','on_exit','on_transition','on_sla_warning','on_sla_breach')),
  constraint workflow_actions_type check (action_type in
    ('emit_event','create_task','send_notification','assign','set_field',
     'create_approval','call_function')),
  constraint workflow_actions_binding check (
    (stage_id is not null) <> (transition_id is not null))
);

create index idx_workflow_actions_stage on workflow_actions (stage_id, trigger_point)
  where is_active;
create index idx_workflow_actions_transition on workflow_actions (transition_id)
  where is_active;

-- ═══════════════════════════════════════════════════════════════════════════
-- 2. INSTANCE CONTEXT  (per-instance variables the engine can read in conditions)
-- ═══════════════════════════════════════════════════════════════════════════

alter table workflow_instances
  add column if not exists context jsonb not null default '{}',
  add column if not exists correlation_id uuid,
  add column if not exists parallel_state jsonb not null default '{}';

comment on column workflow_instances.parallel_state is
  'Completion state of parallel stages, keyed by parallel_group: '
  '{"property_review": {"legal_review": true, "technical_review": false}}. '
  'A parallel group advances only when every member reports done.';

-- ═══════════════════════════════════════════════════════════════════════════
-- 3. HELPERS
-- ═══════════════════════════════════════════════════════════════════════════

-- Evaluate a simple JSON condition against a context document.
-- Supported forms: {"key": value} exact match, {"key": {"$in": [...]}},
-- {"key": {"$gt": n}}, {"key": {"$exists": true}}.
-- Deliberately NOT a general expression language: an eval-style rule engine in
-- the database is an injection surface and cannot be reasoned about.
create or replace function wf_evaluate_condition(
  p_condition jsonb,
  p_context   jsonb
)
returns boolean
language plpgsql
immutable
set search_path = pg_catalog, public
as $$
declare
  k text;
  v jsonb;
  cv jsonb;
begin
  if p_condition is null or p_condition = '{}'::jsonb then
    return true;
  end if;

  for k, v in select * from jsonb_each(p_condition) loop
    cv := p_context -> k;

    if jsonb_typeof(v) = 'object' then
      if v ? '$exists' then
        if (v ->> '$exists')::boolean <> (cv is not null) then return false; end if;
      elsif v ? '$in' then
        if cv is null or not (v -> '$in') @> jsonb_build_array(cv) then return false; end if;
      elsif v ? '$ne' then
        if cv is not distinct from (v -> '$ne') then return false; end if;
      elsif v ? '$gt' then
        if cv is null or (cv #>> '{}')::numeric <= (v ->> '$gt')::numeric then return false; end if;
      elsif v ? '$gte' then
        if cv is null or (cv #>> '{}')::numeric <  (v ->> '$gte')::numeric then return false; end if;
      elsif v ? '$lt' then
        if cv is null or (cv #>> '{}')::numeric >= (v ->> '$lt')::numeric then return false; end if;
      elsif v ? '$lte' then
        if cv is null or (cv #>> '{}')::numeric >  (v ->> '$lte')::numeric then return false; end if;
      else
        return false;   -- unknown operator: fail closed
      end if;
    else
      if cv is distinct from v then return false; end if;
    end if;
  end loop;

  return true;
end;
$$;

-- Compute an SLA target in WORKING hours, honouring holidays and weekends.
create or replace function wf_sla_target(
  p_from       timestamptz,
  p_sla_hours  integer,
  p_company_id uuid
)
returns timestamptz
language plpgsql
stable
set search_path = pg_catalog, public
as $$
declare
  v_days integer;
begin
  if p_sla_hours is null then return null; end if;

  -- Under 8 hours stays inside the same working day.
  if p_sla_hours <= 8 then
    return p_from + make_interval(hours => p_sla_hours);
  end if;

  v_days := ceil(p_sla_hours / 8.0)::integer;
  return add_working_days(p_from, v_days, p_company_id);
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 4. START A WORKFLOW
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function start_workflow(
  p_entity_type     text,
  p_entity_id       uuid,
  p_definition_code text,
  p_context         jsonb default '{}',
  p_correlation_id  uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_def      workflow_definitions%rowtype;
  v_stage    workflow_stages%rowtype;
  v_instance uuid;
  v_company  uuid;
  v_corr     uuid := coalesce(p_correlation_id, gen_random_uuid());
begin
  select * into v_def
  from workflow_definitions
  where code = p_definition_code and is_current and is_active
    and approval_status = 'approved';

  if not found then
    raise exception 'No approved current workflow definition: %', p_definition_code
      using errcode = 'P0002',
            hint = 'A definition must be approved before instances can run against it.';
  end if;

  if v_def.entity_type <> p_entity_type then
    raise exception 'Workflow % is for %, not %',
      p_definition_code, v_def.entity_type, p_entity_type
      using errcode = '22023';
  end if;

  -- One live instance per entity.
  if exists (
    select 1 from workflow_instances
    where entity_type = p_entity_type and entity_id = p_entity_id and status = 'active'
  ) then
    raise exception 'Entity %/% already has an active workflow instance',
      p_entity_type, p_entity_id
      using errcode = '23505';
  end if;

  select * into v_stage
  from workflow_stages
  where workflow_definition_id = v_def.id and is_initial;

  if not found then
    raise exception 'Workflow % has no initial stage', p_definition_code
      using errcode = 'P0002';
  end if;

  select id into v_company from companies where deleted_at is null
  order by created_at limit 1;

  insert into workflow_instances (
    workflow_definition_id, entity_type, entity_id,
    current_stage_id, status, context, correlation_id, created_by
  ) values (
    v_def.id, p_entity_type, p_entity_id,
    v_stage.id, 'active', coalesce(p_context, '{}'), v_corr,
    nullif(current_setting('app.current_user_id', true), '')::uuid
  )
  returning id into v_instance;

  insert into workflow_history (
    workflow_instance_id, from_stage_id, to_stage_id, action, performed_by, notes
  ) values (
    v_instance, null, v_stage.id, 'start',
    nullif(current_setting('app.current_user_id', true), '')::uuid,
    'Workflow started'
  );

  -- SLA clock for the initial stage.
  if v_stage.sla_hours is not null then
    insert into sla_trackers (
      entity_type, entity_id, workflow_stage_id, department_id,
      started_at, target_at, warn_at, status
    ) values (
      p_entity_type, p_entity_id, v_stage.id, v_stage.department_id,
      now(),
      wf_sla_target(now(), v_stage.sla_hours, v_company),
      now() + (v_stage.sla_hours * v_stage.warn_at_percent / 100.0) * interval '1 hour',
      'on_track'
    );
  end if;

  perform emit_event(
    'workflow.started', p_entity_type, p_entity_id,
    jsonb_build_object(
      'instance_id', v_instance,
      'definition_code', p_definition_code,
      'stage_code', v_stage.code),
    null, null, null, v_corr
  );

  return v_instance;
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 5. ADVANCE A WORKFLOW
-- ═══════════════════════════════════════════════════════════════════════════
-- The single path by which any entity moves through any workflow. No module
-- may write `workflow_instances.current_stage_id` directly.

create or replace function advance_workflow(
  p_instance_id   uuid,
  p_to_stage_code text,
  p_action        text default 'forward',
  p_notes         text default null,
  p_context_patch jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_inst      workflow_instances%rowtype;
  v_from      workflow_stages%rowtype;
  v_to        workflow_stages%rowtype;
  v_trans     workflow_transitions%rowtype;
  v_actor     uuid := coalesce(
                nullif(current_setting('app.current_user_id', true), '')::uuid,
                auth_user_id());
  v_perm      permissions%rowtype;
  v_company   uuid;
  v_duration  integer;
  v_context   jsonb;
  v_group     text;
  v_pstate    jsonb;
  v_complete  boolean;
begin
  select * into v_inst from workflow_instances where id = p_instance_id for update;
  if not found then
    raise exception 'Unknown workflow instance %', p_instance_id using errcode = 'P0002';
  end if;
  if v_inst.status <> 'active' then
    raise exception 'Workflow instance % is %, not active', p_instance_id, v_inst.status
      using errcode = '22023';
  end if;

  select * into v_from from workflow_stages where id = v_inst.current_stage_id;

  select * into v_to
  from workflow_stages
  where workflow_definition_id = v_inst.workflow_definition_id and code = p_to_stage_code;
  if not found then
    raise exception 'Stage % does not exist in this workflow', p_to_stage_code
      using errcode = 'P0002';
  end if;

  -- ── The transition must be declared. This is what makes the workflow a
  --    state machine rather than a free-for-all: you cannot jump from
  --    "documents pending" straight to "disbursed".
  select * into v_trans
  from workflow_transitions
  where workflow_definition_id = v_inst.workflow_definition_id
    and to_stage_id = v_to.id
    and action = p_action
    and (from_stage_id = v_from.id or from_stage_id is null);

  if not found then
    raise exception 'No % transition from % to %',
      p_action, coalesce(v_from.code, '(start)'), v_to.code
      using errcode = '22023',
            hint = 'Declare it in workflow_transitions if this movement is legitimate.';
  end if;

  -- ── Permission ────────────────────────────────────────────────────────────
  if v_trans.required_permission_id is not null then
    select * into v_perm from permissions where id = v_trans.required_permission_id;
    if not has_permission(v_perm.resource, v_perm.action) then
      perform log_authorization_denial(
        'workflow', 'missing_permission', null, v_perm.code, null,
        v_inst.entity_type, v_inst.entity_id);
      raise exception 'Permission % is required to perform this transition', v_perm.code
        using errcode = '42501';
    end if;
  end if;

  if v_trans.requires_note and (p_notes is null or btrim(p_notes) = '') then
    raise exception 'This transition requires a note' using errcode = '23514';
  end if;

  v_context := v_inst.context || coalesce(p_context_patch, '{}'::jsonb);

  -- ── Entry condition ───────────────────────────────────────────────────────
  if not wf_evaluate_condition(v_to.entry_condition, v_context) then
    raise exception 'Entry condition for stage % is not satisfied', v_to.code
      using errcode = '22023';
  end if;
  if not wf_evaluate_condition(v_trans.condition, v_context) then
    raise exception 'Transition condition is not satisfied' using errcode = '22023';
  end if;

  -- ── Parallel groups ───────────────────────────────────────────────────────
  -- A member of a parallel group records its completion but does not move the
  -- instance until every sibling has finished.
  --
  -- Only FORWARD movement waits. A reject or a backward return is an exit from
  -- the group, not a completion of it: a file declined by Legal must not sit in
  -- the workflow waiting for Technical to finish inspecting collateral that is
  -- no longer being lent against. Those paths clear this stage's completion
  -- flag so that re-entering the group re-requires the work, then fall through
  -- and move the instance.
  if v_from.is_parallel and v_from.parallel_group is not null
     and p_action not in ('forward') then
    update workflow_instances
       set parallel_state = parallel_state #- array[v_from.parallel_group, v_from.code],
           context = v_context
     where id = p_instance_id;

  elsif v_from.is_parallel and v_from.parallel_group is not null then
    v_group  := v_from.parallel_group;
    v_pstate := coalesce(v_inst.parallel_state -> v_group, '{}'::jsonb)
                || jsonb_build_object(v_from.code, true);

    select bool_and(coalesce((v_pstate ->> ws.code)::boolean, false))
      into v_complete
    from workflow_stages ws
    where ws.workflow_definition_id = v_inst.workflow_definition_id
      and ws.parallel_group = v_group;

    update workflow_instances
       set parallel_state = jsonb_set(parallel_state, array[v_group], v_pstate, true),
           context = v_context
     where id = p_instance_id;

    if not v_complete then
      insert into workflow_history (
        workflow_instance_id, from_stage_id, to_stage_id, transition_id,
        action, performed_by, notes
      ) values (
        p_instance_id, v_from.id, v_from.id, v_trans.id,
        'parallel_complete', v_actor,
        coalesce(p_notes, format('%s complete; awaiting siblings', v_from.code))
      );

      return jsonb_build_object(
        'advanced', false,
        'reason', 'awaiting_parallel_siblings',
        'parallel_group', v_group,
        'state', v_pstate);
    end if;
  end if;

  -- ── Close the SLA on the stage being left ─────────────────────────────────
  select id into v_company from companies where deleted_at is null
  order by created_at limit 1;

  select extract(epoch from (now() - max(occurred_at)))::integer
    into v_duration
  from workflow_history where workflow_instance_id = p_instance_id;

  update sla_trackers
     set completed_at = now(),
         -- Explicit cast: a bare CASE yields text, and the column is sla_status.
         status = (case
           when target_at is null then 'met'
           when now() <= target_at then 'met'
           else 'breached' end)::sla_status,
         breach_minutes = case
           when target_at is not null and now() > target_at
           then extract(epoch from (now() - target_at))::integer / 60
           else null end
   where entity_type = v_inst.entity_type
     and entity_id = v_inst.entity_id
     and workflow_stage_id = v_from.id
     and completed_at is null;

  -- ── Move ──────────────────────────────────────────────────────────────────
  update workflow_instances
     set current_stage_id = v_to.id,
         context = v_context,
         status = (case when v_to.is_terminal then 'completed'
                        else 'active' end)::workflow_instance_status,
         completed_at = case when v_to.is_terminal then now() else null end
   where id = p_instance_id;

  insert into workflow_history (
    workflow_instance_id, from_stage_id, to_stage_id, transition_id,
    action, performed_by, notes, duration_seconds
  ) values (
    p_instance_id, v_from.id, v_to.id, v_trans.id,
    p_action, v_actor, p_notes, v_duration
  );

  -- ── Open the SLA on the stage being entered ───────────────────────────────
  if v_to.sla_hours is not null and not v_to.is_terminal then
    insert into sla_trackers (
      entity_type, entity_id, workflow_stage_id, department_id,
      started_at, target_at, warn_at, status
    ) values (
      v_inst.entity_type, v_inst.entity_id, v_to.id, v_to.department_id,
      now(),
      wf_sla_target(now(), v_to.sla_hours, v_company),
      now() + (v_to.sla_hours * v_to.warn_at_percent / 100.0) * interval '1 hour',
      'on_track'
    );
  end if;

  -- ── Emit. Subscribers handle notifications, tasks and timeline. ───────────
  perform emit_event(
    case
      when v_to.is_terminal then 'workflow.completed'
      when p_action = 'reject' then 'workflow.rejected'
      when p_action = 'backward' then 'workflow.returned'
      else 'workflow.advanced'
    end,
    v_inst.entity_type, v_inst.entity_id,
    jsonb_build_object(
      'instance_id', p_instance_id,
      'from_stage', v_from.code,
      'to_stage', v_to.code,
      'action', p_action,
      'notes', p_notes,
      'department_id', v_to.department_id),
    jsonb_build_object('stage', v_from.code),
    null, null, v_inst.correlation_id
  );

  return jsonb_build_object(
    'advanced', true,
    'from_stage', v_from.code,
    'to_stage', v_to.code,
    'is_terminal', v_to.is_terminal,
    'instance_status', case when v_to.is_terminal then 'completed' else 'active' end);
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 6. ROLLBACK
-- ═══════════════════════════════════════════════════════════════════════════
-- Distinct from a `backward` transition. A backward move is part of the
-- designed flow ("return for correction"); a rollback is a CORRECTION OF A
-- MISTAKE and is deliberately privileged and loudly audited.

create or replace function rollback_workflow(
  p_instance_id   uuid,
  p_to_stage_code text,
  p_reason        text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_inst  workflow_instances%rowtype;
  v_from  workflow_stages%rowtype;
  v_to    workflow_stages%rowtype;
  v_actor uuid := coalesce(
            nullif(current_setting('app.current_user_id', true), '')::uuid,
            auth_user_id());
begin
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'A rollback reason is mandatory' using errcode = '23514';
  end if;

  -- Rollback bypasses the declared state machine, so it needs an explicit,
  -- separate authority — not merely the permission to advance the workflow.
  if not (has_permission('workflow','configure') or is_super_admin()) then
    perform log_authorization_denial(
      'workflow', 'missing_permission', null, 'workflow.configure');
    raise exception 'Rolling back a workflow requires workflow.configure'
      using errcode = '42501';
  end if;

  select * into v_inst from workflow_instances where id = p_instance_id for update;
  if not found then
    raise exception 'Unknown workflow instance %', p_instance_id using errcode = 'P0002';
  end if;

  select * into v_from from workflow_stages where id = v_inst.current_stage_id;
  select * into v_to from workflow_stages
   where workflow_definition_id = v_inst.workflow_definition_id and code = p_to_stage_code;
  if not found then
    raise exception 'Stage % does not exist in this workflow', p_to_stage_code
      using errcode = 'P0002';
  end if;

  -- The target must be a stage the instance actually visited. Rolling "back"
  -- to somewhere it never was is not a rollback.
  if not exists (
    select 1 from workflow_history
    where workflow_instance_id = p_instance_id and to_stage_id = v_to.id
  ) then
    raise exception 'Instance never occupied stage % — cannot roll back to it', p_to_stage_code
      using errcode = '22023';
  end if;

  update workflow_instances
     set current_stage_id = v_to.id,
         status = 'active',
         completed_at = null,
         -- Parallel progress is discarded: re-running those stages is the
         -- point of the rollback.
         parallel_state = '{}'::jsonb
   where id = p_instance_id;

  insert into workflow_history (
    workflow_instance_id, from_stage_id, to_stage_id,
    action, performed_by, notes
  ) values (
    p_instance_id, v_from.id, v_to.id, 'rollback', v_actor, p_reason
  );

  -- Void any open SLA: it measured work that is being redone.
  update sla_trackers
     set status = 'waived', completed_at = now(),
         waived_by = v_actor,
         waiver_reason = 'Workflow rolled back'
   where entity_type = v_inst.entity_type
     and entity_id = v_inst.entity_id
     and completed_at is null;

  perform emit_event(
    'workflow.rolled_back', v_inst.entity_type, v_inst.entity_id,
    jsonb_build_object(
      'instance_id', p_instance_id,
      'from_stage', v_from.code,
      'to_stage', v_to.code,
      'reason', p_reason),
    null, null, null, v_inst.correlation_id
  );

  return jsonb_build_object(
    'rolled_back', true, 'from_stage', v_from.code, 'to_stage', v_to.code);
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 7. CANCEL
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function cancel_workflow(p_instance_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_inst workflow_instances%rowtype;
begin
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'A cancellation reason is mandatory' using errcode = '23514';
  end if;

  select * into v_inst from workflow_instances where id = p_instance_id for update;
  if not found then
    raise exception 'Unknown workflow instance %', p_instance_id using errcode = 'P0002';
  end if;

  update workflow_instances
     set status = 'cancelled', cancelled_at = now(), cancellation_reason = p_reason
   where id = p_instance_id;

  update sla_trackers
     set status = 'waived', completed_at = now(), waiver_reason = 'Workflow cancelled'
   where entity_type = v_inst.entity_type and entity_id = v_inst.entity_id
     and completed_at is null;

  perform emit_event(
    'workflow.cancelled', v_inst.entity_type, v_inst.entity_id,
    jsonb_build_object('instance_id', p_instance_id, 'reason', p_reason),
    null, null, null, v_inst.correlation_id);
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 8. INTROSPECTION  (drives the UI: which buttons to show)
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function available_transitions(p_instance_id uuid)
returns table (
  to_stage_code text,
  to_stage_name text,
  action        text,
  label         text,
  requires_note boolean,
  permitted     boolean,
  required_permission text
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare v_inst workflow_instances%rowtype;
begin
  select * into v_inst from workflow_instances where id = p_instance_id;
  if not found or v_inst.status <> 'active' then return; end if;

  return query
  select
    ws.code, ws.name, wt.action,
    coalesce(wt.label, initcap(replace(wt.action, '_', ' '))),
    wt.requires_note,
    (wt.required_permission_id is null
     or has_permission(p.resource, p.action)) as permitted,
    p.code
  from workflow_transitions wt
  join workflow_stages ws on ws.id = wt.to_stage_id
  left join permissions p on p.id = wt.required_permission_id
  where wt.workflow_definition_id = v_inst.workflow_definition_id
    and (wt.from_stage_id = v_inst.current_stage_id or wt.from_stage_id is null)
    and wf_evaluate_condition(wt.condition, v_inst.context)
  order by wt.sort_order, ws.sequence;
end;
$$;

create or replace function current_workflow_state(p_entity_type text, p_entity_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    'instance_id', wi.id,
    'definition_code', wd.code,
    'status', wi.status,
    'stage_code', ws.code,
    'stage_name', ws.name,
    'department_id', ws.department_id,
    'sequence', ws.sequence,
    'is_terminal', ws.is_terminal,
    'requires_approval', ws.requires_approval,
    'started_at', wi.started_at,
    'context', wi.context,
    'sla', (
      select jsonb_build_object(
        'target_at', st.target_at,
        'status', st.status,
        'overdue', st.target_at < now())
      from sla_trackers st
      where st.entity_type = wi.entity_type and st.entity_id = wi.entity_id
        and st.workflow_stage_id = ws.id and st.completed_at is null
      limit 1)
  )
  from workflow_instances wi
  join workflow_definitions wd on wd.id = wi.workflow_definition_id
  left join workflow_stages ws on ws.id = wi.current_stage_id
  where wi.entity_type = p_entity_type and wi.entity_id = p_entity_id
    and wi.status = 'active'
  limit 1;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 9. SLA SWEEP
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function sweep_sla_breaches()
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  r       record;
  v_count integer := 0;
begin
  -- At risk
  update sla_trackers
     set status = 'at_risk'
   where completed_at is null and status = 'on_track'
     and warn_at is not null and now() >= warn_at and now() < target_at;

  -- Breached — emit once per tracker.
  for r in
    select * from sla_trackers
    where completed_at is null and status in ('on_track','at_risk')
      and target_at is not null and now() > target_at
  loop
    update sla_trackers
       set status = 'breached',
           breach_minutes = extract(epoch from (now() - r.target_at))::integer / 60
     where id = r.id;

    perform emit_event(
      'workflow.sla_breached', r.entity_type, r.entity_id,
      jsonb_build_object(
        'tracker_id', r.id,
        'stage_id', r.workflow_stage_id,
        'department_id', r.department_id,
        'target_at', r.target_at,
        'breach_minutes', extract(epoch from (now() - r.target_at))::integer / 60,
        'owner_employee_id', r.owner_employee_id));

    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

insert into scheduled_jobs (code, name, description, cron_expression, handler, is_enabled)
values ('sweep_sla', 'Sweep SLA breaches',
        'Marks at-risk and breached SLAs and emits breach events.',
        '*/10 * * * *', 'sql:sweep_sla_breaches', true)
on conflict (code) do nothing;

-- ═══════════════════════════════════════════════════════════════════════════
-- 10. GRANTS
-- ═══════════════════════════════════════════════════════════════════════════

grant execute on function start_workflow(text,uuid,text,jsonb,uuid) to authenticated;
grant execute on function advance_workflow(uuid,text,text,text,jsonb) to authenticated;
grant execute on function cancel_workflow(uuid,text) to authenticated;
grant execute on function rollback_workflow(uuid,text,text) to authenticated;
grant execute on function available_transitions(uuid) to authenticated;
grant execute on function current_workflow_state(text,uuid) to authenticated;
grant execute on function wf_evaluate_condition(jsonb,jsonb) to authenticated;

revoke execute on function sweep_sla_breaches() from public, anon, authenticated;
