-- ═══════════════════════════════════════════════════════════════════════════
-- 0029 — APPROVAL ENGINE & COMMENT SYSTEM
-- Phase 06 · Steps 10, 12
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══════════════════════════════════════════════════════════════════════════
-- PART A — APPROVAL ENGINE
-- ═══════════════════════════════════════════════════════════════════════════
-- Phase 04 created `approval_matrix` (who may approve what, at which amount)
-- and `approval_requests` (a single pending decision). That covers single-step
-- approval only.
--
-- The documentation requires more: Credit escalates by loan amount through
-- four levels (Phase 5 §13); Legal and Technical run in PARALLEL (Phase 14);
-- payouts need maker-checker (Phase 10). This adds the step machinery for all
-- of it, without a module ever implementing its own approval logic.
-- ═══════════════════════════════════════════════════════════════════════════

alter table approval_requests
  add column if not exists mode text not null default 'single',
  add column if not exists current_step smallint not null default 1,
  add column if not exists total_steps smallint not null default 1,
  add column if not exists entity_label text,
  add column if not exists correlation_id uuid,
  add column if not exists due_at timestamptz,
  add column if not exists context jsonb not null default '{}';

alter table approval_requests
  drop constraint if exists approval_requests_mode_check;
alter table approval_requests
  add constraint approval_requests_mode_check
  check (mode in ('single','sequential','parallel','quorum'));

comment on column approval_requests.mode is
  'single     - one approver ends it '
  'sequential - step 1 must approve before step 2 is asked '
  'parallel   - every step is asked at once; all must approve '
  'quorum     - N of M approvals suffice (min_approvals on the step)';

-- ── Steps ───────────────────────────────────────────────────────────────────

create table approval_steps (
  id                uuid primary key default gen_random_uuid(),
  approval_request_id uuid not null references approval_requests (id) on delete cascade,

  step_number       smallint not null check (step_number >= 1),
  name              text,

  -- Who may act. Exactly one targeting mode.
  role_id           uuid references roles (id) on delete set null,
  designation_id    uuid references designations (id) on delete set null,
  employee_id       uuid references employees (id) on delete set null,
  department_id     uuid references departments (id) on delete set null,

  -- Quorum: how many distinct approvals this step needs.
  min_approvals     smallint not null default 1 check (min_approvals >= 1),
  approvals_received smallint not null default 0,

  status            approval_status not null default 'pending',
  -- Steps beyond the current one are not yet asked, in sequential mode.
  is_active         boolean not null default false,

  activated_at      timestamptz,
  decided_at        timestamptz,
  due_at            timestamptz,

  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),

  constraint approval_steps_target check (
    num_nonnulls(role_id, designation_id, employee_id, department_id) >= 1)
);

create unique index uq_approval_steps on approval_steps (approval_request_id, step_number);
create index idx_approval_steps_active on approval_steps (approval_request_id)
  where is_active and status = 'pending';

-- ── Decisions (the audit trail of who said what) ────────────────────────────

create table approval_decisions (
  id                uuid primary key default gen_random_uuid(),
  approval_request_id uuid not null references approval_requests (id) on delete cascade,
  approval_step_id  uuid not null references approval_steps (id) on delete cascade,

  -- approved | rejected | returned | delegated | abstained
  decision          text not null,
  decided_by        uuid not null references users (id) on delete restrict,
  decided_by_employee_id uuid references employees (id) on delete set null,
  comments          text,
  -- Conditions attached to a conditional approval.
  conditions        text,

  -- Populated when the decider acted on someone else's behalf.
  delegated_from    uuid references users (id) on delete set null,

  ip_address        inet,
  decided_at        timestamptz not null default now(),

  constraint approval_decisions_decision check (decision in
    ('approved','rejected','returned','delegated','abstained'))
);

create index idx_approval_decisions_request on approval_decisions (approval_request_id, decided_at);
create unique index uq_approval_decision_once
  on approval_decisions (approval_step_id, decided_by)
  where decision in ('approved','rejected');

comment on index uq_approval_decision_once is
  'One person cannot approve the same step twice — which would otherwise let a '
  'single user satisfy a quorum on their own.';

-- ── Create an approval request ──────────────────────────────────────────────

create or replace function request_approval(
  p_activity      text,
  p_entity_type   text,
  p_entity_id     uuid,
  p_amount        numeric default null,
  p_mode          text default 'single',
  p_entity_label  text default null,
  p_context       jsonb default '{}',
  p_due_at        timestamptz default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_request uuid;
  v_company uuid;
  v_actor   uuid := coalesce(
              nullif(current_setting('app.current_user_id', true), '')::uuid,
              auth_user_id());
  r         record;
  v_steps   smallint := 0;
begin
  select id into v_company from companies where deleted_at is null
  order by created_at limit 1;

  insert into approval_requests (
    activity, entity_type, entity_id, amount, mode,
    entity_label, context, due_at, requested_by, status
  ) values (
    p_activity, p_entity_type, p_entity_id, p_amount, p_mode,
    p_entity_label, coalesce(p_context, '{}'), p_due_at, v_actor, 'pending'
  )
  returning id into v_request;

  -- Build the step ladder from the approval matrix, filtered by amount band.
  -- This is why credit thresholds are data: changing them changes the ladder
  -- with no code deployment.
  for r in
    select *
    from approval_matrix am
    where am.company_id = v_company
      and am.activity = p_activity
      and am.is_active
      and (am.effective_to is null or am.effective_to >= current_date)
      and am.effective_from <= current_date
      and (p_amount is null
           or ((am.min_amount is null or p_amount >= am.min_amount)
           and (am.max_amount is null or p_amount <= am.max_amount)))
    order by am.level
  loop
    v_steps := v_steps + 1;
    insert into approval_steps (
      approval_request_id, step_number, name,
      role_id, designation_id, employee_id,
      min_approvals, is_active, activated_at, due_at
    ) values (
      v_request, r.level, format('Level %s', r.level),
      r.role_id, r.designation_id, r.employee_id,
      r.approvers_required,
      -- Sequential asks step 1 only; parallel/quorum ask everyone now.
      (p_mode <> 'sequential' or r.level = 1),
      case when (p_mode <> 'sequential' or r.level = 1) then now() end,
      p_due_at
    );
  end loop;

  if v_steps = 0 then
    -- No matrix row matched. Fail loudly: silently auto-approving because
    -- nobody configured an authority is how unapproved money leaves a company.
    delete from approval_requests where id = v_request;
    raise exception
      'No approval authority configured for activity "%" at amount %',
      p_activity, coalesce(p_amount::text, 'n/a')
      using errcode = 'P0002',
            hint = 'Add a row to approval_matrix for this activity and amount band.';
  end if;

  update approval_requests set total_steps = v_steps where id = v_request;

  perform emit_event(
    'approval.requested', p_entity_type, p_entity_id,
    jsonb_build_object(
      'request_id', v_request,
      'activity', p_activity,
      'amount', p_amount,
      'mode', p_mode,
      'total_steps', v_steps,
      'entity_label', p_entity_label));

  return v_request;
end;
$$;

-- ── May the caller decide this step? ────────────────────────────────────────

create or replace function can_decide_step(p_step_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_step  approval_steps%rowtype;
  v_req   approval_requests%rowtype;
  v_emp   uuid := auth_employee_id();
  v_ok    boolean := false;
begin
  select * into v_step from approval_steps where id = p_step_id;
  if not found or not v_step.is_active or v_step.status <> 'pending' then
    return false;
  end if;

  select * into v_req from approval_requests where id = v_step.approval_request_id;

  -- Segregation of duties: the requester may never approve their own request.
  -- Ref: Phase 10 Financial Controls, maker-checker.
  if v_req.requested_by = auth_user_id() then
    return false;
  end if;

  if v_step.employee_id is not null and v_step.employee_id = v_emp then
    v_ok := true;
  end if;

  if not v_ok and v_step.role_id is not null then
    v_ok := exists (
      select 1 from user_roles ur
      where ur.user_id = auth_user_id() and ur.role_id = v_step.role_id
        and (ur.valid_until is null or ur.valid_until > now()));
  end if;

  if not v_ok and v_step.designation_id is not null then
    v_ok := exists (
      select 1 from employees e
      where e.id = v_emp and e.designation_id = v_step.designation_id
        and e.deleted_at is null);
  end if;

  if not v_ok and v_step.department_id is not null then
    v_ok := (auth_department_id() = v_step.department_id);
  end if;

  return v_ok;
end;
$$;

-- ── Record a decision ───────────────────────────────────────────────────────

create or replace function decide_approval(
  p_request_id uuid,
  p_decision   text,
  p_comments   text default null,
  p_conditions text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_req    approval_requests%rowtype;
  v_step   approval_steps%rowtype;
  v_actor  uuid := coalesce(
             nullif(current_setting('app.current_user_id', true), '')::uuid,
             auth_user_id());
  v_next   approval_steps%rowtype;
  v_all_ok boolean;
  v_final  text;
begin
  if p_decision not in ('approved','rejected','returned') then
    raise exception 'Decision must be approved, rejected or returned'
      using errcode = '22023';
  end if;

  select * into v_req from approval_requests where id = p_request_id for update;
  if not found then
    raise exception 'Unknown approval request %', p_request_id using errcode = 'P0002';
  end if;
  if v_req.status <> 'pending' then
    raise exception 'Approval request is already %', v_req.status using errcode = '22023';
  end if;

  -- Find an active step this caller may decide.
  select s.* into v_step
  from approval_steps s
  where s.approval_request_id = p_request_id
    and s.is_active and s.status = 'pending'
    and can_decide_step(s.id)
  order by s.step_number
  limit 1;

  if not found then
    perform log_authorization_denial(
      'api', 'missing_role', null, null, null, v_req.entity_type, v_req.entity_id);
    raise exception 'You are not an authorised approver for this request'
      using errcode = '42501',
            hint = 'The requester may never approve their own request.';
  end if;

  insert into approval_decisions (
    approval_request_id, approval_step_id, decision,
    decided_by, decided_by_employee_id, comments, conditions
  ) values (
    p_request_id, v_step.id, p_decision,
    v_actor, auth_employee_id(), p_comments, p_conditions
  );

  -- ── Rejection or return ends the whole request immediately ────────────────
  if p_decision in ('rejected','returned') then
    v_final := case p_decision when 'rejected' then 'rejected' else 'on_hold' end;

    update approval_steps
       set status = case p_decision when 'rejected' then 'rejected' else 'on_hold' end,
           decided_at = now(), is_active = false
     where approval_request_id = p_request_id and status = 'pending';

    update approval_requests
       set status = v_final::approval_status,
           decided_by = v_actor, decided_at = now(), decision_notes = p_comments
     where id = p_request_id;

    perform emit_event(
      case p_decision when 'rejected' then 'approval.rejected'
                      else 'approval.returned' end,
      v_req.entity_type, v_req.entity_id,
      jsonb_build_object(
        'request_id', p_request_id, 'activity', v_req.activity,
        'step', v_step.step_number, 'comments', p_comments));

    return jsonb_build_object(
      'decided', true, 'final', true, 'status', v_final);
  end if;

  -- ── Approval: advance the step's quorum ───────────────────────────────────
  update approval_steps
     set approvals_received = approvals_received + 1,
         status = case when approvals_received + 1 >= min_approvals
                       then 'approved'::approval_status else 'pending'::approval_status end,
         decided_at = case when approvals_received + 1 >= min_approvals then now() end,
         is_active = case when approvals_received + 1 >= min_approvals then false else true end
   where id = v_step.id
  returning * into v_step;

  -- Quorum not yet met on this step.
  if v_step.status = 'pending' then
    return jsonb_build_object(
      'decided', true, 'final', false,
      'awaiting', v_step.min_approvals - v_step.approvals_received,
      'step', v_step.step_number);
  end if;

  -- Sequential: open the next step.
  if v_req.mode = 'sequential' then
    select * into v_next
    from approval_steps
    where approval_request_id = p_request_id and step_number > v_step.step_number
      and status = 'pending'
    order by step_number limit 1;

    if found then
      update approval_steps
         set is_active = true, activated_at = now()
       where id = v_next.id;

      update approval_requests set current_step = v_next.step_number
       where id = p_request_id;

      perform emit_event(
        'approval.step_advanced', v_req.entity_type, v_req.entity_id,
        jsonb_build_object(
          'request_id', p_request_id, 'activity', v_req.activity,
          'completed_step', v_step.step_number,
          'next_step', v_next.step_number));

      return jsonb_build_object(
        'decided', true, 'final', false, 'next_step', v_next.step_number);
    end if;
  end if;

  -- Every step approved?
  select bool_and(s.status = 'approved') into v_all_ok
  from approval_steps s where s.approval_request_id = p_request_id;

  if coalesce(v_all_ok, false) then
    update approval_requests
       set status = 'approved', decided_by = v_actor, decided_at = now(),
           decision_notes = p_comments
     where id = p_request_id;

    perform emit_event(
      'approval.granted', v_req.entity_type, v_req.entity_id,
      jsonb_build_object(
        'request_id', p_request_id, 'activity', v_req.activity,
        'amount', v_req.amount, 'comments', p_comments,
        'conditions', p_conditions));

    return jsonb_build_object('decided', true, 'final', true, 'status', 'approved');
  end if;

  return jsonb_build_object('decided', true, 'final', false);
end;
$$;

-- ── My approval queue ───────────────────────────────────────────────────────

create or replace function my_pending_approvals(p_limit integer default 50)
returns table (
  request_id uuid, activity text, entity_type text, entity_id uuid,
  entity_label text, amount numeric, step_number smallint,
  total_steps smallint, requested_at timestamptz, due_at timestamptz,
  is_overdue boolean
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select
    ar.id, ar.activity, ar.entity_type, ar.entity_id,
    ar.entity_label, ar.amount, s.step_number,
    ar.total_steps, ar.requested_at, s.due_at,
    (s.due_at is not null and s.due_at < now())
  from approval_requests ar
  join approval_steps s on s.approval_request_id = ar.id
  where ar.status = 'pending'
    and s.is_active and s.status = 'pending'
    and can_decide_step(s.id)
  order by
    (s.due_at is not null and s.due_at < now()) desc,
    ar.requested_at
  limit greatest(1, least(p_limit, 200));
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- PART B — COMMENT SYSTEM
-- ═══════════════════════════════════════════════════════════════════════════
-- One generic table for every entity. `ticket_comments` from Phase 04 remains
-- until the support module is ported.
--
-- Visibility is a first-class column, not a convention. Getting this wrong
-- leaks an internal credit note to a customer, so it is enforced structurally.
-- ═══════════════════════════════════════════════════════════════════════════

create table comments (
  id              uuid primary key default gen_random_uuid(),

  entity_type     text not null,
  entity_id       uuid not null,

  -- Threading.
  parent_comment_id uuid references comments (id) on delete cascade,
  thread_root_id  uuid references comments (id) on delete cascade,

  body            text not null,

  -- internal    : staff only
  -- department  : the named department only
  -- customer    : visible to the customer
  -- partner     : visible to the partner
  -- approval    : attached to an approval decision; staff only
  visibility      text not null default 'internal',
  department_id   uuid references departments (id) on delete set null,

  -- What kind of note this is (drives icon and filtering).
  comment_type    text not null default 'note',

  author_user_id  uuid references users (id) on delete set null,
  -- Denormalised so a deleted user does not blank the thread.
  author_name     text,
  author_role     text,

  is_edited       boolean not null default false,
  edited_at       timestamptz,
  is_pinned       boolean not null default false,

  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  deleted_at      timestamptz,

  constraint comments_visibility check (visibility in
    ('internal','department','customer','partner','approval')),
  constraint comments_type check (comment_type in
    ('note','question','answer','approval_note','rejection_reason',
     'status_note','system','customer_message')),
  constraint comments_department_required check (
    visibility <> 'department' or department_id is not null),
  constraint comments_body_not_empty check (btrim(body) <> ''),
  constraint comments_no_self_parent check (parent_comment_id is null or parent_comment_id <> id)
);

create index idx_comments_entity on comments (entity_type, entity_id, created_at desc)
  where deleted_at is null;
create index idx_comments_thread on comments (thread_root_id, created_at)
  where deleted_at is null and thread_root_id is not null;
create index idx_comments_author on comments (author_user_id, created_at desc);
create index idx_comments_external on comments (entity_type, entity_id, created_at desc)
  where deleted_at is null and visibility in ('customer','partner');
create index idx_comments_body_trgm on comments using gin (body gin_trgm_ops);

create table comment_mentions (
  id              uuid primary key default gen_random_uuid(),
  comment_id      uuid not null references comments (id) on delete cascade,
  mentioned_user_id uuid not null references users (id) on delete cascade,
  -- Set once the mention has produced a notification.
  notified_at     timestamptz,
  read_at         timestamptz,
  created_at      timestamptz not null default now()
);

create unique index uq_comment_mention on comment_mentions (comment_id, mentioned_user_id);
create index idx_comment_mentions_user on comment_mentions (mentioned_user_id, created_at desc)
  where read_at is null;

create table comment_attachments (
  id              uuid primary key default gen_random_uuid(),
  comment_id      uuid not null references comments (id) on delete cascade,
  document_id     uuid references documents (id) on delete set null,
  file_name       text not null,
  bucket          text,
  object_path     text,
  mime_type       text,
  file_size_bytes bigint,
  created_at      timestamptz not null default now()
);

create index idx_comment_attachments_comment on comment_attachments (comment_id);

-- ── Post a comment ──────────────────────────────────────────────────────────

create or replace function post_comment(
  p_entity_type   text,
  p_entity_id     uuid,
  p_body          text,
  p_visibility    text default 'internal',
  p_comment_type  text default 'note',
  p_parent_comment_id uuid default null,
  p_department_id uuid default null,
  p_mention_user_ids uuid[] default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_id     uuid;
  v_actor  uuid := coalesce(
             nullif(current_setting('app.current_user_id', true), '')::uuid,
             auth_user_id());
  v_name   text;
  v_role   text;
  v_root   uuid;
  v_uid    uuid;
begin
  if v_actor is null then
    raise exception 'Authentication required to comment' using errcode = '42501';
  end if;
  if p_body is null or btrim(p_body) = '' then
    raise exception 'Comment body cannot be empty' using errcode = '23514';
  end if;

  select full_name into v_name from users where id = v_actor;
  select r.code into v_role
  from user_roles ur join roles r on r.id = ur.role_id
  where ur.user_id = v_actor and (ur.valid_until is null or ur.valid_until > now())
  limit 1;

  if p_parent_comment_id is not null then
    select coalesce(thread_root_id, id) into v_root
    from comments where id = p_parent_comment_id;
  end if;

  insert into comments (
    entity_type, entity_id, parent_comment_id, thread_root_id,
    body, visibility, department_id, comment_type,
    author_user_id, author_name, author_role
  ) values (
    p_entity_type, p_entity_id, p_parent_comment_id, v_root,
    p_body, p_visibility,
    coalesce(p_department_id,
             case when p_visibility = 'department' then auth_department_id() end),
    p_comment_type,
    v_actor, v_name, v_role
  )
  returning id into v_id;

  if p_mention_user_ids is not null then
    foreach v_uid in array p_mention_user_ids loop
      insert into comment_mentions (comment_id, mentioned_user_id)
      values (v_id, v_uid)
      on conflict do nothing;
    end loop;
  end if;

  perform emit_event(
    'comment.posted', p_entity_type, p_entity_id,
    jsonb_build_object(
      'comment_id', v_id,
      'visibility', p_visibility,
      'comment_type', p_comment_type,
      'author_name', v_name,
      'excerpt', left(p_body, 140),
      'mentioned_user_ids', to_jsonb(coalesce(p_mention_user_ids, '{}'::uuid[])),
      'is_internal', p_visibility in ('internal','department','approval')));

  return v_id;
end;
$$;

-- ── Read comments, respecting visibility ────────────────────────────────────

create or replace function get_comments(
  p_entity_type text,
  p_entity_id   uuid,
  p_limit       integer default 100
)
returns setof comments
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select c.*
  from comments c
  where c.entity_type = p_entity_type
    and c.entity_id = p_entity_id
    and c.deleted_at is null
    and (
      -- Staff see internal notes; their own department's notes; and anything
      -- shared outward.
      (auth_employee_id() is not null and c.visibility in ('internal','customer','partner','approval'))
      or (auth_employee_id() is not null and c.visibility = 'department'
          and c.department_id = auth_department_id())
      or (auth_customer_id() is not null and c.visibility = 'customer')
      or (auth_partner_id()  is not null and c.visibility = 'partner')
      or is_super_admin()
    )
  order by c.is_pinned desc, c.created_at
  limit greatest(1, least(p_limit, 500));
$$;

comment on function get_comments is
  'Visibility is enforced here AND by RLS on the comments table. Two layers on '
  'purpose: this function shapes the thread, RLS guarantees the boundary even '
  'if a future caller bypasses the function.';

-- ═══════════════════════════════════════════════════════════════════════════
-- GRANTS
-- ═══════════════════════════════════════════════════════════════════════════

grant execute on function request_approval(text,text,uuid,numeric,text,text,jsonb,timestamptz) to authenticated;
grant execute on function decide_approval(uuid,text,text,text) to authenticated;
grant execute on function can_decide_step(uuid) to authenticated;
grant execute on function my_pending_approvals(integer) to authenticated;
grant execute on function post_comment(text,uuid,text,text,text,uuid,uuid,uuid[]) to authenticated;
grant execute on function get_comments(text,uuid,integer) to authenticated;
