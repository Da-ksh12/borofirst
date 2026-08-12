-- ═══════════════════════════════════════════════════════════════════════════
-- 0028 — TASK ENGINE & ASSIGNMENT ENGINE
-- Phase 06 · Steps 6, 11
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══════════════════════════════════════════════════════════════════════════
-- PART A — ASSIGNMENT ENGINE
-- ═══════════════════════════════════════════════════════════════════════════
-- Phase 04 created `lead_assignments` and `application_assignments`. Two tables
-- with identical shape is already a duplication smell; adding one per entity
-- would give us six. This generic table replaces them for all future modules,
-- and the entity-specific tables remain only until their modules are ported.
--
-- Assignment can target an INDIVIDUAL or a DEPARTMENT (a queue nobody owns
-- yet). Both are first-class: "sitting in the Credit queue" is a real state.
-- ═══════════════════════════════════════════════════════════════════════════

create table assignments (
  id                uuid primary key default gen_random_uuid(),

  entity_type       text not null,
  entity_id         uuid not null,

  -- Target: exactly one of employee / department / partner.
  assigned_to_employee_id uuid references employees (id) on delete restrict,
  assigned_to_department_id uuid references departments (id) on delete restrict,
  assigned_to_partner_id  uuid references partners (id) on delete restrict,

  -- Where it came from, for reassignment history.
  previous_assignment_id uuid references assignments (id) on delete set null,
  assigned_from_employee_id uuid references employees (id) on delete set null,

  assigned_by       uuid references users (id) on delete set null,
  -- auto | manual | round_robin | load_balanced | skill_based | escalation
  -- | reassignment | workflow | claim
  assignment_type   text not null default 'manual',
  -- Which rule produced an automatic assignment — needed to explain it later.
  assignment_rule   text,
  reason            text,

  -- Scoping context, denormalised so queue queries need no joins.
  org_unit_id       uuid references org_units (id) on delete set null,
  department_id     uuid references departments (id) on delete set null,

  assigned_at       timestamptz not null default now(),
  -- Set when a departmental assignment is picked up by an individual.
  accepted_at       timestamptz,
  released_at       timestamptz,
  release_reason    text,

  is_active         boolean generated always as (released_at is null) stored,

  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),

  constraint assignments_type check (assignment_type in
    ('auto','manual','round_robin','load_balanced','skill_based',
     'escalation','reassignment','workflow','claim')),
  constraint assignments_target check (
    num_nonnulls(assigned_to_employee_id, assigned_to_department_id, assigned_to_partner_id) = 1),
  constraint assignments_period check (released_at is null or released_at >= assigned_at)
);

-- Exactly one live assignment per entity.
create unique index uq_assignment_active on assignments (entity_type, entity_id)
  where released_at is null;
create index idx_assignments_employee on assignments (assigned_to_employee_id)
  where released_at is null;
create index idx_assignments_department on assignments (assigned_to_department_id)
  where released_at is null;
create index idx_assignments_entity on assignments (entity_type, entity_id, assigned_at desc);
create index idx_assignments_partner on assignments (assigned_to_partner_id)
  where released_at is null;

comment on index uq_assignment_active is
  'Structural guarantee that a record cannot be owned by two people at once — '
  'the classic cause of duplicated work and disputed commission.';

-- ── Assign / reassign ───────────────────────────────────────────────────────

create or replace function assign_entity(
  p_entity_type     text,
  p_entity_id       uuid,
  p_employee_id     uuid default null,
  p_department_id   uuid default null,
  p_partner_id      uuid default null,
  p_assignment_type text default 'manual',
  p_reason          text default null,
  p_rule            text default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_prev    assignments%rowtype;
  v_new     uuid;
  v_actor   uuid := coalesce(
              nullif(current_setting('app.current_user_id', true), '')::uuid,
              auth_user_id());
  v_org     uuid;
  v_dept    uuid;
  v_from    uuid;
begin
  if num_nonnulls(p_employee_id, p_department_id, p_partner_id) <> 1 then
    raise exception 'Exactly one assignment target is required'
      using errcode = '22023';
  end if;

  -- Close the current assignment, if any.
  select * into v_prev
  from assignments
  where entity_type = p_entity_type and entity_id = p_entity_id and released_at is null
  for update;

  if found then
    -- Reassigning to the same person is a no-op, not an error: forms re-save.
    if v_prev.assigned_to_employee_id is not distinct from p_employee_id
       and v_prev.assigned_to_department_id is not distinct from p_department_id
       and v_prev.assigned_to_partner_id is not distinct from p_partner_id then
      return v_prev.id;
    end if;

    update assignments
       set released_at = now(),
           release_reason = coalesce(p_reason, 'Reassigned')
     where id = v_prev.id;

    v_from := v_prev.assigned_to_employee_id;
  end if;

  -- Denormalise scope from the assignee.
  if p_employee_id is not null then
    select e.org_unit_id, e.department_id into v_org, v_dept
    from employees e where e.id = p_employee_id;
  else
    v_dept := p_department_id;
  end if;

  insert into assignments (
    entity_type, entity_id,
    assigned_to_employee_id, assigned_to_department_id, assigned_to_partner_id,
    previous_assignment_id, assigned_from_employee_id,
    assigned_by, assignment_type, assignment_rule, reason,
    org_unit_id, department_id
  ) values (
    p_entity_type, p_entity_id,
    p_employee_id, p_department_id, p_partner_id,
    v_prev.id, v_from,
    v_actor, p_assignment_type, p_rule, p_reason,
    v_org, coalesce(v_dept, p_department_id)
  )
  returning id into v_new;

  perform emit_event(
    case when v_prev.id is null then 'assignment.created' else 'assignment.changed' end,
    p_entity_type, p_entity_id,
    jsonb_build_object(
      'assignment_id', v_new,
      'assigned_to_employee_id', p_employee_id,
      'assigned_to_department_id', p_department_id,
      'assigned_to_partner_id', p_partner_id,
      'previous_employee_id', v_from,
      'assignment_type', p_assignment_type,
      'reason', p_reason),
    case when v_prev.id is null then null
         else jsonb_build_object('assigned_to_employee_id', v_from) end
  );

  return v_new;
end;
$$;

-- Claim a departmental assignment for oneself.
create or replace function claim_assignment(p_entity_type text, p_entity_id uuid)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_emp  uuid := auth_employee_id();
  v_prev assignments%rowtype;
begin
  if v_emp is null then
    raise exception 'Only an employee may claim work' using errcode = '42501';
  end if;

  select * into v_prev
  from assignments
  where entity_type = p_entity_type and entity_id = p_entity_id and released_at is null
  for update;

  if not found then
    raise exception 'Nothing to claim for %/%', p_entity_type, p_entity_id
      using errcode = 'P0002';
  end if;
  if v_prev.assigned_to_department_id is null then
    raise exception 'This item is already assigned to an individual'
      using errcode = '22023';
  end if;
  -- The claimant must belong to the queue's department.
  if v_prev.assigned_to_department_id is distinct from auth_department_id()
     and not is_super_admin() then
    raise exception 'You may only claim work from your own department'
      using errcode = '42501';
  end if;

  return assign_entity(
    p_entity_type, p_entity_id, v_emp, null, null, 'claim', 'Claimed from queue');
end;
$$;

-- Round-robin over the least-loaded active employee in a department.
create or replace function auto_assign_round_robin(
  p_entity_type   text,
  p_entity_id     uuid,
  p_department_id uuid,
  p_org_unit_id   uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_emp uuid;
begin
  select e.id into v_emp
  from employees e
  where e.department_id = p_department_id
    and e.deleted_at is null
    and e.status in ('joined','probation','confirmed')
    and (p_org_unit_id is null
         or e.org_unit_id in (select descendant_id from org_unit_closure
                              where ancestor_id = p_org_unit_id))
  order by (
    select count(*) from assignments a
    where a.assigned_to_employee_id = e.id and a.released_at is null
  ), random()
  limit 1;

  if v_emp is null then
    -- No eligible individual: park it on the departmental queue rather than
    -- failing. Unassigned work must never be silently dropped.
    return assign_entity(p_entity_type, p_entity_id, null, p_department_id, null,
                         'auto', 'No eligible assignee; queued to department');
  end if;

  return assign_entity(p_entity_type, p_entity_id, v_emp, null, null,
                       'round_robin', 'Auto-assigned (least loaded)', 'round_robin');
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- PART B — TASK ENGINE
-- ═══════════════════════════════════════════════════════════════════════════

create table task_types (
  id                uuid primary key default gen_random_uuid(),
  code              text not null unique,
  name              text not null,
  description       text,
  default_priority  priority_level not null default 'medium',
  -- Working hours from creation to due date.
  default_sla_hours integer,
  default_department_id uuid references departments (id) on delete set null,
  -- Auto-created tasks are driven by event subscriptions; this flags them.
  is_system         boolean not null default false,
  is_active         boolean not null default true,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create table tasks (
  id                uuid primary key default gen_random_uuid(),
  company_id        uuid not null references companies (id) on delete restrict,
  task_number       text,
  task_type_id      uuid references task_types (id) on delete set null,

  title             text not null,
  description       text,

  -- What the task is about. Nullable: standalone tasks are legitimate.
  entity_type       text,
  entity_id         uuid,

  -- Ownership is delegated to the assignment engine, not duplicated here.
  -- `assignments` holds the current and historical owner.
  department_id     uuid references departments (id) on delete set null,
  org_unit_id       uuid references org_units (id) on delete set null,

  priority          priority_level not null default 'medium',
  -- open | in_progress | blocked | completed | cancelled
  status            text not null default 'open',

  due_at            timestamptz,
  started_at        timestamptz,
  completed_at      timestamptz,
  completed_by      uuid references users (id) on delete set null,
  completion_notes  text,
  cancelled_at      timestamptz,
  cancellation_reason text,

  -- Escalation
  escalated_at      timestamptz,
  escalated_to_employee_id uuid references employees (id) on delete set null,
  escalation_level  smallint not null default 0,

  -- Reminders
  remind_at         timestamptz,
  reminder_sent_at  timestamptz,

  -- Provenance: which workflow or event created it.
  workflow_instance_id uuid references workflow_instances (id) on delete set null,
  source_event_id   uuid,
  -- Blocks the workflow from advancing until done.
  is_blocking       boolean not null default false,

  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  created_by        uuid references users (id) on delete set null,
  updated_by        uuid references users (id) on delete set null,
  deleted_at        timestamptz,

  constraint tasks_status check (status in
    ('open','in_progress','blocked','completed','cancelled')),
  constraint tasks_completion check (
    status <> 'completed' or completed_at is not null),
  constraint tasks_cancellation check (
    status <> 'cancelled' or cancellation_reason is not null)
);

create unique index uq_tasks_number on tasks (company_id, task_number)
  where task_number is not null and deleted_at is null;
create index idx_tasks_entity on tasks (entity_type, entity_id) where deleted_at is null;
create index idx_tasks_status on tasks (status) where deleted_at is null;
create index idx_tasks_due on tasks (due_at)
  where deleted_at is null and status in ('open','in_progress');
create index idx_tasks_department on tasks (department_id)
  where deleted_at is null and status in ('open','in_progress');
create index idx_tasks_reminder on tasks (remind_at)
  where deleted_at is null and remind_at is not null and reminder_sent_at is null;
create index idx_tasks_workflow on tasks (workflow_instance_id)
  where workflow_instance_id is not null;

comment on table tasks is
  'Task ownership lives in `assignments`, not in a column here. That keeps '
  'reassignment history uniform across every entity type and avoids a second, '
  'divergent assignment mechanism.';

-- ── Create ──────────────────────────────────────────────────────────────────

create or replace function create_task(
  p_title           text,
  p_task_type_code  text default null,
  p_description     text default null,
  p_entity_type     text default null,
  p_entity_id       uuid default null,
  p_assign_to_employee_id uuid default null,
  p_assign_to_department_id uuid default null,
  p_priority        priority_level default null,
  p_due_at          timestamptz default null,
  p_workflow_instance_id uuid default null,
  p_is_blocking     boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_type    task_types%rowtype;
  v_task    uuid;
  v_company uuid;
  v_due     timestamptz := p_due_at;
  v_pri     priority_level := p_priority;
  v_dept    uuid := p_assign_to_department_id;
  v_number  text;
begin
  select id into v_company from companies where deleted_at is null
  order by created_at limit 1;

  if p_task_type_code is not null then
    select * into v_type from task_types where code = p_task_type_code and is_active;
    if found then
      v_pri  := coalesce(v_pri, v_type.default_priority);
      v_dept := coalesce(v_dept, v_type.default_department_id);
      if v_due is null and v_type.default_sla_hours is not null then
        v_due := wf_sla_target(now(), v_type.default_sla_hours, v_company);
      end if;
    end if;
  end if;

  begin
    v_number := next_business_number(v_company, 'task');
  exception when others then
    v_number := null;   -- numbering is optional; a task without one is fine
  end;

  insert into tasks (
    company_id, task_number, task_type_id, title, description,
    entity_type, entity_id, department_id,
    priority, due_at, remind_at,
    workflow_instance_id, is_blocking,
    created_by
  ) values (
    v_company, v_number, v_type.id, p_title, p_description,
    p_entity_type, p_entity_id, v_dept,
    coalesce(v_pri, 'medium'), v_due,
    -- Remind at 80% of the window, if there is one.
    case when v_due is not null
         then now() + (v_due - now()) * 0.8 else null end,
    p_workflow_instance_id, p_is_blocking,
    coalesce(nullif(current_setting('app.current_user_id', true), '')::uuid, auth_user_id())
  )
  returning id into v_task;

  if p_assign_to_employee_id is not null or v_dept is not null then
    perform assign_entity(
      'task', v_task, p_assign_to_employee_id,
      case when p_assign_to_employee_id is null then v_dept else null end,
      null, 'workflow', 'Task created');
  end if;

  perform emit_event(
    'task.created', 'task', v_task,
    jsonb_build_object(
      'title', p_title,
      'priority', coalesce(v_pri, 'medium'),
      'due_at', v_due,
      'department_id', v_dept,
      'assigned_to_employee_id', p_assign_to_employee_id,
      'is_blocking', p_is_blocking),
    null, p_entity_type, p_entity_id);

  return v_task;
end;
$$;

-- ── Complete ────────────────────────────────────────────────────────────────

create or replace function complete_task(p_task_id uuid, p_notes text default null)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_task  tasks%rowtype;
  v_actor uuid := coalesce(
            nullif(current_setting('app.current_user_id', true), '')::uuid,
            auth_user_id());
  v_emp   uuid := auth_employee_id();
  v_owner uuid;
begin
  select * into v_task from tasks where id = p_task_id and deleted_at is null for update;
  if not found then
    raise exception 'Unknown task %', p_task_id using errcode = 'P0002';
  end if;
  if v_task.status in ('completed','cancelled') then
    raise exception 'Task is already %', v_task.status using errcode = '22023';
  end if;

  -- Only the assignee, a manager above them, or an admin may complete it.
  select assigned_to_employee_id into v_owner
  from assignments
  where entity_type = 'task' and entity_id = p_task_id and released_at is null;

  if v_owner is not null
     and v_owner is distinct from v_emp
     and not (v_owner in (select unnest(auth_team_scope())))
     and not is_super_admin() then
    perform log_authorization_denial('api', 'not_owner', null, null, null, 'task', p_task_id);
    raise exception 'Only the assignee or their manager may complete this task'
      using errcode = '42501';
  end if;

  update tasks
     set status = 'completed',
         completed_at = now(),
         completed_by = v_actor,
         completion_notes = p_notes
   where id = p_task_id;

  update assignments set released_at = now(), release_reason = 'Task completed'
   where entity_type = 'task' and entity_id = p_task_id and released_at is null;

  perform emit_event(
    'task.completed', 'task', p_task_id,
    jsonb_build_object('title', v_task.title, 'notes', p_notes,
                       'is_blocking', v_task.is_blocking,
                       'workflow_instance_id', v_task.workflow_instance_id),
    jsonb_build_object('status', v_task.status),
    v_task.entity_type, v_task.entity_id);

  return jsonb_build_object('completed', true, 'task_id', p_task_id);
end;
$$;

-- ── Escalate overdue tasks ──────────────────────────────────────────────────

create or replace function escalate_overdue_tasks()
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  r       record;
  v_mgr   uuid;
  v_count integer := 0;
begin
  for r in
    select t.*, a.assigned_to_employee_id
    from tasks t
    left join assignments a
      on a.entity_type = 'task' and a.entity_id = t.id and a.released_at is null
    where t.deleted_at is null
      and t.status in ('open','in_progress')
      and t.due_at is not null
      and t.due_at < now()
      and t.escalation_level < 3
      -- Re-escalate at most once a day.
      and (t.escalated_at is null or t.escalated_at < now() - interval '1 day')
  loop
    select e.reporting_manager_id into v_mgr
    from employees e where e.id = r.assigned_to_employee_id;

    update tasks
       set escalated_at = now(),
           escalation_level = escalation_level + 1,
           escalated_to_employee_id = v_mgr
     where id = r.id;

    perform emit_event(
      'task.escalated', 'task', r.id,
      jsonb_build_object(
        'title', r.title,
        'due_at', r.due_at,
        'overdue_hours', extract(epoch from (now() - r.due_at))::integer / 3600,
        'escalation_level', r.escalation_level + 1,
        'escalated_to_employee_id', v_mgr,
        'assigned_to_employee_id', r.assigned_to_employee_id),
      null, r.entity_type, r.entity_id);

    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

create or replace function send_task_reminders()
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare r record; v_count integer := 0;
begin
  for r in
    select t.id, t.title, t.due_at, t.entity_type, t.entity_id
    from tasks t
    where t.deleted_at is null
      and t.status in ('open','in_progress')
      and t.remind_at is not null
      and t.remind_at <= now()
      and t.reminder_sent_at is null
  loop
    update tasks set reminder_sent_at = now() where id = r.id;
    perform emit_event(
      'task.reminder_due', 'task', r.id,
      jsonb_build_object('title', r.title, 'due_at', r.due_at),
      null, r.entity_type, r.entity_id);
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

insert into scheduled_jobs (code, name, description, cron_expression, handler, is_enabled)
values
  ('escalate_tasks', 'Escalate overdue tasks',
   'Raises overdue tasks to the assignee''s reporting manager.',
   '0 * * * *', 'sql:escalate_overdue_tasks', true),
  ('task_reminders', 'Send task reminders',
   'Emits reminder events for tasks approaching their due date.',
   '*/15 * * * *', 'sql:send_task_reminders', true)
on conflict (code) do nothing;

-- ── My work queue ───────────────────────────────────────────────────────────

create or replace function my_tasks(
  p_status text default null,
  p_limit  integer default 50
)
returns table (
  id uuid, task_number text, title text, description text,
  entity_type text, entity_id uuid,
  priority priority_level, status text,
  due_at timestamptz, is_overdue boolean,
  department_name text, created_at timestamptz
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select
    t.id, t.task_number, t.title, t.description,
    t.entity_type, t.entity_id,
    t.priority, t.status,
    t.due_at, (t.due_at is not null and t.due_at < now()),
    d.name, t.created_at
  from tasks t
  left join departments d on d.id = t.department_id
  join assignments a
    on a.entity_type = 'task' and a.entity_id = t.id and a.released_at is null
  where t.deleted_at is null
    and (p_status is null or t.status = p_status)
    and (
      a.assigned_to_employee_id = auth_employee_id()
      -- Departmental queue items the caller could claim.
      or (a.assigned_to_department_id is not null
          and a.assigned_to_department_id = auth_department_id())
    )
  order by
    case t.priority when 'urgent' then 1 when 'high' then 2
                    when 'medium' then 3 else 4 end,
    t.due_at nulls last,
    t.created_at
  limit greatest(1, least(p_limit, 200));
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- GRANTS
-- ═══════════════════════════════════════════════════════════════════════════

grant execute on function assign_entity(text,uuid,uuid,uuid,uuid,text,text,text) to authenticated;
grant execute on function claim_assignment(text,uuid) to authenticated;
grant execute on function auto_assign_round_robin(text,uuid,uuid,uuid) to authenticated;
grant execute on function create_task(text,text,text,text,uuid,uuid,uuid,priority_level,timestamptz,uuid,boolean)
  to authenticated;
grant execute on function complete_task(uuid,text) to authenticated;
grant execute on function my_tasks(text,integer) to authenticated;

revoke execute on function escalate_overdue_tasks() from public, anon, authenticated;
revoke execute on function send_task_reminders() from public, anon, authenticated;
