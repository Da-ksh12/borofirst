-- ═══════════════════════════════════════════════════════════════════════════
-- 0041 — DOCUMENT VERIFICATION & DEFICIENCY MANAGEMENT
-- Phase 09 · Steps 5, 6
-- ═══════════════════════════════════════════════════════════════════════════
-- Ref: Phase 15 DMS "Document Verification Workflow"
--
-- Documented flow:
--   Document Uploaded -> Basic Validation -> Department Verification
--   -> Approved | Rejected -> Reason Recorded -> Customer Notification
--   -> Re-upload
--
-- Phase 09 Step 5 additionally requires a "Correction Required" state, which
-- the documented flow does not name. It is added as an explicit status rather
-- than folded into `rejected`, because the two mean different things
-- operationally: rejected is final, correction_required expects a re-upload.
-- ═══════════════════════════════════════════════════════════════════════════

-- Added outside any transaction block so the new label is usable below.
alter type document_status add value if not exists 'correction_required';

-- ═══════════════════════════════════════════════════════════════════════════
-- 1. DOCUMENT VERIFICATION  (Phase 09 Step 5)
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function verify_document(
  p_document_id uuid,
  p_decision    text,          -- verify | reject | request_correction | start_review
  p_notes       text default null,
  p_reason_code text default null,
  p_deficiency_type text default null   -- required for request_correction
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_doc    documents%rowtype;
  v_new    document_status;
  v_reason uuid;
  v_def    uuid;
  v_app    uuid;
begin
  if p_decision not in ('verify','reject','request_correction','start_review') then
    perform raise_business_error('INVALID_STATUS_TRANSITION',
      format('Unknown verification decision: %s', p_decision));
  end if;

  -- Verifying is a departmental act, not a document edit.
  if not (has_permission('documents','approve') or has_permission('documents','edit')) then
    perform log_authorization_denial('api','missing_permission',null,
      'documents.approve', null, 'document', p_document_id);
    perform raise_business_error('PERMISSION_DENIED','documents.approve is required');
  end if;

  select * into v_doc from documents where id=p_document_id and deleted_at is null
  for update;
  if not found then
    perform raise_business_error('INVALID_ASSIGNMENT','Unknown document');
  end if;
  if v_doc.status in ('archived','superseded') then
    perform raise_business_error('APPROVAL_CLOSED',
      format('Document is %s and cannot be verified', v_doc.status));
  end if;

  if p_decision in ('reject','request_correction')
     and (p_notes is null or btrim(p_notes) = '') then
    perform raise_business_error('REASON_REQUIRED',
      'A reason is required to reject or request correction');
  end if;

  v_new := case p_decision
    when 'verify'             then 'approved'
    when 'reject'             then 'rejected'
    when 'request_correction' then 'correction_required'
    when 'start_review'       then 'under_review'
  end::document_status;

  if p_reason_code is not null then
    select id into v_reason from reason_codes
     where code = p_reason_code and reason_type in ('rejection','query');
  end if;

  -- The status change is validated by the central status engine, not by an
  -- if-ladder here.
  perform change_status(
    'document', 'document', p_document_id,
    v_doc.status::text, v_new::text,
    p_notes, null, '{}'::jsonb, null);

  update documents
     set status = v_new,
         verified_by = case when p_decision='verify' then auth_employee_id()
                            else verified_by end,
         verified_at = case when p_decision='verify' then now() else verified_at end,
         rejection_reason_id = case when p_decision in ('reject','request_correction')
                                    then v_reason else rejection_reason_id end,
         rejection_notes = case when p_decision in ('reject','request_correction')
                                then p_notes else rejection_notes end
   where id = p_document_id;

  -- Keep the application checklist in step.
  select dl.application_id into v_app
  from document_links dl
  where dl.document_id = p_document_id and dl.application_id is not null
  limit 1;

  if v_app is not null then
    update application_document_checklist
       set received_count = case when p_decision='verify' then greatest(received_count,1)
                                 else received_count end,
           status = v_new
     where application_id = v_app
       and document_type_id = v_doc.document_type_id;
  end if;

  -- A correction request IS a deficiency; creating one here keeps the
  -- correction cycle in a single place instead of two parallel mechanisms.
  if p_decision = 'request_correction' then
    if p_deficiency_type is null then
      perform raise_business_error('VALIDATION',
        'A deficiency type is required when requesting a correction');
    end if;
    if v_app is null then
      perform raise_business_error('VALIDATION',
        'A correction can only be requested for a document linked to an application');
    end if;
    v_def := raise_deficiency(
      p_application_id  => v_app,
      p_deficiency_type => p_deficiency_type,
      p_title           => format('Correction required: %s', v_doc.title),
      p_description     => p_notes,
      p_document_id     => p_document_id,
      p_document_type_id=> v_doc.document_type_id,
      p_notify_customer => true);
  end if;

  perform emit_event(
    case p_decision
      when 'verify' then 'document.verified'
      when 'reject' then 'document.rejected'
      when 'request_correction' then 'document.correction_requested'
      else 'document.review_started' end,
    'document', p_document_id,
    jsonb_build_object(
      'title', v_doc.title,
      'document_type', (select name from document_types where id=v_doc.document_type_id),
      'decision', p_decision,
      'notes', p_notes,
      -- Key name matches the timeline template seeded in 0032.
      'rejection_notes', p_notes,
      'deficiency_id', v_def),
    jsonb_build_object('status', v_doc.status),
    case when v_app is not null then 'application' end, v_app);

  return jsonb_build_object(
    'document_id', p_document_id, 'status', v_new, 'deficiency_id', v_def);
end;
$$;

-- ── Bulk verification (Phase 09 Step 1: "Bulk Actions") ────────────────────
create or replace function verify_documents_bulk(
  p_document_ids uuid[],
  p_decision     text,
  p_notes        text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_id uuid; v_ok int := 0; v_fail int := 0; v_errors jsonb := '[]'::jsonb;
begin
  foreach v_id in array p_document_ids loop
    begin
      perform verify_document(v_id, p_decision, p_notes);
      v_ok := v_ok + 1;
    exception when others then
      -- One bad document must not abort the batch; report and continue.
      v_fail := v_fail + 1;
      v_errors := v_errors || jsonb_build_object('document_id', v_id, 'error', sqlerrm);
    end;
  end loop;

  return jsonb_build_object('succeeded', v_ok, 'failed', v_fail, 'errors', v_errors);
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 2. DEFICIENCY MANAGEMENT  (Phase 09 Step 6)
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function raise_deficiency(
  p_application_id  uuid,
  p_deficiency_type text,
  p_title           text,
  p_description     text default null,
  p_document_id     uuid default null,
  p_document_type_id uuid default null,
  p_property_id     uuid default null,
  p_legal_review_id uuid default null,
  p_technical_review_id uuid default null,
  p_severity        priority_level default 'medium',
  p_is_blocking     boolean default true,
  p_required_action text default null,
  p_notify_customer boolean default false,
  p_notify_partner  boolean default false,
  p_due_hours       integer default 48
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_id      uuid;
  v_company uuid;
  v_num     text;
  v_dept    uuid;
begin
  if p_deficiency_type not in ('missing','incorrect','expired','unreadable','duplicate') then
    perform raise_business_error('VALIDATION',
      format('Unknown deficiency type: %s', p_deficiency_type));
  end if;
  if p_application_id is null then
    perform raise_business_error('VALIDATION',
      'A deficiency must be attached to an application');
  end if;

  select id into v_company from companies where deleted_at is null
  order by created_at limit 1;
  v_dept := auth_department_id();

  -- uq_deficiencies_number is scoped to the company, so the counter must be
  -- too. Same allocation pattern as application_number and property_code.
  select 'DEF-' || lpad((count(*)+1)::text, 6, '0') into v_num
  from deficiencies where company_id = v_company;

  insert into deficiencies (
    company_id, deficiency_number, application_id,
    document_id, document_type_id, property_id,
    legal_review_id, technical_review_id,
    deficiency_type, severity, is_blocking,
    title, description, required_action,
    status, raised_by, raised_by_department_id,
    notify_customer, notify_partner,
    due_at
  ) values (
    v_company, v_num, p_application_id,
    p_document_id, p_document_type_id, p_property_id,
    p_legal_review_id, p_technical_review_id,
    p_deficiency_type, p_severity, p_is_blocking,
    p_title, p_description, p_required_action,
    'open',
    coalesce(nullif(current_setting('app.current_user_id',true),'')::uuid, auth_user_id()),
    v_dept,
    p_notify_customer, p_notify_partner,
    add_working_days(now(), greatest(1, ceil(p_due_hours / 8.0)::integer), v_company)
  )
  returning id into v_id;

  -- A blocking deficiency becomes a task, so it appears in a work queue rather
  -- than only on the file.
  if p_is_blocking then
    perform create_task(
      format('Deficiency %s: %s', v_num, p_title),
      'collect_document', p_description,
      'application', p_application_id,
      null, v_dept, p_severity,
      add_working_days(now(), greatest(1, ceil(p_due_hours / 8.0)::integer), v_company),
      null, true);
  end if;

  perform emit_event('deficiency.raised','application',p_application_id,
    jsonb_build_object(
      'deficiency_id', v_id, 'deficiency_number', v_num,
      'deficiency_type', p_deficiency_type, 'title', p_title,
      'severity', p_severity, 'is_blocking', p_is_blocking,
      'document_id', p_document_id, 'property_id', p_property_id));

  return v_id;
end;
$$;

-- ── Auto-detect missing mandatory documents ────────────────────────────────
-- Phase 15 requires a "Missing Documents Report". This turns the checklist gap
-- into structured deficiencies rather than a report someone has to read.

create or replace function detect_missing_documents(p_application_id uuid)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare r record; v_count integer := 0;
begin
  for r in
    select c.document_type_id, dt.name
    from application_document_checklist c
    join document_types dt on dt.id = c.document_type_id
    where c.application_id = p_application_id
      and c.is_mandatory
      and not c.waived
      and c.received_count = 0
      -- Do not raise the same deficiency twice.
      and not exists (
        select 1 from deficiencies d
        where d.application_id = p_application_id
          and d.document_type_id = c.document_type_id
          and d.deficiency_type = 'missing'
          and d.deleted_at is null
          and d.status in ('open','sent','in_progress'))
  loop
    perform raise_deficiency(
      p_application_id   => p_application_id,
      p_deficiency_type  => 'missing',
      p_title            => format('Missing: %s', r.name),
      p_description      => format('%s is mandatory for this application and has not been received.', r.name),
      p_document_type_id => r.document_type_id,
      p_required_action  => 'Upload the document',
      p_notify_customer  => true);
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

-- ── Detect expired documents ───────────────────────────────────────────────
create or replace function detect_expired_documents(p_application_id uuid)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare r record; v_count integer := 0;
begin
  for r in
    select d.id, d.title, d.document_type_id, d.expires_on, dt.name
    from documents d
    join document_types dt on dt.id = d.document_type_id
    join document_links dl on dl.document_id = d.id
    where dl.application_id = p_application_id
      and d.deleted_at is null
      and d.expires_on is not null
      and d.expires_on < current_date
      and d.status = 'approved'
      and not exists (
        select 1 from deficiencies df
        where df.document_id = d.id and df.deficiency_type='expired'
          and df.deleted_at is null
          and df.status in ('open','sent','in_progress'))
  loop
    perform raise_deficiency(
      p_application_id  => p_application_id,
      p_deficiency_type => 'expired',
      p_title           => format('Expired: %s', r.name),
      p_description     => format('%s expired on %s.', r.name, r.expires_on),
      p_document_id     => r.id,
      p_document_type_id=> r.document_type_id,
      p_required_action => 'Upload a current version',
      p_notify_customer => true);
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- ── Send correction requests (Phase 09 Step 6) ─────────────────────────────
create or replace function send_correction_request(
  p_application_id uuid,
  p_deficiency_ids uuid[] default null,   -- null = every open deficiency
  p_message        text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_count integer; v_list jsonb;
begin
  if not (has_permission('documents','edit') or has_permission('applications','edit')) then
    perform raise_business_error('PERMISSION_DENIED',
      'documents.edit is required to send a correction request');
  end if;

  update deficiencies
     set status = 'sent', sent_at = now()
   where application_id = p_application_id
     and deleted_at is null
     and status = 'open'
     and (p_deficiency_ids is null or id = any (p_deficiency_ids));
  get diagnostics v_count = row_count;

  if v_count = 0 then
    return jsonb_build_object('sent', 0, 'reason', 'no open deficiencies');
  end if;

  select jsonb_agg(jsonb_build_object(
           'number', deficiency_number, 'type', deficiency_type,
           'title', title, 'action', required_action, 'due_at', due_at))
    into v_list
  from deficiencies
  where application_id = p_application_id and status='sent' and deleted_at is null;

  -- One notification carrying the whole list, not one per deficiency.
  perform emit_event('deficiency.correction_requested','application',p_application_id,
    jsonb_build_object(
      'count', v_count,
      'message', p_message,
      'deficiencies', v_list));

  return jsonb_build_object('sent', v_count, 'deficiencies', v_list);
end;
$$;

-- ── Resolve / waive ────────────────────────────────────────────────────────
create or replace function resolve_deficiency(
  p_deficiency_id uuid,
  p_resolution_document_id uuid default null,
  p_notes text default null
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_def deficiencies%rowtype; v_open integer;
begin
  select * into v_def from deficiencies where id=p_deficiency_id and deleted_at is null
  for update;
  if not found then
    perform raise_business_error('INVALID_ASSIGNMENT','Unknown deficiency');
  end if;
  if v_def.status in ('resolved','waived','cancelled') then
    perform raise_business_error('APPROVAL_CLOSED',
      format('Deficiency is already %s', v_def.status));
  end if;

  update deficiencies
     set status = 'resolved', resolved_at = now(),
         resolved_by = coalesce(nullif(current_setting('app.current_user_id',true),'')::uuid,
                                auth_user_id()),
         resolution_notes = p_notes,
         resolution_document_id = p_resolution_document_id
   where id = p_deficiency_id;

  update tasks
     set status='completed', completed_at=now(), completion_notes=p_notes
   where entity_type='application' and entity_id=v_def.application_id
     and status in ('open','in_progress')
     and title like format('Deficiency %s:%%', v_def.deficiency_number);

  select count(*) into v_open from deficiencies
   where application_id = v_def.application_id and deleted_at is null
     and is_blocking and status in ('open','sent','in_progress');

  perform emit_event('deficiency.resolved','application',v_def.application_id,
    jsonb_build_object(
      'deficiency_id', p_deficiency_id,
      'deficiency_number', v_def.deficiency_number,
      'notes', p_notes,
      'remaining_blocking', v_open));
end;
$$;

create or replace function waive_deficiency(p_deficiency_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_def deficiencies%rowtype;
begin
  if p_reason is null or btrim(p_reason) = '' then
    perform raise_business_error('REASON_REQUIRED','A waiver reason is mandatory');
  end if;
  -- Waiving overrides a control, so it needs approval authority, not edit.
  if not (has_permission('documents','approve') or is_super_admin()) then
    perform log_authorization_denial('api','missing_permission',null,'documents.approve',
                                     null,'deficiency',p_deficiency_id);
    perform raise_business_error('PERMISSION_DENIED',
      'documents.approve is required to waive a deficiency');
  end if;

  select * into v_def from deficiencies where id=p_deficiency_id and deleted_at is null;
  if not found then
    perform raise_business_error('INVALID_ASSIGNMENT','Unknown deficiency');
  end if;

  update deficiencies
     set status='waived', waived_by = coalesce(
           nullif(current_setting('app.current_user_id',true),'')::uuid, auth_user_id()),
         waiver_reason = p_reason, resolved_at = now()
   where id = p_deficiency_id;

  perform emit_event('deficiency.waived','application',v_def.application_id,
    jsonb_build_object('deficiency_id', p_deficiency_id,
                       'deficiency_number', v_def.deficiency_number,
                       'reason', p_reason));
end;
$$;

-- ── Escalate overdue deficiencies ──────────────────────────────────────────
create or replace function escalate_overdue_deficiencies()
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare r record; v_count integer := 0;
begin
  for r in
    select d.*, a.application_number
    from deficiencies d
    join applications a on a.id = d.application_id
    where d.deleted_at is null
      and d.status in ('open','sent','in_progress')
      and d.due_at < now()
      and d.severity <> 'urgent'
  loop
    update deficiencies set severity = 'urgent' where id = r.id;

    perform emit_event('deficiency.escalated','application',r.application_id,
      jsonb_build_object(
        'deficiency_id', r.id, 'deficiency_number', r.deficiency_number,
        'title', r.title, 'due_at', r.due_at,
        'overdue_hours', extract(epoch from (now() - r.due_at))::integer / 3600));
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

insert into scheduled_jobs (code, name, description, cron_expression, handler, is_enabled)
values ('escalate_deficiencies','Escalate overdue deficiencies',
        'Raises severity and emits an event for deficiencies past their due date.',
        '0 */4 * * *','sql:escalate_overdue_deficiencies', true)
on conflict (code) do nothing;

-- ═══════════════════════════════════════════════════════════════════════════
-- 3. READ API
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function deficiency_queue(
  p_scope text default 'open',
  p_limit integer default 50
)
returns table (
  deficiency_id      uuid,
  deficiency_number  text,
  application_id     uuid,
  application_number text,
  customer_name      text,
  deficiency_type    text,
  title              text,
  severity           priority_level,
  is_blocking        boolean,
  status             text,
  raised_by_department text,
  due_at             timestamptz,
  is_overdue         boolean,
  days_open          numeric,
  raised_at          timestamptz
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select
    d.id, d.deficiency_number, a.id, a.application_number,
    trim(coalesce(c.first_name,'') || ' ' || coalesce(c.last_name,'')),
    d.deficiency_type, d.title, d.severity, d.is_blocking, d.status,
    dep.name, d.due_at,
    (d.due_at is not null and d.due_at < now()
     and d.status in ('open','sent','in_progress')),
    round(extract(epoch from (now() - d.raised_at)) / 86400.0, 2),
    d.raised_at
  from deficiencies d
  join applications a on a.id = d.application_id
  join customers c on c.id = a.customer_id
  left join departments dep on dep.id = d.raised_by_department_id
  where d.deleted_at is null
    and case p_scope
      when 'open'      then d.status in ('open','sent','in_progress')
      when 'mine'      then d.status in ('open','sent','in_progress')
                            and d.raised_by_department_id = auth_department_id()
      when 'blocking'  then d.is_blocking and d.status in ('open','sent','in_progress')
      when 'overdue'   then d.due_at < now() and d.status in ('open','sent','in_progress')
      when 'sent'      then d.status = 'sent'
      when 'resolved'  then d.status = 'resolved'
      when 'waived'    then d.status = 'waived'
      else true
    end
  order by
    (d.due_at is not null and d.due_at < now()) desc,
    case d.severity when 'urgent' then 1 when 'high' then 2
                    when 'medium' then 3 else 4 end,
    d.raised_at
  limit greatest(1, least(p_limit, 200));
$$;

-- Deficiency list for one application (Phase 09: "Generate deficiency list").
create or replace function application_deficiency_list(p_application_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    'application_id', p_application_id,
    'total',    (select count(*) from deficiencies
                  where application_id=p_application_id and deleted_at is null),
    'open',     (select count(*) from deficiencies
                  where application_id=p_application_id and deleted_at is null
                    and status in ('open','sent','in_progress')),
    'blocking', (select count(*) from deficiencies
                  where application_id=p_application_id and deleted_at is null
                    and is_blocking and status in ('open','sent','in_progress')),
    'by_type',  coalesce((select jsonb_object_agg(deficiency_type, n)
                  from (select deficiency_type, count(*) n from deficiencies
                        where application_id=p_application_id and deleted_at is null
                          and status in ('open','sent','in_progress')
                        group by deficiency_type) x), '{}'::jsonb),
    'items',    coalesce((select jsonb_agg(jsonb_build_object(
                    'id', d.id, 'number', d.deficiency_number,
                    'type', d.deficiency_type, 'title', d.title,
                    'description', d.description, 'action', d.required_action,
                    'severity', d.severity, 'blocking', d.is_blocking,
                    'status', d.status, 'due_at', d.due_at,
                    'overdue', d.due_at < now() and d.status in ('open','sent','in_progress'))
                    order by d.raised_at)
                  from deficiencies d
                  where d.application_id = p_application_id and d.deleted_at is null),
                  '[]'::jsonb)
  );
$$;

create or replace function report_deficiencies(
  p_from date default (current_date - 30),
  p_to   date default current_date
)
returns table (
  deficiency_type   text,
  raised            bigint,
  resolved          bigint,
  waived            bigint,
  still_open        bigint,
  avg_resolution_days numeric,
  overdue           bigint
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select
    d.deficiency_type,
    count(*),
    count(*) filter (where d.status='resolved'),
    count(*) filter (where d.status='waived'),
    count(*) filter (where d.status in ('open','sent','in_progress')),
    round(avg(extract(epoch from (d.resolved_at - d.raised_at)) / 86400.0)
          filter (where d.resolved_at is not null), 2),
    count(*) filter (where d.due_at < now()
                       and d.status in ('open','sent','in_progress'))
  from deficiencies d
  where d.deleted_at is null
    and d.raised_at::date between p_from and p_to
  group by d.deficiency_type
  order by count(*) desc;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 4. RLS
-- ═══════════════════════════════════════════════════════════════════════════

alter table deficiencies enable row level security;
alter table deficiencies force row level security;

create policy deficiencies_read on public.deficiencies
  for select to authenticated
  using (
    (select is_super_admin())
    or exists (
      select 1 from applications a
      where a.id = deficiencies.application_id
        and (select can_access_case(a.assigned_to_id, a.org_unit_id,
                                    a.partner_id, a.customer_id)))
  );

create policy deficiencies_write on public.deficiencies
  for all to authenticated
  using ((select has_permission('documents','edit'))
         or (select has_permission('applications','edit')))
  with check ((select has_permission('documents','edit'))
         or (select has_permission('applications','edit')));

-- ═══════════════════════════════════════════════════════════════════════════
-- 5. GRANTS
-- ═══════════════════════════════════════════════════════════════════════════

grant execute on function verify_document(uuid,text,text,text,text) to authenticated;
grant execute on function verify_documents_bulk(uuid[],text,text) to authenticated;
grant execute on function raise_deficiency(uuid,text,text,text,uuid,uuid,uuid,uuid,uuid,priority_level,boolean,text,boolean,boolean,integer) to authenticated;
grant execute on function detect_missing_documents(uuid) to authenticated;
grant execute on function detect_expired_documents(uuid) to authenticated;
grant execute on function send_correction_request(uuid,uuid[],text) to authenticated;
grant execute on function resolve_deficiency(uuid,uuid,text) to authenticated;
grant execute on function waive_deficiency(uuid,text) to authenticated;
grant execute on function deficiency_queue(text,integer) to authenticated;
grant execute on function application_deficiency_list(uuid) to authenticated;
grant execute on function report_deficiencies(date,date) to authenticated;

revoke execute on function escalate_overdue_deficiencies() from public, anon, authenticated;
