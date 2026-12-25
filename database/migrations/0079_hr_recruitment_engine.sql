-- ═══════════════════════════════════════════════════════════════════════════
-- 0079 — BRANCH EMPLOYEE RECRUITMENT, APPROVAL & ONBOARDING
-- Ref: "Branch Employee Recruitment, Approval & Onboarding System" and the
--      "Employee Application & Personal Information Form".
-- ═══════════════════════════════════════════════════════════════════════════
-- Two connected workflows:
--
--  (1) MANPOWER APPROVAL   BSM request → RSM → NSM → Head Office
--      "No unapproved vacancy, no hiring." Only an approved request opens a
--      vacancy, and only until it expires or its headcount is filled.
--
--  (2) CANDIDATE → EMPLOYEE
--      applied → screening → interview → shortlist → selection approval
--      (RSM → NSM → Head Office confirms candidate AND compensation) →
--      document & background verification → offer → acceptance → joining →
--      activation (Employee ID BE501…, login, role) → probation review
--
-- Controls enforced here, not in the UI:
--   • a BSM can raise a request and register candidates but can never approve,
--     promise salary, issue an offer or activate anyone
--   • RSM/NSM reviews apply only to requests inside their own org scope
--   • no offer before verification; no activation before acceptance + joining
--   • candidate bank / family / nominee details live in a separate table that
--     only HR and Head Office can read
--   • every transition is audit-logged (who, when, what, why)
--   • a candidate who fails verification, declines or never joins frees the
--     vacancy WITHOUT repeating the manpower approval
-- ═══════════════════════════════════════════════════════════════════════════

begin;

-- ═══════════════════════════════════════════════════════════════════════════
-- 1. PERMISSIONS & ROLES
-- ═══════════════════════════════════════════════════════════════════════════

insert into permissions (code, resource, action, module, description) values
  ('hr_recruit.view',    'hr_recruit', 'view',    'hr', 'View all recruitment requests and candidates'),
  ('hr_recruit.create',  'hr_recruit', 'create',  'hr', 'Raise manpower requests and register candidates (branch level)'),
  ('hr_recruit.edit',    'hr_recruit', 'edit',    'hr', 'HR operations: screening, interviews, verification, offers, joining'),
  ('hr_recruit.approve', 'hr_recruit', 'approve', 'hr', 'Head Office approval of positions, selections and compensation'),
  ('hr_recruit.assign',  'hr_recruit', 'assign',  'hr', 'Activate employees (Employee ID, role, login)'),
  ('hr_recruit_review.view', 'hr_recruit_review', 'view', 'hr', 'Open the RSM / NSM recruitment review queue')
on conflict (code) do nothing;

do $$
declare
  v_company uuid;
  m record;
begin
  select id into v_company from companies where deleted_at is null order by created_at limit 1;
  if v_company is null then return; end if;

  insert into roles (company_id, code, name, description, principal_type, scope_level, is_system)
  values (v_company, 'commission_based_employee', 'Commission-Based Employee',
          'Eligible sourcing and business generation under an approved commission scheme',
          'employee', 'self', false)
  on conflict do nothing;

  for m in
    select role_code, perm from (values
      ('system_admin','hr_recruit.view'), ('system_admin','hr_recruit.edit'), ('system_admin','hr_recruit.assign'),
      ('hr_manager','hr_recruit.view'),   ('hr_manager','hr_recruit.edit'),
      ('hr_executive','hr_recruit.view'), ('hr_executive','hr_recruit.edit'),
      ('head_hr','hr_recruit.view'),      ('head_hr','hr_recruit.edit'),      ('head_hr','hr_recruit.approve'),
      ('md','hr_recruit.view'),  ('md','hr_recruit.approve'),
      ('ceo','hr_recruit.view'), ('ceo','hr_recruit.approve'),
      ('bsm','hr_recruit.create'), ('branch_manager','hr_recruit.create'),
      ('nsm','hr_recruit_review.view'), ('zsm','hr_recruit_review.view'), ('rsm','hr_recruit_review.view'),
      ('commission_based_employee','dashboard.view'), ('commission_based_employee','leads.view'),
      ('commission_based_employee','leads.create'), ('commission_based_employee','customers.view'),
      ('commission_based_employee','commissions.view')
    ) as x(role_code, perm)
  loop
    insert into role_permissions (role_id, permission_id)
    select r.id, p.id from roles r, permissions p
     where r.company_id = v_company and r.code = m.role_code and r.deleted_at is null and p.code = m.perm
    on conflict (role_id, permission_id) do nothing;
  end loop;
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 2. TABLES
-- ═══════════════════════════════════════════════════════════════════════════

create table hr_manpower_requests (
  id                 uuid primary key default gen_random_uuid(),
  company_id         uuid not null references companies (id) on delete restrict,
  request_code       text not null unique,
  org_unit_id        uuid not null references org_units (id) on delete restrict,
  role_type          text not null check (role_type in ('rm','telecaller','field_staff','commission_based')),
  headcount          smallint not null check (headcount between 1 and 50),
  reason             text not null check (reason in ('new_business','workload','replacement','expansion')),
  proposed_joining_date date,
  employment_type    text not null default 'full_time'
                       check (employment_type in ('full_time','part_time','fixed_term','commission_based')),
  proposed_compensation text,
  justification      text,
  reporting_manager_user_id uuid references users (id) on delete set null,
  requested_by       uuid not null references users (id) on delete restrict,
  status             text not null default 'draft' check (status in
                       ('draft','under_rsm_review','under_nsm_review','pending_head_office',
                        'approved','rejected','returned','cancelled','filled')),
  -- Head Office's decision (may differ from what was asked)
  approved_headcount smallint,
  approved_compensation text,
  vacancy_expires_on date,
  approved_by        uuid references users (id) on delete set null,
  approved_at        timestamptz,
  positions_filled   smallint not null default 0 check (positions_filled >= 0),
  last_remarks       text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index idx_hr_req_org on hr_manpower_requests (org_unit_id);
create index idx_hr_req_status on hr_manpower_requests (status);

create table hr_candidates (
  id                 uuid primary key default gen_random_uuid(),
  company_id         uuid not null references companies (id) on delete restrict,
  candidate_code     text not null unique,
  request_id         uuid not null references hr_manpower_requests (id) on delete restrict,
  full_name          text not null,
  phone              text not null check (phone ~ '^[6-9][0-9]{9}$'),
  email              text,
  source             text,
  -- Non-sensitive application form answers
  form_data          jsonb not null default '{}'::jsonb,
  status             text not null default 'applied' check (status in
                       ('applied','screening','interview_scheduled','interview_completed','shortlisted',
                        'selection_rsm','selection_nsm','selection_head_office','verification',
                        'offer_pending','offer_sent','offer_accepted','offer_declined','joining',
                        'ready_for_login','active','rejected','withdrawn')),
  rejection_reason   text,
  -- Selection recommendations
  proposed_compensation text,
  recommended_by     uuid references users (id) on delete set null,
  approved_compensation text,
  approved_joining_date date,
  selection_approved_by uuid references users (id) on delete set null,
  selection_approved_at timestamptz,
  -- Verification: item → {status, remarks, by, at}
  verification       jsonb not null default '{}'::jsonb,
  -- Offer
  offer_issued_at    timestamptz,
  offer_expires_on   date,
  offer_response_at  timestamptz,
  -- Joining
  actual_joining_date date,
  joining_checklist  jsonb not null default '{}'::jsonb,
  joining_completed_at timestamptz,
  -- Activation
  employee_code      text,
  user_id            uuid references users (id) on delete set null,
  activated_at       timestamptz,
  probation_review_date date,
  probation_outcome  text check (probation_outcome is null or probation_outcome in ('confirmed','extended','not_confirmed')),
  probation_remarks  text,
  created_by         uuid references users (id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index idx_hr_cand_req on hr_candidates (request_id);
create index idx_hr_cand_status on hr_candidates (status);
create unique index uq_hr_cand_phone_open on hr_candidates (request_id, phone)
  where status not in ('rejected','withdrawn','offer_declined');

-- Bank, family and insurance-nominee details: HR / Head Office only.
create table hr_candidate_sensitive (
  candidate_id uuid primary key references hr_candidates (id) on delete cascade,
  data         jsonb not null default '{}'::jsonb,
  updated_at   timestamptz not null default now()
);

create table hr_interviews (
  id             uuid primary key default gen_random_uuid(),
  candidate_id   uuid not null references hr_candidates (id) on delete cascade,
  round_number   smallint not null default 1,
  round_type     text not null default 'branch' check (round_type in ('branch','regional','hr','final')),
  interviewer_user_id uuid references users (id) on delete set null,
  interviewer_name text,
  scheduled_at   timestamptz,
  conducted_at   timestamptz,
  rating         smallint check (rating is null or rating between 1 and 5),
  feedback       text,
  concerns       text,
  recommendation text check (recommendation is null or recommendation in ('select','reject','hold')),
  created_at     timestamptz not null default now()
);
create index idx_hr_int_cand on hr_interviews (candidate_id);

create table hr_events (
  id            uuid primary key default gen_random_uuid(),
  entity_type   text not null check (entity_type in ('request','candidate')),
  entity_id     uuid not null,
  actor_user_id uuid references users (id) on delete set null,
  actor_name    text,
  action        text not null,
  from_status   text,
  to_status     text,
  remarks       text,
  created_at    timestamptz not null default now()
);
create index idx_hr_events_entity on hr_events (entity_type, entity_id, created_at);

-- ═══════════════════════════════════════════════════════════════════════════
-- 3. HELPERS
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function hr_is_hr()
returns boolean language sql stable security definer
set search_path = pg_catalog, public
as $$ select is_super_admin() or has_permission('hr_recruit', 'edit') $$;

create or replace function hr_is_approver()
returns boolean language sql stable security definer
set search_path = pg_catalog, public
as $$ select is_super_admin() or has_permission('hr_recruit', 'approve') $$;

create or replace function hr_in_scope(p_org uuid)
returns boolean language sql stable security definer
set search_path = pg_catalog, public
as $$ select p_org = any (auth_org_unit_scope()) $$;

create or replace function hr_log(
  p_type text, p_id uuid, p_action text, p_from text, p_to text, p_remarks text
) returns void
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v_user uuid := auth_user_id();
begin
  insert into hr_events (entity_type, entity_id, actor_user_id, actor_name, action, from_status, to_status, remarks)
  values (p_type, p_id, v_user, onb_actor_name(v_user), p_action, p_from, p_to, p_remarks);
end;
$$;

create or replace function hr_require_actor()
returns uuid language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare v uuid := auth_user_id();
begin
  if v is null then raise exception 'You must be signed in with an active account' using errcode = '42501'; end if;
  return v;
end;
$$;

create or replace function hr_can_view_request(p_id uuid)
returns boolean language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare r hr_manpower_requests;
begin
  select * into r from hr_manpower_requests where id = p_id;
  if not found then return false; end if;
  if is_super_admin() or has_permission('hr_recruit', 'view') or has_permission('hr_recruit', 'approve')
     or has_permission('hr_recruit', 'edit') then return true; end if;
  if r.requested_by = auth_user_id() then return true; end if;
  -- Reviewers and branch managers: requests inside their own org scope.
  if (has_permission('hr_recruit', 'create') or has_permission('hr_recruit_review', 'view'))
     and r.org_unit_id = any (auth_org_unit_scope()) then return true; end if;
  return false;
end;
$$;

create or replace function hr_can_view_candidate(p_id uuid)
returns boolean language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare c hr_candidates;
begin
  select * into c from hr_candidates where id = p_id;
  if not found then return false; end if;
  return hr_can_view_request(c.request_id);
end;
$$;

create or replace function hr_load_request(p_id uuid)
returns hr_manpower_requests language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare r hr_manpower_requests;
begin
  select * into r from hr_manpower_requests where id = p_id for update;
  if not found then raise exception 'Request not found' using errcode = 'P0002'; end if;
  return r;
end;
$$;

create or replace function hr_load_candidate(p_id uuid)
returns hr_candidates language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare c hr_candidates;
begin
  select * into c from hr_candidates where id = p_id for update;
  if not found then raise exception 'Candidate not found' using errcode = 'P0002'; end if;
  return c;
end;
$$;

-- Vacancy still open? (approved, not expired, headcount not reached)
create or replace function hr_vacancy_open(p_request uuid)
returns boolean language sql stable security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1 from hr_manpower_requests r
     where r.id = p_request and r.status = 'approved'
       and (r.vacancy_expires_on is null or r.vacancy_expires_on >= current_date)
       and r.positions_filled < coalesce(r.approved_headcount, r.headcount)
  )
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 4. RLS
-- ═══════════════════════════════════════════════════════════════════════════

alter table hr_manpower_requests  enable row level security;
alter table hr_candidates         enable row level security;
alter table hr_candidate_sensitive enable row level security;
alter table hr_interviews         enable row level security;
alter table hr_events             enable row level security;

create policy hr_req_read on hr_manpower_requests for select to authenticated using (hr_can_view_request(id));
create policy hr_cand_read on hr_candidates for select to authenticated using (hr_can_view_candidate(id));
create policy hr_int_read on hr_interviews for select to authenticated using (hr_can_view_candidate(candidate_id));
create policy hr_events_read on hr_events for select to authenticated using (
  case entity_type when 'request' then hr_can_view_request(entity_id)
                   else hr_can_view_candidate(entity_id) end);
create policy hr_sens_read on hr_candidate_sensitive for select to authenticated
  using (hr_is_hr() or hr_is_approver());

grant select on hr_manpower_requests, hr_candidates, hr_candidate_sensitive, hr_interviews, hr_events to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table hr_manpower_requests; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table hr_candidates;        exception when duplicate_object then null; end;
  end if;
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 5. MANPOWER REQUEST WORKFLOW
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function hr_request_create(
  p_org_unit uuid, p_role text, p_headcount int, p_reason text, p_joining date,
  p_employment_type text, p_compensation text, p_justification text, p_submit boolean default true
) returns uuid
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_user uuid := hr_require_actor();
  v_company uuid;
  v_id uuid;
  v_status text := case when p_submit then 'under_rsm_review' else 'draft' end;
begin
  if not (is_super_admin() or has_permission('hr_recruit', 'create')) then
    raise exception 'Only a branch manager can raise a manpower request' using errcode = '42501';
  end if;
  if not is_super_admin() and not hr_in_scope(p_org_unit) then
    raise exception 'You can only raise requests for your own branch' using errcode = '42501';
  end if;
  if p_org_unit is null then raise exception 'Choose the branch' using errcode = '22023'; end if;
  if coalesce(trim(p_justification), '') = '' then
    raise exception 'Give the business justification' using errcode = '22023';
  end if;
  select id into v_company from companies where deleted_at is null order by created_at limit 1;

  insert into hr_manpower_requests (
    company_id, request_code, org_unit_id, role_type, headcount, reason, proposed_joining_date,
    employment_type, proposed_compensation, justification, reporting_manager_user_id, requested_by, status
  ) values (
    v_company, onb_next_number('hr_manpower_request', 'MPR/' || to_char(now(), 'YYYY') || '/', 4, 0, to_char(now(), 'YYYY')),
    p_org_unit, p_role, p_headcount, p_reason, p_joining,
    coalesce(nullif(p_employment_type, ''), 'full_time'), p_compensation, p_justification, v_user, v_user, v_status
  ) returning id into v_id;

  perform hr_log('request', v_id, case when p_submit then 'submitted' else 'drafted' end, null, v_status, p_justification);
  if p_submit then
    perform onb_notify_role('rsm', 'Manpower request awaiting review',
      'A new ' || p_role || ' request needs your review.', '/hr/recruitment', v_id);
  end if;
  return v_id;
end;
$$;

create or replace function hr_request_submit(p_id uuid)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v_user uuid := hr_require_actor(); r hr_manpower_requests;
begin
  r := hr_load_request(p_id);
  if r.requested_by <> v_user and not is_super_admin() then
    raise exception 'Only the requester can submit this request' using errcode = '42501';
  end if;
  if r.status not in ('draft','returned') then
    raise exception 'This request has already been submitted' using errcode = '22023';
  end if;
  update hr_manpower_requests set status = 'under_rsm_review', updated_at = now() where id = p_id;
  perform hr_log('request', p_id, 'submitted', r.status, 'under_rsm_review', null);
  perform onb_notify_role('rsm', 'Manpower request awaiting review',
    'A ' || r.role_type || ' request needs your review.', '/hr/recruitment', p_id);
end;
$$;

create or replace function hr_request_cancel(p_id uuid, p_reason text default null)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v_user uuid := hr_require_actor(); r hr_manpower_requests;
begin
  r := hr_load_request(p_id);
  if r.requested_by <> v_user and not hr_is_approver() then
    raise exception 'Not permitted' using errcode = '42501';
  end if;
  if r.status in ('cancelled','filled','rejected') then
    raise exception 'This request can no longer be cancelled' using errcode = '22023';
  end if;
  update hr_manpower_requests set status = 'cancelled', last_remarks = p_reason, updated_at = now() where id = p_id;
  perform hr_log('request', p_id, 'cancelled', r.status, 'cancelled', p_reason);
end;
$$;

-- One decision function; what the caller may decide depends on the stage.
--   under_rsm_review     RSM  (own scope)   recommend | return | reject
--   under_nsm_review     NSM  (own scope)   recommend | return | reject
--   pending_head_office  Head Office        approve   | return | reject
create or replace function hr_request_decide(
  p_id uuid, p_decision text, p_remarks text,
  p_headcount int default null, p_compensation text default null, p_expires date default null
) returns text
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_user uuid := hr_require_actor();
  r hr_manpower_requests;
  v_to text;
  v_ok boolean;
begin
  if p_decision not in ('recommend','approve','return','reject') then
    raise exception 'Invalid decision' using errcode = '22023';
  end if;
  if coalesce(trim(p_remarks), '') = '' then
    raise exception 'Remarks are required for every decision' using errcode = '22023';
  end if;
  r := hr_load_request(p_id);

  v_ok := case r.status
    when 'under_rsm_review' then is_super_admin() or (onb_has_role('rsm') and hr_in_scope(r.org_unit_id))
    when 'under_nsm_review' then is_super_admin() or (onb_has_role('nsm') and hr_in_scope(r.org_unit_id))
    when 'pending_head_office' then hr_is_approver()
    else false end;
  if not v_ok then
    raise exception 'You cannot decide this request at its current stage' using errcode = '42501';
  end if;

  if p_decision = 'approve' and r.status <> 'pending_head_office' then
    raise exception 'Only Head Office approves — recommend instead' using errcode = '42501';
  end if;
  if p_decision = 'recommend' and r.status = 'pending_head_office' then
    raise exception 'Head Office approves rather than recommends' using errcode = '22023';
  end if;

  if p_decision = 'return' then v_to := 'returned';
  elsif p_decision = 'reject' then v_to := 'rejected';
  elsif p_decision = 'recommend' then v_to := case r.status when 'under_rsm_review' then 'under_nsm_review' else 'pending_head_office' end;
  else v_to := 'approved';
    if p_expires is not null and p_expires < current_date then
      raise exception 'The vacancy expiry date is in the past' using errcode = '22023';
    end if;
    if coalesce(p_headcount, r.headcount) < 1 or coalesce(p_headcount, r.headcount) > r.headcount then
      raise exception 'Approved headcount must be between 1 and the requested %', r.headcount using errcode = '22023';
    end if;
  end if;

  update hr_manpower_requests
     set status = v_to, last_remarks = p_remarks, updated_at = now(),
         approved_headcount = case when v_to = 'approved' then coalesce(p_headcount, r.headcount) else approved_headcount end,
         approved_compensation = case when v_to = 'approved' then coalesce(nullif(trim(p_compensation), ''), r.proposed_compensation) else approved_compensation end,
         vacancy_expires_on = case when v_to = 'approved' then coalesce(p_expires, current_date + 90) else vacancy_expires_on end,
         approved_by = case when v_to = 'approved' then v_user else approved_by end,
         approved_at = case when v_to = 'approved' then now() else approved_at end
   where id = p_id;

  perform hr_log('request', p_id, p_decision, r.status, v_to, p_remarks);
  perform onb_notify(r.requested_by, 'Manpower request ' || replace(v_to, '_', ' '), p_remarks, '/hr/recruitment', p_id);
  if v_to = 'under_nsm_review' then
    perform onb_notify_role('nsm', 'Manpower request awaiting review', r.request_code, '/hr/recruitment', p_id);
  elsif v_to = 'pending_head_office' then
    perform onb_notify_permission('hr_recruit', 'approve', 'Manpower request awaiting approval', r.request_code, '/hr/recruitment', p_id);
  elsif v_to = 'approved' then
    perform onb_notify_permission('hr_recruit', 'edit', 'Recruitment authorised', r.request_code || ' — vacancy open', '/hr/recruitment', p_id);
  end if;
  return v_to;
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 6. CANDIDATE WORKFLOW
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function hr_cand_move(
  c hr_candidates, p_to text, p_action text, p_remarks text
) returns void
language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  update hr_candidates set status = p_to, updated_at = now() where id = c.id;
  perform hr_log('candidate', c.id, p_action, c.status, p_to, p_remarks);
end;
$$;

-- Register a candidate against an authorised vacancy. Branch manager (own
-- branch) or HR may do it; no candidate can exist without an approved vacancy.
create or replace function hr_candidate_create(
  p_request uuid, p_name text, p_phone text, p_email text, p_source text,
  p_form jsonb default '{}'::jsonb, p_sensitive jsonb default '{}'::jsonb
) returns uuid
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_user uuid := hr_require_actor();
  r hr_manpower_requests;
  v_company uuid;
  v_id uuid;
begin
  r := hr_load_request(p_request);
  if not (hr_is_hr() or (has_permission('hr_recruit', 'create') and hr_in_scope(r.org_unit_id))) then
    raise exception 'You cannot register candidates for this request' using errcode = '42501';
  end if;
  if not hr_vacancy_open(p_request) then
    raise exception 'No unapproved vacancy, no hiring — this request has no open authorised vacancy' using errcode = '22023';
  end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Enter the candidate''s name' using errcode = '22023'; end if;
  if p_phone !~ '^[6-9][0-9]{9}$' then raise exception 'Enter a valid 10-digit mobile number' using errcode = '22023'; end if;
  select id into v_company from companies where deleted_at is null order by created_at limit 1;

  insert into hr_candidates (company_id, candidate_code, request_id, full_name, phone, email, source, form_data, created_by)
  values (v_company, onb_next_number('hr_candidate', 'CND/' || to_char(now(), 'YYYY') || '/', 4, 0, to_char(now(), 'YYYY')),
          p_request, trim(p_name), p_phone, nullif(trim(p_email), ''), p_source,
          coalesce(p_form, '{}'::jsonb), v_user)
  returning id into v_id;

  if p_sensitive is not null and p_sensitive <> '{}'::jsonb and hr_is_hr() then
    insert into hr_candidate_sensitive (candidate_id, data) values (v_id, p_sensitive);
  end if;
  perform hr_log('candidate', v_id, 'registered', null, 'applied', p_source);
  perform onb_notify_permission('hr_recruit', 'edit', 'New candidate registered',
    trim(p_name) || ' for ' || r.request_code, '/hr/recruitment', v_id);
  return v_id;
end;
$$;

create or replace function hr_candidate_update(p_id uuid, p_form jsonb, p_sensitive jsonb default null)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare c hr_candidates; r hr_manpower_requests;
begin
  perform hr_require_actor();
  c := hr_load_candidate(p_id);
  r := hr_load_request(c.request_id);
  if not (hr_is_hr() or (has_permission('hr_recruit', 'create') and hr_in_scope(r.org_unit_id))) then
    raise exception 'Not permitted' using errcode = '42501';
  end if;
  if c.status in ('active','rejected','withdrawn') then
    raise exception 'This candidate record is closed' using errcode = '22023';
  end if;
  update hr_candidates set form_data = form_data || coalesce(p_form, '{}'::jsonb), updated_at = now() where id = p_id;
  if p_sensitive is not null then
    if not hr_is_hr() then raise exception 'Only HR can record bank, family and nominee details' using errcode = '42501'; end if;
    insert into hr_candidate_sensitive (candidate_id, data) values (p_id, p_sensitive)
    on conflict (candidate_id) do update set data = hr_candidate_sensitive.data || excluded.data, updated_at = now();
  end if;
end;
$$;

-- Screening / interview scheduling (HR) ─────────────────────────────────────
create or replace function hr_candidate_screen(p_id uuid, p_outcome text, p_remarks text default null)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare c hr_candidates;
begin
  perform hr_require_actor();
  if not hr_is_hr() then raise exception 'Only HR can screen candidates' using errcode = '42501'; end if;
  c := hr_load_candidate(p_id);
  if c.status not in ('applied','screening') then
    raise exception 'Screening is not open for this candidate' using errcode = '22023';
  end if;
  if p_outcome = 'proceed' then
    perform hr_cand_move(c, 'screening', 'screening_passed', p_remarks);
  elsif p_outcome = 'reject' then
    if coalesce(trim(p_remarks), '') = '' then raise exception 'Give a reason for rejection' using errcode = '22023'; end if;
    update hr_candidates set rejection_reason = p_remarks where id = p_id;
    perform hr_cand_move(c, 'rejected', 'rejected', p_remarks);
  else
    raise exception 'Invalid outcome' using errcode = '22023';
  end if;
end;
$$;

create or replace function hr_interview_schedule(
  p_candidate uuid, p_when timestamptz, p_round_type text, p_interviewer uuid default null
) returns uuid language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare c hr_candidates; v_id uuid; v_round int;
begin
  perform hr_require_actor();
  if not hr_is_hr() then raise exception 'Only HR can schedule interviews' using errcode = '42501'; end if;
  c := hr_load_candidate(p_candidate);
  if c.status not in ('screening','interview_scheduled','interview_completed') then
    raise exception 'Interviews open after screening' using errcode = '22023';
  end if;
  if p_when is null then raise exception 'Choose the interview date and time' using errcode = '22023'; end if;
  select coalesce(max(round_number), 0) + 1 into v_round from hr_interviews where candidate_id = p_candidate;
  insert into hr_interviews (candidate_id, round_number, round_type, interviewer_user_id, interviewer_name, scheduled_at)
  values (p_candidate, v_round, coalesce(p_round_type, 'branch'), p_interviewer, onb_actor_name(p_interviewer), p_when)
  returning id into v_id;
  perform hr_cand_move(c, 'interview_scheduled', 'interview_scheduled', 'Round ' || v_round);
  if p_interviewer is not null then
    perform onb_notify(p_interviewer, 'Interview assigned to you',
      c.full_name || ' — round ' || v_round, '/hr/recruitment', p_candidate);
  end if;
  return v_id;
end;
$$;

-- Interviewers record rating, feedback, concerns and a recommendation.
create or replace function hr_interview_record(
  p_interview uuid, p_rating int, p_feedback text, p_concerns text, p_recommendation text
) returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_user uuid := hr_require_actor();
  i hr_interviews; c hr_candidates; r hr_manpower_requests;
begin
  select * into i from hr_interviews where id = p_interview for update;
  if not found then raise exception 'Interview not found' using errcode = 'P0002'; end if;
  c := hr_load_candidate(i.candidate_id);
  r := hr_load_request(c.request_id);
  if not (hr_is_hr() or i.interviewer_user_id = v_user
          or (onb_has_role('rsm') and hr_in_scope(r.org_unit_id))
          or (has_permission('hr_recruit', 'create') and hr_in_scope(r.org_unit_id))) then
    raise exception 'You are not an interviewer for this candidate' using errcode = '42501';
  end if;
  if p_rating is null or p_rating not between 1 and 5 then raise exception 'Rating must be 1 to 5' using errcode = '22023'; end if;
  if p_recommendation not in ('select','reject','hold') then raise exception 'Choose a recommendation' using errcode = '22023'; end if;
  if coalesce(trim(p_feedback), '') = '' then raise exception 'Interview feedback is required' using errcode = '22023'; end if;

  update hr_interviews
     set rating = p_rating, feedback = p_feedback, concerns = p_concerns, recommendation = p_recommendation,
         conducted_at = now(), interviewer_user_id = coalesce(interviewer_user_id, v_user),
         interviewer_name = coalesce(interviewer_name, onb_actor_name(v_user))
   where id = p_interview;
  if c.status = 'interview_scheduled' then
    perform hr_cand_move(c, 'interview_completed', 'interview_recorded', p_recommendation || ' · ' || p_rating || '/5');
  else
    perform hr_log('candidate', c.id, 'interview_recorded', c.status, c.status, p_recommendation || ' · ' || p_rating || '/5');
  end if;
end;
$$;

-- Shortlist or reject after interviews (HR or the branch manager).
create or replace function hr_candidate_shortlist(p_id uuid, p_outcome text, p_remarks text default null)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare c hr_candidates; r hr_manpower_requests;
begin
  perform hr_require_actor();
  c := hr_load_candidate(p_id);
  r := hr_load_request(c.request_id);
  if not (hr_is_hr() or (has_permission('hr_recruit', 'create') and hr_in_scope(r.org_unit_id))) then
    raise exception 'Not permitted' using errcode = '42501';
  end if;
  if c.status <> 'interview_completed' then
    raise exception 'Record at least one interview first' using errcode = '22023';
  end if;
  if p_outcome = 'shortlist' then
    perform hr_cand_move(c, 'shortlisted', 'shortlisted', p_remarks);
  elsif p_outcome = 'reject' then
    if coalesce(trim(p_remarks), '') = '' then raise exception 'Give a reason for rejection' using errcode = '22023'; end if;
    update hr_candidates set rejection_reason = p_remarks where id = p_id;
    perform hr_cand_move(c, 'rejected', 'rejected', p_remarks);
  else
    raise exception 'Invalid outcome' using errcode = '22023';
  end if;
end;
$$;

-- Selection: the branch manager recommends; RSM → NSM → Head Office decide.
-- Nobody is promised a position, and the compensation is confirmed only by
-- Head Office.
create or replace function hr_selection_recommend(p_id uuid, p_remarks text, p_compensation text default null)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare c hr_candidates; r hr_manpower_requests;
begin
  perform hr_require_actor();
  c := hr_load_candidate(p_id);
  r := hr_load_request(c.request_id);
  if not (hr_is_hr() or (has_permission('hr_recruit', 'create') and hr_in_scope(r.org_unit_id))) then
    raise exception 'Only the branch manager can recommend a selection' using errcode = '42501';
  end if;
  if c.status <> 'shortlisted' then raise exception 'Only shortlisted candidates can be recommended' using errcode = '22023'; end if;
  if not hr_vacancy_open(c.request_id) then raise exception 'The vacancy is no longer open' using errcode = '22023'; end if;
  if coalesce(trim(p_remarks), '') = '' then raise exception 'Explain your recommendation' using errcode = '22023'; end if;
  update hr_candidates set proposed_compensation = coalesce(nullif(trim(p_compensation), ''), r.approved_compensation),
         recommended_by = auth_user_id() where id = p_id;
  perform hr_cand_move(c, 'selection_rsm', 'selection_recommended', p_remarks);
  perform onb_notify_role('rsm', 'Candidate selection awaiting review', c.full_name || ' — ' || r.request_code, '/hr/recruitment', p_id);
end;
$$;

create or replace function hr_selection_decide(
  p_id uuid, p_decision text, p_remarks text,
  p_compensation text default null, p_joining date default null
) returns text language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  c hr_candidates; r hr_manpower_requests; v_to text; v_ok boolean; v_user uuid := hr_require_actor();
begin
  if p_decision not in ('recommend','approve','return','reject') then raise exception 'Invalid decision' using errcode = '22023'; end if;
  if coalesce(trim(p_remarks), '') = '' then raise exception 'Remarks are required' using errcode = '22023'; end if;
  c := hr_load_candidate(p_id);
  r := hr_load_request(c.request_id);

  v_ok := case c.status
    when 'selection_rsm' then is_super_admin() or (onb_has_role('rsm') and hr_in_scope(r.org_unit_id))
    when 'selection_nsm' then is_super_admin() or (onb_has_role('nsm') and hr_in_scope(r.org_unit_id))
    when 'selection_head_office' then hr_is_approver()
    else false end;
  if not v_ok then raise exception 'You cannot decide this selection at its current stage' using errcode = '42501'; end if;
  if p_decision = 'approve' and c.status <> 'selection_head_office' then
    raise exception 'Only Head Office confirms the selection — recommend instead' using errcode = '42501';
  end if;
  if p_decision = 'recommend' and c.status = 'selection_head_office' then
    raise exception 'Head Office approves rather than recommends' using errcode = '22023';
  end if;

  if p_decision = 'reject' then
    v_to := 'rejected';
    update hr_candidates set rejection_reason = p_remarks where id = p_id;
  elsif p_decision = 'return' then v_to := 'shortlisted';
  elsif p_decision = 'recommend' then v_to := case c.status when 'selection_rsm' then 'selection_nsm' else 'selection_head_office' end;
  else
    v_to := 'verification';
    if not hr_vacancy_open(c.request_id) then
      raise exception 'The vacancy is no longer open (expired or fully filled)' using errcode = '22023';
    end if;
    if coalesce(nullif(trim(p_compensation), ''), c.proposed_compensation, r.approved_compensation) is null then
      raise exception 'Confirm the approved compensation before the offer' using errcode = '22023';
    end if;
    update hr_candidates
       set approved_compensation = coalesce(nullif(trim(p_compensation), ''), c.proposed_compensation, r.approved_compensation),
           approved_joining_date = coalesce(p_joining, r.proposed_joining_date),
           selection_approved_by = v_user, selection_approved_at = now(),
           verification = '{}'::jsonb
     where id = p_id;
  end if;
  perform hr_cand_move(c, v_to, 'selection_' || p_decision, p_remarks);
  if v_to = 'selection_nsm' then
    perform onb_notify_role('nsm', 'Candidate selection awaiting review', c.full_name, '/hr/recruitment', p_id);
  elsif v_to = 'selection_head_office' then
    perform onb_notify_permission('hr_recruit', 'approve', 'Candidate selection awaiting approval', c.full_name, '/hr/recruitment', p_id);
  elsif v_to = 'verification' then
    perform onb_notify_permission('hr_recruit', 'edit', 'Selection approved — start verification', c.full_name, '/hr/recruitment', p_id);
  end if;
  return v_to;
end;
$$;

-- Verification (HR) ─────────────────────────────────────────────────────────
create or replace function hr_verify_item(p_id uuid, p_item text, p_status text, p_remarks text default null)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  c hr_candidates; v_items text[] := array['identity_address','qualification_experience','reference_checks','declarations_conflict','banking_details'];
  v_i text; v_ok boolean := true; v_bad boolean := false; v jsonb;
begin
  perform hr_require_actor();
  if not hr_is_hr() then raise exception 'Only HR / the authorised verifier can record verification' using errcode = '42501'; end if;
  if not (p_item = any (v_items)) then raise exception 'Unknown verification item' using errcode = '22023'; end if;
  if p_status not in ('verified','unsuccessful','clarification_required','pending') then raise exception 'Invalid status' using errcode = '22023'; end if;
  if p_status in ('unsuccessful','clarification_required') and coalesce(trim(p_remarks), '') = '' then
    raise exception 'Remarks are required for this outcome' using errcode = '22023';
  end if;
  c := hr_load_candidate(p_id);
  if c.status <> 'verification' then raise exception 'Verification is not open for this candidate' using errcode = '22023'; end if;

  v := jsonb_set(c.verification, array[p_item], jsonb_build_object('status', p_status, 'remarks', p_remarks, 'by', auth_user_id(), 'at', now()));
  update hr_candidates set verification = v, updated_at = now() where id = p_id;
  perform hr_log('candidate', p_id, 'verification_' || p_status, 'verification', 'verification', p_item || coalesce(' — ' || p_remarks, ''));

  foreach v_i in array v_items loop
    if coalesce(v->v_i->>'status', 'pending') <> 'verified' then v_ok := false; end if;
    if coalesce(v->v_i->>'status', '') = 'unsuccessful' then v_bad := true; end if;
  end loop;
  -- All five verified → ready for the offer.
  if v_ok then
    perform hr_cand_move(c, 'offer_pending', 'verification_complete', null);
    perform onb_notify_permission('hr_recruit', 'edit', 'Verification complete — issue offer', c.full_name, '/hr/recruitment', p_id);
  end if;
end;
$$;

-- A failed verification closes the candidate and leaves the vacancy open.
create or replace function hr_candidate_close(p_id uuid, p_reason text, p_kind text default 'rejected')
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare c hr_candidates;
begin
  perform hr_require_actor();
  if not hr_is_hr() then raise exception 'Only HR can close a candidate record' using errcode = '42501'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Give the reason' using errcode = '22023'; end if;
  if p_kind not in ('rejected','withdrawn') then raise exception 'Invalid close type' using errcode = '22023'; end if;
  c := hr_load_candidate(p_id);
  if c.status in ('active','rejected','withdrawn') then raise exception 'Already closed' using errcode = '22023'; end if;
  update hr_candidates set rejection_reason = p_reason where id = p_id;
  perform hr_cand_move(c, p_kind, p_kind, p_reason || ' (vacancy remains open)');
end;
$$;

-- Offer ─────────────────────────────────────────────────────────────────────
create or replace function hr_offer_issue(p_id uuid, p_expires date default null)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare c hr_candidates;
begin
  perform hr_require_actor();
  if not hr_is_hr() then raise exception 'Only authorised HR can issue an offer' using errcode = '42501'; end if;
  c := hr_load_candidate(p_id);
  if c.status <> 'offer_pending' then
    raise exception 'An offer can only be issued after selection approval AND successful verification' using errcode = '22023';
  end if;
  if c.approved_compensation is null or c.selection_approved_at is null then
    raise exception 'No approved compensation on record' using errcode = '22023';
  end if;
  update hr_candidates set offer_issued_at = now(), offer_expires_on = coalesce(p_expires, current_date + 7) where id = p_id;
  perform hr_cand_move(c, 'offer_sent', 'offer_issued', c.approved_compensation);
end;
$$;

create or replace function hr_offer_respond(p_id uuid, p_response text, p_joining date default null, p_remarks text default null)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare c hr_candidates;
begin
  perform hr_require_actor();
  if not hr_is_hr() then raise exception 'Only HR records the candidate''s response' using errcode = '42501'; end if;
  c := hr_load_candidate(p_id);
  if c.status <> 'offer_sent' then raise exception 'No offer is awaiting a response' using errcode = '22023'; end if;
  update hr_candidates set offer_response_at = now() where id = p_id;
  if p_response = 'accepted' then
    update hr_candidates set actual_joining_date = coalesce(p_joining, approved_joining_date, current_date) where id = p_id;
    perform hr_cand_move(c, 'joining', 'offer_accepted', p_remarks);
  elsif p_response = 'declined' then
    perform hr_cand_move(c, 'offer_declined', 'offer_declined', coalesce(p_remarks, '') || ' (vacancy remains open)');
  else
    raise exception 'Invalid response' using errcode = '22023';
  end if;
end;
$$;

-- Joining & induction ───────────────────────────────────────────────────────
create or replace function hr_joining_item(p_id uuid, p_item text, p_done boolean)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  c hr_candidates;
  v_items text[] := array['offer_acceptance','joining_date','documents_collected','payroll_setup','reporting_manager',
    'policy_acknowledgements','system_access_planned','product_training','targets_explained'];
begin
  perform hr_require_actor();
  if not hr_is_hr() then raise exception 'Only HR runs the joining checklist' using errcode = '42501'; end if;
  if not (p_item = any (v_items)) then raise exception 'Unknown joining item' using errcode = '22023'; end if;
  c := hr_load_candidate(p_id);
  if c.status <> 'joining' then raise exception 'Joining is not open' using errcode = '22023'; end if;
  update hr_candidates
     set joining_checklist = jsonb_set(joining_checklist, array[p_item], jsonb_build_object('done', p_done, 'at', now())),
         updated_at = now()
   where id = p_id;
  perform hr_log('candidate', p_id, 'joining_item', 'joining', 'joining', p_item || ' = ' || p_done);
end;
$$;

create or replace function hr_joining_complete(p_id uuid)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  c hr_candidates; v_i text;
  v_items text[] := array['offer_acceptance','joining_date','documents_collected','payroll_setup','reporting_manager',
    'policy_acknowledgements','system_access_planned','product_training','targets_explained'];
begin
  perform hr_require_actor();
  if not hr_is_hr() then raise exception 'Only HR can complete joining' using errcode = '42501'; end if;
  c := hr_load_candidate(p_id);
  if c.status <> 'joining' then raise exception 'Joining is not open' using errcode = '22023'; end if;
  foreach v_i in array v_items loop
    if coalesce((c.joining_checklist->v_i->>'done')::boolean, false) is not true then
      raise exception 'Joining checklist incomplete — pending: %', v_i using errcode = '22023';
    end if;
  end loop;
  update hr_candidates set joining_completed_at = now() where id = p_id;
  perform hr_cand_move(c, 'ready_for_login', 'joining_completed', null);
  perform onb_notify_permission('hr_recruit', 'assign', 'Ready for activation', c.full_name, '/hr/recruitment', p_id);
end;
$$;

-- Activation, step 1: gate-check and reserve the Employee ID. The browser then
-- creates the login through the existing admin-create-user function (it needs
-- the service key), and step 2 confirms it.
create or replace function hr_activate_prepare(p_id uuid)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare c hr_candidates; r hr_manpower_requests; v_code text;
begin
  perform hr_require_actor();
  if not (is_super_admin() or has_permission('hr_recruit', 'assign')) then
    raise exception 'Only an authorised Admin can activate employees' using errcode = '42501';
  end if;
  c := hr_load_candidate(p_id);
  r := hr_load_request(c.request_id);
  -- THE ACTIVATION GATE
  if c.status not in ('ready_for_login') then
    raise exception 'Cannot activate from status %. Complete selection, verification, offer acceptance and joining first.', c.status
      using errcode = '22023';
  end if;
  if c.joining_completed_at is null or c.selection_approved_at is null then
    raise exception 'Cannot activate: approvals or joining are incomplete' using errcode = '22023';
  end if;
  if r.positions_filled >= coalesce(r.approved_headcount, r.headcount) then
    raise exception 'The authorised headcount for this request is already filled' using errcode = '22023';
  end if;
  v_code := coalesce(c.employee_code, onb_next_number('hr_employee', 'BE', 3, 500));
  update hr_candidates set employee_code = v_code where id = p_id;
  return jsonb_build_object(
    'employee_code', v_code, 'full_name', c.full_name, 'email', c.email, 'phone', c.phone,
    'role_type', r.role_type, 'org_unit_id', r.org_unit_id, 'joining_date', c.actual_joining_date,
    'reporting_manager_user_id', r.reporting_manager_user_id);
end;
$$;

-- Activation, step 2: the login now exists; link it and open the vacancy count.
create or replace function hr_activate_complete(p_id uuid, p_user_email text)
returns text language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare c hr_candidates; r hr_manpower_requests; v_user uuid; v_emp uuid;
begin
  perform hr_require_actor();
  if not (is_super_admin() or has_permission('hr_recruit', 'assign')) then
    raise exception 'Only an authorised Admin can activate employees' using errcode = '42501';
  end if;
  c := hr_load_candidate(p_id);
  r := hr_load_request(c.request_id);
  if c.status <> 'ready_for_login' or c.employee_code is null then
    raise exception 'Reserve the Employee ID first (activation step 1)' using errcode = '22023';
  end if;
  select u.id into v_user from users u where lower(u.email) = lower(p_user_email) and u.deleted_at is null;
  if v_user is null then raise exception 'No login found for that email — create the login first' using errcode = 'P0002'; end if;
  select e.id into v_emp from employees e where e.user_id = v_user and e.employee_code = c.employee_code;
  if v_emp is null then
    raise exception 'The login exists but is not linked to Employee ID %', c.employee_code using errcode = '22023';
  end if;
  update hr_candidates set user_id = v_user, activated_at = now(), status = 'active',
         probation_review_date = coalesce(actual_joining_date, current_date) + 90, updated_at = now()
   where id = p_id;
  update hr_manpower_requests
     set positions_filled = positions_filled + 1,
         status = case when positions_filled + 1 >= coalesce(approved_headcount, headcount) then 'filled' else status end,
         updated_at = now()
   where id = r.id;
  perform hr_log('candidate', p_id, 'activated', 'ready_for_login', 'active', 'Employee ID ' || c.employee_code);
  perform onb_notify(v_user, 'Welcome to Borofirst', 'Your Employee ID is ' || c.employee_code || '.', '/dashboard', p_id);
  return c.employee_code;
end;
$$;

create or replace function hr_probation_review(p_id uuid, p_outcome text, p_remarks text)
returns void language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare c hr_candidates; r hr_manpower_requests;
begin
  perform hr_require_actor();
  c := hr_load_candidate(p_id);
  r := hr_load_request(c.request_id);
  if not (hr_is_hr() or (has_permission('hr_recruit', 'create') and hr_in_scope(r.org_unit_id))) then
    raise exception 'Not permitted' using errcode = '42501';
  end if;
  if c.status <> 'active' then raise exception 'Only active employees have a probation review' using errcode = '22023'; end if;
  if p_outcome not in ('confirmed','extended','not_confirmed') then raise exception 'Invalid outcome' using errcode = '22023'; end if;
  if coalesce(trim(p_remarks), '') = '' then raise exception 'Manager remarks are required' using errcode = '22023'; end if;
  update hr_candidates set probation_outcome = p_outcome, probation_remarks = p_remarks, updated_at = now() where id = p_id;
  perform hr_log('candidate', p_id, 'probation_' || p_outcome, 'active', 'active', p_remarks);
end;
$$;

create or replace function hr_dashboard()
returns jsonb language sql stable
as $$
  select jsonb_build_object(
    'requests_open',   (select count(*) from hr_manpower_requests where status in ('under_rsm_review','under_nsm_review','pending_head_office')),
    'vacancies_open',  (select coalesce(sum(coalesce(approved_headcount, headcount) - positions_filled), 0)
                          from hr_manpower_requests where status = 'approved'
                           and (vacancy_expires_on is null or vacancy_expires_on >= current_date)),
    'in_pipeline',     (select count(*) from hr_candidates where status not in ('active','rejected','withdrawn','offer_declined')),
    'selections_pending', (select count(*) from hr_candidates where status in ('selection_rsm','selection_nsm','selection_head_office')),
    'in_verification', (select count(*) from hr_candidates where status in ('verification','offer_pending')),
    'joining',         (select count(*) from hr_candidates where status in ('joining','ready_for_login')),
    'active',          (select count(*) from hr_candidates where status = 'active')
  )
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- FUNCTION PRIVILEGES — allowlist (see 0078 §9 for why)
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare
  f record;
  v_public text[] := array[
    'hr_request_create','hr_request_submit','hr_request_cancel','hr_request_decide',
    'hr_candidate_create','hr_candidate_update','hr_candidate_screen','hr_interview_schedule',
    'hr_interview_record','hr_candidate_shortlist','hr_selection_recommend','hr_selection_decide',
    'hr_verify_item','hr_candidate_close','hr_offer_issue','hr_offer_respond','hr_joining_item',
    'hr_joining_complete','hr_activate_prepare','hr_activate_complete','hr_probation_review',
    'hr_dashboard',
    -- called directly by RLS policies
    'hr_can_view_request','hr_can_view_candidate','hr_is_hr','hr_is_approver'];
begin
  for f in
    select p.oid::regprocedure as sig, p.proname
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname like 'hr\_%' escape '\'
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.proname = any (v_public) then
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end
$$;

commit;
