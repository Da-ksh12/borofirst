-- ═══════════════════════════════════════════════════════════════════════════
-- 0036 — DEPARTMENT QUEUES, QUERY MANAGEMENT, ESCALATION, SEARCH, REPORTS
-- Phase 08 · Steps 5, 7, 9, 12, 14
-- ═══════════════════════════════════════════════════════════════════════════
-- Ref: Phase 6 Operations (query types, TAT, escalation matrix)
--      Phase 7 Banking (query types)
--      Phase 4 §15 Escalation Matrix
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══════════════════════════════════════════════════════════════════════════
-- 1. GENERIC DEPARTMENT QUEUE  (Ref: Phase 08 Step 5)
-- ═══════════════════════════════════════════════════════════════════════════
-- One function for every department. Credit and Banking have their own tuned
-- queues (0034, 0035); this is what Operations, Legal and Technical will use
-- when their phases land, so none of them writes a queue of its own.

create or replace function department_queue(
  p_department_code text default null,   -- null = caller's own department
  p_scope           text default 'department',
  p_limit           integer default 50
)
returns table (
  application_id     uuid,
  application_number text,
  customer_name      text,
  product_name       text,
  requested_amount   numeric,
  stage              application_stage,
  stage_name         text,
  assigned_to        text,
  assigned_type      text,
  sla_due_at         timestamptz,
  is_overdue         boolean,
  priority           priority_level,
  open_queries       bigint,
  days_in_stage      numeric,
  created_at         timestamptz
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  with dept as (
    select coalesce(
      (select id from departments where code = p_department_code
         and deleted_at is null limit 1),
      auth_department_id()) as id
  )
  select
    a.id, a.application_number,
    trim(coalesce(c.first_name,'') || ' ' || coalesce(c.last_name,'')),
    p.name, a.requested_amount, a.stage, ws.name,
    coalesce(u.full_name, d2.name),
    case when asg.assigned_to_employee_id is not null then 'employee'
         when asg.assigned_to_department_id is not null then 'department'
         else null end,
    st.target_at,
    (st.target_at is not null and st.target_at < now()),
    a.priority,
    (select count(*) from application_queries q
      where q.application_id = a.id and q.status in ('open','assigned','escalated')),
    round(extract(epoch from (now() - coalesce(
      (select max(entered_at) from application_stage_history h
        where h.application_id = a.id), a.created_at))) / 86400.0, 2),
    a.created_at
  from applications a
  cross join dept
  join customers c on c.id = a.customer_id
  join products  p on p.id = a.product_id
  left join workflow_instances wi
    on wi.entity_type='application' and wi.entity_id=a.id and wi.status='active'
  left join workflow_stages ws on ws.id = wi.current_stage_id
  left join assignments asg
    on asg.entity_type='application' and asg.entity_id=a.id and asg.released_at is null
  left join employees ae on ae.id = asg.assigned_to_employee_id
  left join users u on u.id = ae.user_id
  left join departments d2 on d2.id = asg.assigned_to_department_id
  left join sla_trackers st
    on st.entity_type='application' and st.entity_id=a.id and st.completed_at is null
  where a.deleted_at is null
    and case p_scope
      when 'mine' then asg.assigned_to_employee_id = auth_employee_id()
      when 'department' then
        coalesce(a.current_department_id, ws.department_id, asg.assigned_to_department_id) = dept.id
      when 'unassigned' then
        asg.assigned_to_employee_id is null
        and coalesce(a.current_department_id, ws.department_id) = dept.id
      when 'urgent' then
        coalesce(a.current_department_id, ws.department_id) = dept.id
        and (a.priority in ('high','urgent')
             or (st.target_at is not null and st.target_at < now()))
      when 'overdue' then
        st.target_at is not null and st.target_at < now()
        and coalesce(a.current_department_id, ws.department_id) = dept.id
      when 'returned' then
        -- "Returned" means a BACKWARD workflow move. application_stage_history
        -- records the stage change but not the action; workflow_history records
        -- the action, so the join goes through the workflow instance.
        exists (select 1
                from workflow_history wh
                join workflow_instances wi2 on wi2.id = wh.workflow_instance_id
                where wi2.entity_type='application' and wi2.entity_id = a.id
                  and wh.action = 'backward'
                  and wh.occurred_at > now() - interval '30 days')
      when 'completed' then a.status_group in ('closure','terminated')
      else true
    end
  order by
    case a.priority when 'urgent' then 1 when 'high' then 2
                    when 'medium' then 3 else 4 end,
    st.target_at nulls last,
    a.created_at
  limit greatest(1, least(p_limit, 200));
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 2. APPLICATION ASSIGNMENT  (Ref: Phase 08 Step 9)
-- ═══════════════════════════════════════════════════════════════════════════
-- Thin wrapper over the Phase 06 assignment engine. Exists so the Loan
-- Processing module never grows its own assignment table or history.

create or replace function assign_application(
  p_application_id uuid,
  p_employee_id    uuid default null,
  p_department_id  uuid default null,
  p_reason         text default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_id uuid;
begin
  if not (has_permission('applications','assign') or is_super_admin()) then
    perform log_authorization_denial('api','missing_permission',null,
      'applications.assign',null,'application',p_application_id);
    perform raise_business_error('PERMISSION_DENIED','applications.assign is required');
  end if;

  v_id := assign_entity('application', p_application_id,
                        p_employee_id, p_department_id, null,
                        'manual', p_reason);

  -- Keep the denormalised routing column in step for fast queue filters.
  update applications
     set assigned_to_id = p_employee_id,
         current_department_id = coalesce(
           p_department_id,
           (select department_id from employees where id = p_employee_id))
   where id = p_application_id;

  return v_id;
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 2b. WORKFLOW -> APPLICATION BRIDGE
-- ═══════════════════════════════════════════════════════════════════════════
-- `advance_workflow()` moves the workflow INSTANCE. It deliberately knows
-- nothing about `applications` — it is generic across every entity type.
--
-- Something has to carry the movement back onto the application row, or the
-- instance and the record drift apart. That mapping is application-specific,
-- so it lives here (Phase 08) rather than in the engine (Phase 06).
--
-- `workflow_stages.application_stage` is the mapping: each stage declares which
-- application_stage enum value it represents.
--
-- Chain: advance_workflow -> this trigger -> applications.stage changes
--        -> Phase 06 stage-history trigger -> Phase 08 routing trigger

create or replace function sync_application_from_workflow()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_stage workflow_stages%rowtype;
begin
  if new.entity_type <> 'application' then
    return null;
  end if;
  if new.current_stage_id is not distinct from old.current_stage_id then
    return null;
  end if;

  select * into v_stage from workflow_stages where id = new.current_stage_id;
  if not found or v_stage.application_stage is null then
    return null;   -- a stage with no application_stage mapping moves nothing
  end if;

  update applications
     set stage = v_stage.application_stage,
         current_department_id = v_stage.department_id
   where id = new.entity_id
     and stage is distinct from v_stage.application_stage;

  return null;
end;
$$;

create trigger trg_workflow_sync_application
  after update of current_stage_id on workflow_instances
  for each row execute function sync_application_from_workflow();

-- Also fire on instance creation, so the initial stage lands on the application.
create or replace function sync_application_on_workflow_start()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_stage workflow_stages%rowtype;
begin
  if new.entity_type <> 'application' or new.current_stage_id is null then
    return null;
  end if;

  select * into v_stage from workflow_stages where id = new.current_stage_id;
  if not found or v_stage.application_stage is null then return null; end if;

  update applications
     set stage = v_stage.application_stage,
         current_department_id = v_stage.department_id
   where id = new.entity_id
     and stage is distinct from v_stage.application_stage;

  return null;
end;
$$;

create trigger trg_workflow_start_sync_application
  after insert on workflow_instances
  for each row execute function sync_application_on_workflow_start();

-- ── Routing: park the file on the receiving department's queue ─────────────
-- Fires off the stage-history row, which by now carries the correct
-- to_department_id because the bridge above set current_department_id first.

create or replace function auto_assign_on_stage_entry()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if new.to_department_id is null
     or new.to_department_id is not distinct from new.from_department_id then
    return null;
  end if;

  -- Park on the DEPARTMENTAL queue; an individual claims it. Auto-assigning to
  -- a named person on every stage change would thrash ownership on a busy file
  -- and destroy the meaning of the reassignment history.
  perform assign_entity('application', new.application_id,
                        null, new.to_department_id, null,
                        'workflow', 'Routed by workflow');

  -- Clear the previous individual owner: the file now belongs to the queue.
  update applications
     set assigned_to_id = null
   where id = new.application_id;

  return null;
end;
$$;

create trigger trg_application_stage_routing
  after insert on application_stage_history
  for each row execute function auto_assign_on_stage_entry();

-- ═══════════════════════════════════════════════════════════════════════════
-- 3. QUERY MANAGEMENT  (Ref: Phase 08 Step 7; Phase 6/7 query types)
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function raise_query(
  p_application_id uuid,
  p_source         query_source,
  p_subject        text,
  p_description    text default null,
  p_assign_to_department_id uuid default null,
  p_assign_to_employee_id   uuid default null,
  p_priority       priority_level default 'medium',
  p_reason_code    text default null,
  p_due_hours      integer default 24        -- Phase 14: query response 24h
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_app     applications%rowtype;
  v_id      uuid;
  v_num     text;
  v_reason  uuid;
  v_company uuid;
  v_inst    uuid;
begin
  select * into v_app from applications where id=p_application_id and deleted_at is null;
  if not found then
    perform raise_business_error('INVALID_ASSIGNMENT','Unknown application');
  end if;

  select id into v_company from companies where deleted_at is null
  order by created_at limit 1;

  if p_reason_code is not null then
    select id into v_reason from reason_codes
     where code=p_reason_code and reason_type='query';
  end if;

  select coalesce('Q' || lpad((count(*)+1)::text, 3, '0'), 'Q001') into v_num
  from application_queries where application_id = p_application_id;

  insert into application_queries (
    application_id, query_number, source, reason_id, subject, description,
    raised_by_user_id, assigned_to_id, assigned_department_id,
    status, priority, due_at
  ) values (
    p_application_id, v_num, p_source, v_reason, p_subject, p_description,
    coalesce(nullif(current_setting('app.current_user_id',true),'')::uuid, auth_user_id()),
    p_assign_to_employee_id, p_assign_to_department_id,
    (case when p_assign_to_employee_id is not null then 'assigned'
          else 'open' end)::query_status,
    p_priority,
    add_working_days(now(), greatest(1, ceil(p_due_hours / 8.0)::integer), v_company)
  )
  returning id into v_id;

  -- A lender query moves the file into the query stage so queues reflect it.
  if p_source = 'lender' then
    select id into v_inst from workflow_instances
     where entity_type='application' and entity_id=p_application_id and status='active';
    if v_inst is not null then
      begin
        perform advance_workflow(v_inst, 'query_raised', 'forward', p_subject);
      exception when others then null;   -- already there, or not at a stage that allows it
      end;
    end if;
  end if;

  -- A task makes the query visible in someone's work queue, not just on the file.
  perform create_task(
    format('Resolve query: %s', p_subject),
    'resolve_query', p_description,
    'application', p_application_id,
    p_assign_to_employee_id, p_assign_to_department_id,
    p_priority, null, null, true);

  perform emit_event('application.query_raised','application',p_application_id,
    jsonb_build_object(
      'query_id', v_id, 'query_number', v_num,
      'source', p_source, 'subject', p_subject,
      'priority', p_priority));

  return v_id;
end;
$$;

create or replace function respond_to_query(
  p_query_id uuid,
  p_body     text
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_q application_queries%rowtype; v_id uuid;
begin
  select * into v_q from application_queries where id=p_query_id;
  if not found then
    perform raise_business_error('INVALID_ASSIGNMENT','Unknown query');
  end if;
  if v_q.status = 'closed' then
    perform raise_business_error('APPROVAL_CLOSED','This query is already closed');
  end if;

  insert into application_query_responses (query_id, responded_by, body)
  values (p_query_id,
          coalesce(nullif(current_setting('app.current_user_id',true),'')::uuid, auth_user_id()),
          p_body)
  returning id into v_id;

  update application_queries
     set status = 'responded', responded_at = now(),
         response_notes = left(p_body, 500)
   where id = p_query_id;

  perform emit_event('application.query_responded','application',v_q.application_id,
    jsonb_build_object('query_id', p_query_id, 'response_id', v_id,
                       'excerpt', left(p_body, 200)));
  return v_id;
end;
$$;

create or replace function close_query(
  p_query_id uuid,
  p_notes    text default null
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_q application_queries%rowtype; v_inst uuid; v_open integer;
begin
  select * into v_q from application_queries where id=p_query_id for update;
  if not found then
    perform raise_business_error('INVALID_ASSIGNMENT','Unknown query');
  end if;

  update application_queries
     set status = 'resolved', resolved_at = now(),
         resolved_by = coalesce(nullif(current_setting('app.current_user_id',true),'')::uuid,
                                auth_user_id()),
         response_notes = coalesce(p_notes, response_notes)
   where id = p_query_id;

  -- Complete the linked task so it leaves the assignee's queue.
  update tasks t
     set status='completed', completed_at=now(), completion_notes=p_notes
   where t.entity_type='application' and t.entity_id=v_q.application_id
     and t.status in ('open','in_progress')
     and t.title = format('Resolve query: %s', v_q.subject);

  -- Only move the file back once EVERY lender query is closed.
  select count(*) into v_open
  from application_queries
  where application_id = v_q.application_id
    and source = 'lender'
    and status in ('open','assigned','responded','escalated');

  if v_q.source = 'lender' and v_open = 0 then
    select id into v_inst from workflow_instances
     where entity_type='application' and entity_id=v_q.application_id and status='active';
    if v_inst is not null then
      begin
        perform advance_workflow(v_inst, 'query_resolved', 'forward', p_notes);
      exception when others then null;
      end;
    end if;
  end if;

  perform emit_event('application.query_resolved','application',v_q.application_id,
    jsonb_build_object('query_id', p_query_id, 'notes', p_notes,
                       'remaining_open_queries', v_open));
end;
$$;

-- ── Escalation (Ref: Phase 6 "Query Pending > 2 Days -> Head Operations") ───
create or replace function escalate_overdue_queries()
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare r record; v_mgr uuid; v_count integer := 0;
begin
  for r in
    select q.*, a.application_number
    from application_queries q
    join applications a on a.id = q.application_id
    where q.status in ('open','assigned')
      and q.due_at is not null
      and q.due_at < now()
      and q.escalated_at is null
  loop
    select e.reporting_manager_id into v_mgr
    from employees e where e.id = r.assigned_to_id;

    update application_queries
       set status='escalated', escalated_at=now(), escalated_to_id=v_mgr
     where id = r.id;

    perform emit_event('application.query_escalated','application',r.application_id,
      jsonb_build_object(
        'query_id', r.id, 'query_number', r.query_number,
        'subject', r.subject, 'source', r.source,
        'due_at', r.due_at,
        'overdue_hours', extract(epoch from (now() - r.due_at))::integer / 3600,
        'escalated_to_employee_id', v_mgr));
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

insert into scheduled_jobs (code, name, description, cron_expression, handler, is_enabled)
values ('escalate_queries','Escalate overdue queries',
        'Raises queries past their due date to the assignee''s manager.',
        '0 * * * *','sql:escalate_overdue_queries', true)
on conflict (code) do nothing;

-- ═══════════════════════════════════════════════════════════════════════════
-- 4. SEARCH  (Ref: Phase 08 Step 12)
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function search_applications(
  p_query          text default null,     -- app number, customer name, phone, PAN
  p_stage          application_stage default null,
  p_status_group   application_status_group default null,
  p_product_id     uuid default null,
  p_lender_id      uuid default null,
  p_department_id  uuid default null,
  p_employee_id    uuid default null,
  p_partner_id     uuid default null,
  p_min_amount     numeric default null,
  p_max_amount     numeric default null,
  p_from_date      date default null,
  p_to_date        date default null,
  p_limit          integer default 50,
  p_offset         integer default 0
)
returns table (
  application_id     uuid,
  application_number text,
  customer_name      text,
  customer_phone     text,
  product_name       text,
  lender_name        text,
  requested_amount   numeric,
  approved_amount    numeric,
  disbursed_amount   numeric,
  stage              application_stage,
  status_group       application_status_group,
  department_name    text,
  assigned_to        text,
  partner_name       text,
  priority           priority_level,
  created_at         timestamptz,
  total_count        bigint
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  with filtered as (
    select a.*, c.first_name, c.last_name, c.phone, c.pan
    from applications a
    join customers c on c.id = a.customer_id
    where a.deleted_at is null
      and (p_stage is null        or a.stage = p_stage)
      and (p_status_group is null or a.status_group = p_status_group)
      and (p_product_id is null   or a.product_id = p_product_id)
      and (p_lender_id is null    or a.lender_id = p_lender_id)
      and (p_department_id is null or a.current_department_id = p_department_id)
      and (p_employee_id is null  or a.assigned_to_id = p_employee_id)
      and (p_partner_id is null   or a.partner_id = p_partner_id)
      and (p_min_amount is null   or a.requested_amount >= p_min_amount)
      and (p_max_amount is null   or a.requested_amount <= p_max_amount)
      and (p_from_date is null    or a.created_at::date >= p_from_date)
      and (p_to_date is null      or a.created_at::date <= p_to_date)
      and (
        p_query is null or p_query = '' or
        a.application_number ilike '%' || p_query || '%' or
        c.phone = p_query or
        upper(c.pan) = upper(p_query) or
        (coalesce(c.first_name,'') || ' ' || coalesce(c.last_name,'')) ilike '%' || p_query || '%'
      )
  )
  select
    f.id, f.application_number,
    trim(coalesce(f.first_name,'') || ' ' || coalesce(f.last_name,'')),
    f.phone, p.name, l.name,
    f.requested_amount, f.approved_amount, f.disbursed_amount,
    f.stage, f.status_group, d.name,
    u.full_name, pt.full_name, f.priority, f.created_at,
    count(*) over ()
  from filtered f
  join products p on p.id = f.product_id
  left join lenders l on l.id = f.lender_id
  left join departments d on d.id = f.current_department_id
  left join employees e on e.id = f.assigned_to_id
  left join users u on u.id = e.user_id
  left join partners pt on pt.id = f.partner_id
  order by f.created_at desc
  limit greatest(1, least(p_limit, 200))
  offset greatest(0, p_offset);
$$;

comment on function search_applications is
  'Row visibility is enforced by RLS on `applications` — this function only '
  'filters. A user searching for an application outside their scope gets no '
  'row, not a permission error, which avoids confirming that it exists.';

-- ═══════════════════════════════════════════════════════════════════════════
-- 5. REPORTS  (Ref: Phase 08 Step 14)
-- ═══════════════════════════════════════════════════════════════════════════

-- Credit report + eligibility + approval, per assessment.
create or replace function report_credit(
  p_from date default (current_date - 30),
  p_to   date default current_date
)
returns table (
  application_number text,
  customer_name      text,
  product_name       text,
  requested_amount   numeric,
  eligible_amount    numeric,
  foir_percent       numeric,
  ltv_percent        numeric,
  risk_grade         credit_risk_grade,
  decision           credit_decision,
  approval_status    approval_status,
  assessed_by        text,
  assessed_at        timestamptz,
  turnaround_hours   numeric
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select
    a.application_number,
    trim(coalesce(c.first_name,'') || ' ' || coalesce(c.last_name,'')),
    p.name, a.requested_amount, ca.eligible_loan_amount,
    ca.foir_percent, ca.ltv_percent, ca.risk_grade, ca.decision,
    ca.approval_status, u.full_name, ca.assessed_at,
    round((select h.duration_seconds from application_stage_history h
           where h.application_id = a.id and h.from_stage='credit_review'
           order by h.entered_at desc limit 1) / 3600.0, 2)
  from credit_assessments ca
  join applications a on a.id = ca.application_id
  join customers c on c.id = a.customer_id
  join products p on p.id = a.product_id
  left join employees e on e.id = ca.assessed_by
  left join users u on u.id = e.user_id
  where ca.is_current
    and ca.assessed_at::date between p_from and p_to
  order by ca.assessed_at desc;
$$;

-- Bank submission report.
create or replace function report_bank_submissions(
  p_from date default (current_date - 30),
  p_to   date default current_date
)
returns table (
  application_number text,
  customer_name      text,
  lender_name        text,
  login_reference    text,
  logged_in_at       timestamptz,
  bank_status        bank_login_status,
  target_sanction_at timestamptz,
  is_overdue         boolean,
  sanctioned_amount  numeric,
  sanctioned_on      date,
  days_to_sanction   numeric,
  query_count        bigint
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select
    a.application_number,
    trim(coalesce(c.first_name,'') || ' ' || coalesce(c.last_name,'')),
    l.name, bl.login_reference, bl.logged_in_at, bl.status,
    bl.target_sanction_at,
    (bl.target_sanction_at is not null and bl.target_sanction_at < now()
     and bl.status not in ('sanctioned','rejected','withdrawn','expired')),
    s.sanctioned_amount, s.sanctioned_on,
    round(extract(epoch from (s.created_at - bl.logged_in_at)) / 86400.0, 2),
    (select count(*) from application_queries q
      where q.application_id = a.id and q.source='lender')
  from bank_logins bl
  join applications a on a.id = bl.application_id
  join customers c on c.id = a.customer_id
  join lenders l on l.id = bl.lender_id
  left join sanctions s on s.bank_login_id = bl.id and s.deleted_at is null
  where bl.deleted_at is null
    and bl.logged_in_at::date between p_from and p_to
  order by bl.logged_in_at desc;
$$;

-- Employee productivity across Credit and Banking.
create or replace function report_employee_productivity(
  p_from date default (current_date - 30),
  p_to   date default current_date
)
returns table (
  employee_code       text,
  employee_name       text,
  department_name     text,
  credit_assessed     bigint,
  credit_approved     bigint,
  credit_rejected     bigint,
  bank_logins         bigint,
  sanctions_received  bigint,
  queries_resolved    bigint,
  avg_credit_tat_hours numeric
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select
    e.employee_code, u.full_name, d.name,
    (select count(*) from credit_assessments ca
      where ca.assessed_by = e.id and ca.assessed_at::date between p_from and p_to),
    (select count(*) from credit_assessments ca
      where ca.assessed_by = e.id and ca.approval_status='approved'
        and ca.assessed_at::date between p_from and p_to),
    (select count(*) from credit_assessments ca
      where ca.assessed_by = e.id and ca.approval_status='rejected'
        and ca.assessed_at::date between p_from and p_to),
    (select count(*) from bank_logins bl
      where bl.logged_in_by = e.id and bl.logged_in_at::date between p_from and p_to),
    (select count(*) from sanctions s join bank_logins bl on bl.id = s.bank_login_id
      where bl.logged_in_by = e.id and s.sanctioned_on between p_from and p_to),
    (select count(*) from application_queries q
      where q.resolved_by = u.id and q.resolved_at::date between p_from and p_to),
    (select round(avg(h.duration_seconds)/3600.0, 2)
      from application_stage_history h
      join credit_assessments ca on ca.application_id = h.application_id
      where ca.assessed_by = e.id and h.from_stage='credit_review'
        and h.duration_seconds is not null
        and h.entered_at::date between p_from and p_to)
  from employees e
  join users u on u.id = e.user_id
  left join departments d on d.id = e.department_id
  where e.deleted_at is null
    and d.code in ('CREDIT','BANKING','OPERATIONS')
  order by d.name, u.full_name;
$$;

-- Pending applications, by department, with ageing.
create or replace function report_pending_applications()
returns table (
  department_name  text,
  stage            application_stage,
  application_count bigint,
  oldest_days      numeric,
  avg_days         numeric,
  overdue_count    bigint,
  total_amount     numeric
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select
    coalesce(d.name, 'Unassigned'), a.stage, count(*),
    round(max(extract(epoch from (now() - a.created_at)) / 86400.0), 1),
    round(avg(extract(epoch from (now() - a.created_at)) / 86400.0), 1),
    count(*) filter (where exists (
      select 1 from sla_trackers st
      where st.entity_type='application' and st.entity_id=a.id
        and st.completed_at is null and st.target_at < now())),
    sum(a.requested_amount)
  from applications a
  left join departments d on d.id = a.current_department_id
  where a.deleted_at is null
    and a.status_group not in ('closure','terminated')
  group by coalesce(d.name,'Unassigned'), a.stage
  order by count(*) desc;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 6. GRANTS
-- ═══════════════════════════════════════════════════════════════════════════

grant execute on function department_queue(text,text,integer) to authenticated;
grant execute on function assign_application(uuid,uuid,uuid,text) to authenticated;
grant execute on function raise_query(uuid,query_source,text,text,uuid,uuid,priority_level,text,integer) to authenticated;
grant execute on function respond_to_query(uuid,text) to authenticated;
grant execute on function close_query(uuid,text) to authenticated;
grant execute on function search_applications(text,application_stage,application_status_group,uuid,uuid,uuid,uuid,uuid,numeric,numeric,date,date,integer,integer) to authenticated;
grant execute on function report_credit(date,date) to authenticated;
grant execute on function report_bank_submissions(date,date) to authenticated;
grant execute on function report_employee_productivity(date,date) to authenticated;
grant execute on function report_pending_applications() to authenticated;

revoke execute on function escalate_overdue_queries() from public, anon, authenticated;
