-- ═══════════════════════════════════════════════════════════════════════════
-- 0078 — PARTNER ONBOARDING ENGINE
-- Ref: "Branch Team Partner Registration & Onboarding Workflow" (NSM/RSM/BSM)
--      and "Channel Partner Registration to Onboarding & Lead Management SOP".
-- ═══════════════════════════════════════════════════════════════════════════
-- One controlled workflow for every external person who joins the network:
--
--   branch_partner   NSM / ZSM / RSM / BSM partners
--   channel_partner  CA, property dealer, builder, financial advisor, freelancer,
--                    loan consultant, referral partner, other
--
--   Register → Application → Fee → Document verification (+CIBIL) →
--   Background verification → Higher-partner review → Admin review →
--   Head Office approval → Agreement → Joining & induction → Activation
--
-- THE RULES THE DOCUMENTS INSIST ON ARE ENFORCED HERE, NOT IN THE UI:
--   • no partner becomes active before verification, approval, signed
--     agreement and joining are all complete
--   • Admin completes the record but cannot approve — only holders of
--     onboarding.approve can take the final decision
--   • a higher partner's recommendation never activates anyone
--   • every action is written to onboarding_events (who, when, what, why)
--   • the application fee is OFF unless Head Office configured and enabled it
--
-- All writes go through SECURITY DEFINER functions that re-check the caller's
-- role/permission. The tables themselves are read-only to clients.
-- ═══════════════════════════════════════════════════════════════════════════

begin;

-- ═══════════════════════════════════════════════════════════════════════════
-- 1. PERMISSIONS, ROLES, MAPPING
-- ═══════════════════════════════════════════════════════════════════════════

insert into permissions (code, resource, action, module, description) values
  ('onboarding.view',         'onboarding', 'view',         'onboarding', 'View onboarding applications'),
  ('onboarding.edit',         'onboarding', 'edit',         'onboarding', 'Verification team: document, CIBIL and background checks (edit)'),
  ('onboarding.assign',       'onboarding', 'assign',       'onboarding', 'Admin completeness review, agreements and joining'),
  ('onboarding.approve',      'onboarding', 'approve',      'onboarding', 'Final Head Office approval'),
  ('onboarding.create',       'onboarding', 'create',       'onboarding', 'Activate onboarded partners'),
  ('onboarding.configure',    'onboarding', 'configure',    'onboarding', 'Configure application fee and onboarding policy'),
  -- Opens the review queue WITHOUT granting visibility of every application:
  -- which rows a reviewer sees is decided by onb_can_view() (routed to them, or
  -- they already acted on it), never by this permission.
  ('onboarding_review.view',  'onboarding_review', 'view',  'onboarding', 'Open the partner-onboarding review queue')
on conflict (code) do nothing;

do $$
declare
  v_company uuid;
  m record;
begin
  select id into v_company from companies where deleted_at is null order by created_at limit 1;
  if v_company is null then return; end if;

  insert into roles (company_id, code, name, description, principal_type, scope_level, is_system)
  values
    (v_company, 'partner_applicant', 'Partner Applicant',
     'Person whose partner application is in progress', 'partner', 'self', true),
    (v_company, 'verification_executive', 'Verification Executive',
     'Document, CIBIL and background verification', 'employee', 'company', false)
  on conflict do nothing;

  for m in
    select role_code, perm from (values
      ('super_admin','onboarding.view'), ('super_admin','onboarding.edit'),
      ('super_admin','onboarding.assign'),
      ('super_admin','onboarding.approve'), ('super_admin','onboarding.create'),
      ('super_admin','onboarding.configure'),

      ('system_admin','onboarding.view'), ('system_admin','onboarding.edit'),
      ('system_admin','onboarding.assign'), ('system_admin','onboarding.create'),
      ('system_admin','onboarding.configure'),

      ('md','onboarding.view'), ('md','onboarding.approve'),
      ('ceo','onboarding.view'), ('ceo','onboarding.approve'),
      ('head_sales','onboarding.view'),

      ('verification_executive','dashboard.view'), ('verification_executive','onboarding.view'),
      ('verification_executive','onboarding.edit'),

      ('nsm','onboarding_review.view'), ('zsm','onboarding_review.view'), ('rsm','onboarding_review.view'),
      ('bsm','onboarding_review.view'), ('branch_manager','onboarding_review.view'),
      ('md','onboarding_review.view'), ('ceo','onboarding_review.view'),

      ('partner_applicant','dashboard.view'), ('partner_applicant','tickets.view'),
      ('partner_applicant','tickets.create')
    ) as x(role_code, perm)
  loop
    insert into role_permissions (role_id, permission_id)
    select r.id, p.id
      from roles r, permissions p
     where r.company_id = v_company and r.code = m.role_code and r.deleted_at is null
       and p.code = m.perm
    on conflict (role_id, permission_id) do nothing;
  end loop;
end
$$;

-- Partner categories used when a branch-team partner is activated.
insert into partner_categories (code, name, category_group, allows_sub_partners, requires_gst)
values
  ('BRANCH_NSM', 'National Sales Manager Partner', 'channel', true,  false),
  ('BRANCH_ZSM', 'Zonal Sales Manager Partner',    'channel', true,  false),
  ('BRANCH_RSM', 'Regional Sales Manager Partner', 'channel', true,  false),
  ('BRANCH_BSM', 'Branch Sales Manager Partner',   'channel', true,  false),
  ('CHANNEL',    'Channel Partner',                'channel', false, false),
  ('CA_PARTNER', 'CA / CS / CMA',                  'professional', false, true),
  ('REFERRAL',   'Referral Partner',               'referral', false, false),
  ('BUILDER',    'Builder Partner',                'real_estate', false, true)
on conflict (code) do nothing;

-- Branch-team partners take a seat in the sales hierarchy (see onboarding_activate),
-- so they need designations. They sit in the PARTNER department.
insert into designations (company_id, department_id, code, name, grade_level)
select d.company_id, d.id, x.code, x.name, x.grade
  from departments d,
       (values ('BP-NSM','NSM Partner',4), ('BP-ZSM','ZSM Partner',5),
               ('BP-RSM','RSM Partner',6), ('BP-BSM','BSM Partner',7)) as x(code, name, grade)
 where d.code = 'PARTNER'
   and not exists (select 1 from designations g where g.company_id = d.company_id and g.code = x.code);

-- ═══════════════════════════════════════════════════════════════════════════
-- 2. SELF-SIGNUP: PARTNER APPLICANTS GET THEIR OWN ROLE, NOT "customer"
-- ═══════════════════════════════════════════════════════════════════════════
-- A person registering as a partner must not land in the customer portal and
-- must not get a customers row. signup_kind = 'partner_applicant' (set only by
-- the partner-registration form) selects the applicant branch; everything else
-- behaves exactly as 0071 left it.

create or replace function provision_self_signup_user()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_company_id  uuid;
  v_role_id     uuid;
  v_user_id     uuid;
  v_full_name   text;
  v_phone       text;
  v_first_name  text;
  v_last_name   text;
  v_space_pos   int;
  v_applicant   boolean;
begin
  v_full_name := nullif(trim(new.raw_user_meta_data->>'full_name'), '');
  if v_full_name is null then
    return new;
  end if;
  if new.invited_at is not null then
    return new;
  end if;
  if exists (select 1 from users where auth_user_id = new.id) then
    return new;
  end if;

  v_applicant := coalesce(new.raw_user_meta_data->>'signup_kind', '') = 'partner_applicant';

  select id into v_company_id from companies order by created_at limit 1;
  if v_company_id is null then
    raise exception 'No company configured — cannot provision a self-signed-up user' using errcode = '22023';
  end if;

  select id into v_role_id from roles
   where company_id = v_company_id
     and code = case when v_applicant then 'partner_applicant' else 'customer' end;
  if v_role_id is null then
    raise exception 'Required signup role is not configured for this company' using errcode = '22023';
  end if;

  v_phone := nullif(trim(new.raw_user_meta_data->>'phone'), '');

  insert into users (auth_user_id, principal_type, full_name, email, phone, status)
  values (new.id,
          case when v_applicant then 'partner'::principal_type else 'customer'::principal_type end,
          v_full_name, new.email, v_phone, 'pending_activation')
  returning id into v_user_id;

  insert into user_roles (user_id, role_id) values (v_user_id, v_role_id);

  if not v_applicant then
    v_space_pos := position(' ' in v_full_name);
    if v_space_pos > 0 then
      v_first_name := left(v_full_name, v_space_pos - 1);
      v_last_name  := trim(substring(v_full_name from v_space_pos + 1));
    else
      v_first_name := v_full_name;
      v_last_name  := null;
    end if;

    insert into customers (company_id, customer_code, first_name, last_name, phone, email, user_id)
    values (v_company_id, next_business_number(v_company_id, 'customer'),
            v_first_name, v_last_name, v_phone, new.email, v_user_id);
  end if;

  return new;
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 3. NUMBERING
-- ═══════════════════════════════════════════════════════════════════════════
-- Registration ID  BPRL/2026/001   (resets each calendar year)
-- Branch partner   BP001, BP002 …
-- Channel partner  CP0001 …
-- Employee         BE501, BE502 …  (starts at 501 per the HR document)

create or replace function onb_next_number(
  p_series text, p_prefix text, p_padding int, p_start bigint default 0, p_fy text default null
) returns text
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_company uuid;
begin
  select id into v_company from companies where deleted_at is null order by created_at limit 1;
  if not exists (
    select 1 from number_series
     where company_id = v_company and series_type = p_series
       and coalesce(financial_year, '') = coalesce(p_fy, '') and org_unit_id is null
  ) then
    insert into number_series (company_id, series_type, prefix, padding, financial_year, current_value)
    values (v_company, p_series, p_prefix, p_padding, p_fy, p_start);
  end if;
  return next_business_number(v_company, p_series, p_fy, null);
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 4. TABLES
-- ═══════════════════════════════════════════════════════════════════════════

create table onboarding_fee_config (
  partner_type   text primary key,
  is_applicable  boolean not null default false,
  amount         numeric(12,2) check (amount is null or amount >= 0),
  refund_policy  text,
  updated_by     uuid references users (id) on delete set null,
  updated_at     timestamptz not null default now()
);
comment on table onboarding_fee_config is
  'Application fee per partner type. Absent row or is_applicable = false means '
  'no fee. Head Office must set the amount and refund/waiver policy before '
  'enabling — the document is explicit that a fee amount is never invented.';

create table onboarding_applications (
  id                 uuid primary key default gen_random_uuid(),
  company_id         uuid not null references companies (id) on delete restrict,
  registration_id    text not null unique,
  kind               text not null check (kind in ('branch_partner','channel_partner')),
  partner_type       text not null check (partner_type in
                       ('nsm','zsm','rsm','bsm','ca','property_dealer','builder',
                        'financial_advisor','freelancer','loan_consultant','referral_partner','other')),
  applicant_user_id  uuid not null references users (id) on delete restrict,
  full_name          text not null,
  email              text,
  phone              text,
  state              text,
  city               text,
  preferred_org_unit_id uuid references org_units (id) on delete set null,
  referred_by_code   text,

  -- Everything the applicant typed on the form, flat key → value.
  form_data          jsonb not null default '{}'::jsonb,

  stage              text not null default 'draft' check (stage in
                       ('draft','fee','document_verification','background_verification',
                        'higher_review','admin_review','final_approval','agreement',
                        'joining','active','rejected','withdrawn')),
  decision           text not null default 'pending'
                       check (decision in ('pending','approved','rejected')),
  is_on_hold         boolean not null default false,
  hold_reason        text,
  clarification_requested boolean not null default false,
  clarification_note text,
  clarification_from_stage text,
  rejection_reason   text,

  -- Fee
  fee_applicable     boolean not null default false,
  fee_amount         numeric(12,2),
  fee_status         text not null default 'not_due' check (fee_status in
                       ('not_due','pending','payment_initiated','paid','failed',
                        'refund_pending','refunded','waived')),
  fee_method         text,
  fee_reference      text,
  fee_paid_on        date,
  receipt_number     text,
  fee_remarks        text,

  -- Review routing
  higher_reviewer_role   text,
  assigned_reviewer_user_id uuid references users (id) on delete set null,
  higher_review_outcome  text check (higher_review_outcome is null or higher_review_outcome in
                       ('recommended_for_approval','recommended_for_rejection')),
  higher_review_remarks  text,
  higher_reviewed_by     uuid references users (id) on delete set null,
  higher_reviewed_at     timestamptz,
  admin_reviewed_by      uuid references users (id) on delete set null,
  admin_reviewed_at      timestamptz,

  -- Verification roll-up (details live in onboarding_checks)
  doc_check_status   text not null default 'pending',
  bg_check_status    text not null default 'pending',
  has_adverse_finding boolean not null default false,
  duplicate_flag     boolean not null default false,
  duplicate_note     text,

  -- Final decision
  approved_role          text,
  approved_territory     text,
  approved_org_unit_id   uuid references org_units (id) on delete set null,
  reporting_manager_user_id uuid references users (id) on delete set null,
  commission_terms       text,
  final_decided_by       uuid references users (id) on delete set null,
  final_decided_at       timestamptz,
  final_decision_remarks text,

  -- Agreement
  agreement_status   text not null default 'not_generated' check (agreement_status in
                       ('not_generated','generated','sent_for_signature','partially_signed',
                        'fully_signed','expired','reissue_required')),
  agreement_version  text,
  agreement_issued_at timestamptz,
  agreement_deadline date,
  agreement_signed_name text,
  agreement_signed_at timestamptz,

  -- Joining & induction checklist: item key → {done, by, at}
  joining_checklist  jsonb not null default '{}'::jsonb,
  joining_completed_at timestamptz,

  -- Activation
  partner_id         uuid references partners (id) on delete set null,
  partner_code       text,
  activated_at       timestamptz,
  activated_by       uuid references users (id) on delete set null,

  submitted_at       timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create index idx_onb_apps_applicant on onboarding_applications (applicant_user_id);
create index idx_onb_apps_stage     on onboarding_applications (stage) where decision = 'pending';
create index idx_onb_apps_reviewer  on onboarding_applications (assigned_reviewer_user_id)
  where assigned_reviewer_user_id is not null;
create unique index uq_onb_one_open_application
  on onboarding_applications (applicant_user_id)
  where stage not in ('rejected','withdrawn','active');

create table onboarding_events (
  id             uuid primary key default gen_random_uuid(),
  application_id uuid not null references onboarding_applications (id) on delete cascade,
  actor_user_id  uuid references users (id) on delete set null,
  actor_name     text,
  actor_role     text,
  action         text not null,
  from_stage     text,
  to_stage       text,
  remarks        text,
  created_at     timestamptz not null default now()
);
create index idx_onb_events_app on onboarding_events (application_id, created_at);

create table onboarding_checks (
  id             uuid primary key default gen_random_uuid(),
  application_id uuid not null references onboarding_applications (id) on delete cascade,
  check_group    text not null check (check_group in ('document','background')),
  check_key      text not null,
  label          text not null,
  sort_order     smallint not null default 0,
  status         text not null default 'pending' check (status in
                   ('pending','verified','verified_with_remarks','rejected','expired',
                    'resubmission_required','clarification_required','unsuccessful',
                    'on_hold','not_applicable')),
  value          text,
  remarks        text,
  verified_by    uuid references users (id) on delete set null,
  verified_at    timestamptz,
  unique (application_id, check_group, check_key)
);

create table onboarding_documents (
  id             uuid primary key default gen_random_uuid(),
  application_id uuid not null references onboarding_applications (id) on delete cascade,
  doc_type       text not null,
  file_name      text not null,
  bucket         text not null default 'onboarding-documents',
  object_path    text not null,
  size_bytes     bigint,
  mime_type      text,
  status         text not null default 'pending' check (status in
                   ('pending','verified','rejected','expired','resubmission_required')),
  remarks        text,
  uploaded_by    uuid references users (id) on delete set null,
  created_at     timestamptz not null default now(),
  verified_by    uuid references users (id) on delete set null,
  verified_at    timestamptz
);
create index idx_onb_docs_app on onboarding_documents (application_id);

-- ═══════════════════════════════════════════════════════════════════════════
-- 5. HELPERS
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function onb_has_role(p_code text)
returns boolean
language sql stable security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
      from users u
      join user_roles ur on ur.user_id = u.id
      join roles r on r.id = ur.role_id
     where u.auth_user_id = auth.uid()
       and u.deleted_at is null and u.status = 'active'
       and r.code = p_code and r.is_active and r.deleted_at is null
       and ur.valid_from <= now()
       and (ur.valid_until is null or ur.valid_until > now())
  );
$$;

-- Does the caller hold (or, for head_office, effectively hold) the reviewer
-- role this application is waiting on?
create or replace function onb_is_reviewer(p_app onboarding_applications)
returns boolean
language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
begin
  if is_super_admin() then return true; end if;
  if p_app.assigned_reviewer_user_id is not null then
    return p_app.assigned_reviewer_user_id = auth_user_id();
  end if;
  if p_app.higher_reviewer_role = 'head_office' then
    return has_permission('onboarding', 'approve');
  end if;
  return onb_has_role(p_app.higher_reviewer_role);
end;
$$;

create or replace function onb_can_view(p_id uuid)
returns boolean
language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_app onboarding_applications;
begin
  select * into v_app from onboarding_applications where id = p_id;
  if not found then return false; end if;
  if v_app.applicant_user_id = auth_user_id() then return true; end if;
  if is_super_admin()
     or has_permission('onboarding', 'view')
     or has_permission('onboarding', 'edit')
     or has_permission('onboarding', 'approve') then
    return true;
  end if;
  if v_app.stage = 'higher_review' and onb_is_reviewer(v_app) then return true; end if;
  if v_app.assigned_reviewer_user_id = auth_user_id() then return true; end if;
  if exists (select 1 from onboarding_events e
              where e.application_id = p_id and e.actor_user_id = auth_user_id()) then
    return true;
  end if;
  return false;
end;
$$;

create or replace function onb_actor_name(p_user uuid)
returns text language sql stable security definer
set search_path = pg_catalog, public
as $$ select full_name from users where id = p_user $$;

create or replace function onb_log(
  p_app uuid, p_action text, p_from text, p_to text, p_remarks text
) returns void
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_user uuid := auth_user_id();
  v_role text;
begin
  select r.code into v_role
    from user_roles ur join roles r on r.id = ur.role_id
   where ur.user_id = v_user
   order by r.scope_level = 'company' desc, r.created_at
   limit 1;
  insert into onboarding_events (application_id, actor_user_id, actor_name, actor_role,
                                 action, from_stage, to_stage, remarks)
  values (p_app, v_user, onb_actor_name(v_user), v_role, p_action, p_from, p_to, p_remarks);
end;
$$;

create or replace function onb_notify(
  p_user uuid, p_title text, p_body text, p_url text, p_entity uuid
) returns void
language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  if p_user is null then return; end if;
  insert into notifications (recipient_user_id, event_key, title, body,
                             entity_type, entity_id, action_url, action_label)
  values (p_user, 'onboarding.update', p_title, p_body, 'onboarding_application', p_entity,
          p_url, 'Open');
end;
$$;

create or replace function onb_notify_permission(
  p_resource text, p_action text, p_title text, p_body text, p_url text, p_entity uuid
) returns void
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  r record;
begin
  for r in
    select distinct u.id
      from users u
      join user_roles ur on ur.user_id = u.id
      join roles ro on ro.id = ur.role_id
      join role_permissions rp on rp.role_id = ro.id
      join permissions p on p.id = rp.permission_id
     where u.deleted_at is null and u.status = 'active'
       and p.resource = p_resource and p.action = p_action
  loop
    perform onb_notify(r.id, p_title, p_body, p_url, p_entity);
  end loop;
end;
$$;

create or replace function onb_notify_role(
  p_role text, p_title text, p_body text, p_url text, p_entity uuid
) returns void
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  r record;
begin
  for r in
    select distinct u.id
      from users u
      join user_roles ur on ur.user_id = u.id
      join roles ro on ro.id = ur.role_id
     where u.deleted_at is null and u.status = 'active' and ro.code = p_role
  loop
    perform onb_notify(r.id, p_title, p_body, p_url, p_entity);
  end loop;
end;
$$;

create or replace function onb_load(p_id uuid, p_for_update boolean default true)
returns onboarding_applications
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_app onboarding_applications;
begin
  if p_for_update then
    select * into v_app from onboarding_applications where id = p_id for update;
  else
    select * into v_app from onboarding_applications where id = p_id;
  end if;
  if not found then
    raise exception 'Application not found' using errcode = 'P0002';
  end if;
  return v_app;
end;
$$;

create or replace function onb_require_actor()
returns uuid
language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare v uuid := auth_user_id();
begin
  if v is null then
    raise exception 'You must be signed in with an active account' using errcode = '42501';
  end if;
  return v;
end;
$$;

-- Reviewer role for a partner type. head_office = holders of onboarding.approve.
create or replace function onb_reviewer_role_for(p_type text)
returns text language sql immutable as $$
  select case p_type
    when 'bsm' then 'rsm'
    when 'rsm' then 'nsm'
    when 'zsm' then 'nsm'
    when 'nsm' then 'head_office'
    else 'bsm'
  end
$$;

create or replace function onb_next_level(p_role text)
returns text language sql immutable as $$
  select case p_role
    when 'bsm' then 'rsm'
    when 'rsm' then 'nsm'
    when 'zsm' then 'nsm'
    else 'head_office'
  end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 6. RLS — read-only for clients; every write is an RPC
-- ═══════════════════════════════════════════════════════════════════════════

alter table onboarding_fee_config  enable row level security;
alter table onboarding_applications enable row level security;
alter table onboarding_events      enable row level security;
alter table onboarding_checks      enable row level security;
alter table onboarding_documents   enable row level security;

create policy onb_fee_config_read on onboarding_fee_config
  for select to authenticated using (true);

create policy onb_apps_read on onboarding_applications
  for select to authenticated using (onb_can_view(id));
create policy onb_events_read on onboarding_events
  for select to authenticated using (onb_can_view(application_id));
create policy onb_checks_read on onboarding_checks
  for select to authenticated using (onb_can_view(application_id));
create policy onb_docs_read on onboarding_documents
  for select to authenticated using (onb_can_view(application_id));

grant select on onboarding_fee_config, onboarding_applications, onboarding_events,
                onboarding_checks, onboarding_documents to authenticated;

-- Realtime: reviewers see the queue move without refreshing.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table onboarding_applications;
    exception when duplicate_object then null;
    end;
  end if;
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 7. STORAGE — private bucket, one folder per uploader
-- ═══════════════════════════════════════════════════════════════════════════

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('onboarding-documents', 'onboarding-documents', false, 15728640,
        array['application/pdf','image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

create policy onboarding_bucket_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'onboarding-documents'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy onboarding_bucket_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'onboarding-documents'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or exists (
        select 1 from onboarding_documents d
         where d.object_path = storage.objects.name and onb_can_view(d.application_id)
      )
    )
  );

create policy onboarding_bucket_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'onboarding-documents'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- ═══════════════════════════════════════════════════════════════════════════
-- 8. WORKFLOW FUNCTIONS
-- ═══════════════════════════════════════════════════════════════════════════

-- 8.1 Start (or return) the caller's open application ───────────────────────
create or replace function onboarding_start(p_kind text, p_partner_type text)
returns uuid
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_user    uuid := onb_require_actor();
  v_u       users;
  v_company uuid;
  v_existing uuid;
  v_id      uuid;
  v_year    text := to_char(now(), 'YYYY');
begin
  if p_kind not in ('branch_partner','channel_partner') then
    raise exception 'Unknown application kind' using errcode = '22023';
  end if;
  if p_kind = 'branch_partner' and p_partner_type not in ('nsm','zsm','rsm','bsm') then
    raise exception 'Branch team applications must be NSM, ZSM, RSM or BSM' using errcode = '22023';
  end if;
  if p_kind = 'channel_partner' and p_partner_type in ('nsm','zsm','rsm','bsm') then
    raise exception 'Choose a channel partner type' using errcode = '22023';
  end if;

  select id into v_existing from onboarding_applications
   where applicant_user_id = v_user and stage not in ('rejected','withdrawn','active')
   limit 1;
  if v_existing is not null then return v_existing; end if;

  select * into v_u from users where id = v_user;
  select id into v_company from companies where deleted_at is null order by created_at limit 1;

  insert into onboarding_applications (
    company_id, registration_id, kind, partner_type, applicant_user_id,
    full_name, email, phone, higher_reviewer_role, form_data
  ) values (
    v_company,
    onb_next_number('onboarding_registration', 'BPRL/' || v_year || '/', 3, 0, v_year),
    p_kind, p_partner_type, v_user, v_u.full_name, v_u.email, v_u.phone,
    onb_reviewer_role_for(p_partner_type),
    jsonb_build_object('full_name', v_u.full_name, 'email', v_u.email, 'phone', v_u.phone)
  ) returning id into v_id;

  perform onb_log(v_id, 'registered', null, 'draft', 'Application registered');
  return v_id;
end;
$$;

-- 8.2 Save draft (applicant only, while draft or clarification) ─────────────
create or replace function onboarding_save_draft(p_id uuid, p_form jsonb)
returns void
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_user uuid := onb_require_actor();
  v_app  onboarding_applications;
  v_merged jsonb;
  v_org uuid;
begin
  v_app := onb_load(p_id);
  if v_app.applicant_user_id <> v_user then
    raise exception 'Only the applicant can edit this application' using errcode = '42501';
  end if;
  if not (v_app.stage = 'draft' or v_app.clarification_requested) then
    raise exception 'This application can no longer be edited' using errcode = '22023';
  end if;

  v_merged := coalesce(v_app.form_data, '{}'::jsonb) || coalesce(p_form, '{}'::jsonb);

  v_org := null;
  if nullif(v_merged->>'preferred_branch_id', '') is not null then
    select id into v_org from org_units where id = (v_merged->>'preferred_branch_id')::uuid;
  end if;

  update onboarding_applications
     set form_data = v_merged,
         full_name = coalesce(nullif(trim(v_merged->>'full_name'), ''), full_name),
         email     = coalesce(nullif(trim(v_merged->>'email'), ''), email),
         phone     = coalesce(nullif(trim(v_merged->>'phone'), ''), phone),
         state     = coalesce(nullif(trim(v_merged->>'state'), ''), state),
         city      = coalesce(nullif(trim(v_merged->>'city'), ''), city),
         preferred_org_unit_id = coalesce(v_org, preferred_org_unit_id),
         referred_by_code = coalesce(nullif(trim(v_merged->>'referred_by'), ''), referred_by_code),
         updated_at = now()
   where id = p_id;
end;
$$;

-- 8.3 Register an uploaded file (after the browser put it in storage) ───────
create or replace function onboarding_register_document(
  p_id uuid, p_doc_type text, p_file_name text, p_object_path text,
  p_size bigint, p_mime text
) returns uuid
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_user uuid := onb_require_actor();
  v_app  onboarding_applications;
  v_doc  uuid;
begin
  v_app := onb_load(p_id, false);
  if v_app.applicant_user_id <> v_user then
    raise exception 'Only the applicant can upload documents' using errcode = '42501';
  end if;
  if not (v_app.stage = 'draft' or v_app.clarification_requested) then
    raise exception 'Documents can only be changed while the application is a draft or '
                    'when a clarification was requested' using errcode = '22023';
  end if;
  if split_part(p_object_path, '/', 1) <> auth.uid()::text then
    raise exception 'Invalid storage path' using errcode = '42501';
  end if;

  -- A replacement supersedes the previous file of the same type.
  delete from onboarding_documents where application_id = p_id and doc_type = p_doc_type;

  insert into onboarding_documents (application_id, doc_type, file_name, object_path,
                                    size_bytes, mime_type, uploaded_by)
  values (p_id, p_doc_type, p_file_name, p_object_path, p_size, p_mime, v_user)
  returning id into v_doc;

  perform onb_log(p_id, 'document_uploaded', v_app.stage, v_app.stage, p_doc_type);
  return v_doc;
end;
$$;

create or replace function onboarding_remove_document(p_doc uuid)
returns void
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_user uuid := onb_require_actor();
  v_d    onboarding_documents;
  v_app  onboarding_applications;
begin
  select * into v_d from onboarding_documents where id = p_doc;
  if not found then return; end if;
  v_app := onb_load(v_d.application_id, false);
  if v_app.applicant_user_id <> v_user then
    raise exception 'Only the applicant can remove documents' using errcode = '42501';
  end if;
  if not (v_app.stage = 'draft' or v_app.clarification_requested) then
    raise exception 'Documents can no longer be removed' using errcode = '22023';
  end if;
  delete from onboarding_documents where id = p_doc;
end;
$$;

-- 8.4 Submit ────────────────────────────────────────────────────────────────
create or replace function onb_missing_fields(p_app onboarding_applications)
returns text[]
language plpgsql stable
as $$
declare
  v_req   text[];
  v_miss  text[] := '{}';
  v_key   text;
  v_docs  text[] := array['identity_proof','address_proof','photograph'];
  v_doc   text;
begin
  v_req := array['full_name','phone','email','state','city','address_line','declaration_accepted',
                 'consent_verification'];
  if p_app.kind = 'branch_partner' then
    v_req := v_req || array['pin_code','current_occupation','experience_years','preferred_states',
                            'business_plan'];
    if p_app.partner_type = 'bsm' then
      v_req := v_req || array['branch_city','branch_state'];
    end if;
  else
    v_req := v_req || array['service_area','current_occupation','expected_monthly_leads'];
  end if;

  foreach v_key in array v_req loop
    if coalesce(nullif(trim(p_app.form_data->>v_key), ''), '') = '' then
      v_miss := v_miss || v_key;
    end if;
  end loop;

  if (p_app.form_data->>'declaration_accepted') is distinct from 'true' then
    v_miss := array_append(v_miss, 'declaration_accepted');
  end if;
  if (p_app.form_data->>'consent_verification') is distinct from 'true' then
    v_miss := array_append(v_miss, 'consent_verification');
  end if;

  foreach v_doc in array v_docs loop
    if not exists (select 1 from onboarding_documents
                    where application_id = p_app.id and doc_type = v_doc) then
      v_miss := v_miss || ('doc:' || v_doc);
    end if;
  end loop;

  return (select coalesce(array_agg(distinct x), '{}') from unnest(v_miss) x);
end;
$$;

create or replace function onboarding_submit(p_id uuid)
returns text
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_user  uuid := onb_require_actor();
  v_app   onboarding_applications;
  v_miss  text[];
  v_fee   onboarding_fee_config;
  v_next  text;
  v_dup   text;
begin
  v_app := onb_load(p_id);
  if v_app.applicant_user_id <> v_user then
    raise exception 'Only the applicant can submit this application' using errcode = '42501';
  end if;
  if v_app.stage <> 'draft' then
    raise exception 'This application has already been submitted' using errcode = '22023';
  end if;

  v_miss := onb_missing_fields(v_app);
  if array_length(v_miss, 1) is not null then
    raise exception 'Incomplete application — missing: %', array_to_string(v_miss, ', ')
      using errcode = '22023';
  end if;

  -- Duplicate registration check (phone / email against other open applications
  -- and existing partners).
  select string_agg(x, '; ') into v_dup from (
    select 'Same mobile/email in application ' || a.registration_id as x
      from onboarding_applications a
     where a.id <> p_id and a.stage not in ('rejected','withdrawn')
       and (a.phone = v_app.phone or lower(a.email) = lower(v_app.email))
    union all
    select 'Existing partner ' || p.partner_code
      from partners p
     where p.deleted_at is null and (p.phone = v_app.phone or lower(p.email) = lower(v_app.email))
  ) d;

  select * into v_fee from onboarding_fee_config where partner_type = v_app.partner_type;
  if found and v_fee.is_applicable and coalesce(v_fee.amount, 0) > 0 then
    v_next := 'fee';
    update onboarding_applications
       set fee_applicable = true, fee_amount = v_fee.amount, fee_status = 'pending'
     where id = p_id;
  else
    v_next := 'document_verification';
    update onboarding_applications
       set fee_applicable = false, fee_status = 'not_due'
     where id = p_id;
  end if;

  -- Seed the verification checklists.
  insert into onboarding_checks (application_id, check_group, check_key, label, sort_order)
  values
    (p_id, 'document', 'identity_address',  'Identity and address evidence checked', 1),
    (p_id, 'document', 'photo_contact',     'Photograph and contact information checked', 2),
    (p_id, 'document', 'qualification',     'Qualification / professional experience evidence checked', 3),
    (p_id, 'document', 'references',        'Reference details recorded', 4),
    (p_id, 'document', 'banking_proof',     'Banking proof checked (if required at this stage)', 5),
    (p_id, 'document', 'declarations',      'Required declarations and consent recorded', 6),
    (p_id, 'document', 'cibil_check',       'CIBIL / credit-bureau check completed', 7),
    (p_id, 'document', 'inconsistencies',   'Missing or inconsistent information flagged', 8),
    (p_id, 'background', 'identity',        'Identity — submitted evidence matches application', 1),
    (p_id, 'background', 'professional',    'Professional history — employment / business experience confirmed', 2),
    (p_id, 'background', 'references',      'References contacted and responses recorded', 3),
    (p_id, 'background', 'qualifications',  'Qualifications validated (where relevant to the role)', 4),
    (p_id, 'background', 'business_profile','Business profile and territory suitability', 5),
    (p_id, 'background', 'risk_fraud',      'Criminal and fraud-in-money check', 6),
    (p_id, 'background', 'compliance',      'Conflict-of-interest and compliance declarations', 7)
  on conflict do nothing;

  update onboarding_applications
     set stage = v_next, submitted_at = now(), updated_at = now(),
         clarification_requested = false, clarification_note = null,
         duplicate_flag = (v_dup is not null), duplicate_note = v_dup,
         doc_check_status = 'pending', bg_check_status = 'pending'
   where id = p_id;

  perform onb_log(p_id, 'submitted', 'draft', v_next, v_dup);
  perform onb_notify(v_user, 'Application submitted',
    'Your application ' || v_app.registration_id || ' was submitted successfully.',
    '/onboarding/application', p_id);
  perform onb_notify_permission('onboarding', 'assign', 'New partner application',
    v_app.full_name || ' (' || upper(v_app.partner_type) || ') submitted ' || v_app.registration_id,
    '/team/partner-onboarding', p_id);
  if v_next = 'document_verification' then
    perform onb_notify_permission('onboarding', 'edit', 'Documents ready for verification',
      v_app.registration_id || ' — ' || v_app.full_name, '/team/partner-onboarding', p_id);
  end if;
  return v_next;
end;
$$;

-- 8.5 Fee ───────────────────────────────────────────────────────────────────
create or replace function onboarding_record_fee(
  p_id uuid, p_status text, p_method text default null, p_reference text default null,
  p_receipt text default null, p_remarks text default null
) returns void
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_user uuid := onb_require_actor();
  v_app  onboarding_applications;
  v_staff boolean;
  v_to    text;
begin
  if p_status not in ('payment_initiated','paid','failed','waived','refund_pending','refunded','pending') then
    raise exception 'Invalid fee status' using errcode = '22023';
  end if;
  v_app := onb_load(p_id);
  v_staff := is_super_admin() or has_permission('onboarding', 'assign');

  if v_app.applicant_user_id = v_user and not v_staff then
    if p_status <> 'payment_initiated' then
      raise exception 'Only Finance/Admin can confirm a payment' using errcode = '42501';
    end if;
    if p_reference is null or trim(p_reference) = '' then
      raise exception 'Enter the transaction reference number' using errcode = '22023';
    end if;
  elsif not v_staff then
    raise exception 'Not permitted' using errcode = '42501';
  end if;
  if not v_app.fee_applicable then
    raise exception 'No application fee applies to this application' using errcode = '22023';
  end if;

  update onboarding_applications
     set fee_status = p_status,
         fee_method = coalesce(p_method, fee_method),
         fee_reference = coalesce(p_reference, fee_reference),
         receipt_number = coalesce(p_receipt, receipt_number),
         fee_remarks = coalesce(p_remarks, fee_remarks),
         fee_paid_on = case when p_status = 'paid' then current_date else fee_paid_on end,
         updated_at = now()
   where id = p_id;

  v_to := v_app.stage;
  if v_app.stage = 'fee' and p_status in ('paid','waived') then
    v_to := 'document_verification';
    update onboarding_applications set stage = v_to where id = p_id;
    perform onb_notify_permission('onboarding', 'edit', 'Documents ready for verification',
      v_app.registration_id || ' — ' || v_app.full_name, '/team/partner-onboarding', p_id);
  end if;

  perform onb_log(p_id, 'fee_' || p_status, v_app.stage, v_to, p_remarks);
  perform onb_notify(v_app.applicant_user_id, 'Application fee update',
    'Fee status for ' || v_app.registration_id || ': ' || replace(p_status, '_', ' '),
    '/onboarding/application', p_id);
end;
$$;

create or replace function onboarding_set_fee_config(
  p_type text, p_applicable boolean, p_amount numeric, p_policy text
) returns void
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v_user uuid := onb_require_actor();
begin
  if not (is_super_admin() or has_permission('onboarding', 'configure')) then
    raise exception 'Not permitted' using errcode = '42501';
  end if;
  if p_applicable and (p_amount is null or p_amount <= 0) then
    raise exception 'Set the approved fee amount before enabling the fee' using errcode = '22023';
  end if;
  if p_applicable and coalesce(trim(p_policy), '') = '' then
    raise exception 'Record the approved refund / waiver policy before enabling the fee'
      using errcode = '22023';
  end if;
  insert into onboarding_fee_config (partner_type, is_applicable, amount, refund_policy, updated_by)
  values (p_type, p_applicable, p_amount, p_policy, v_user)
  on conflict (partner_type) do update
    set is_applicable = excluded.is_applicable, amount = excluded.amount,
        refund_policy = excluded.refund_policy, updated_by = v_user, updated_at = now();
end;
$$;

-- 8.6 Verification checks ───────────────────────────────────────────────────
create or replace function onb_recompute_verification(p_id uuid)
returns void
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_app onboarding_applications;
  v_doc_pending int;
  v_doc_bad     int;
  v_bg_pending  int;
  v_adverse     int;
  v_to text;
begin
  v_app := onb_load(p_id);

  select count(*) filter (where status in ('pending','on_hold','clarification_required')),
         count(*) filter (where status in ('rejected','expired','resubmission_required'))
    into v_doc_pending, v_doc_bad
    from onboarding_checks where application_id = p_id and check_group = 'document';

  select count(*) filter (where status in ('pending','on_hold','clarification_required')),
         count(*) filter (where status = 'unsuccessful')
    into v_bg_pending, v_adverse
    from onboarding_checks where application_id = p_id and check_group = 'background';

  update onboarding_applications
     set doc_check_status = case
           when v_doc_bad > 0 then 'resubmission_required'
           when v_doc_pending > 0 then 'under_review'
           else 'verified' end,
         bg_check_status = case
           when v_bg_pending > 0 then 'in_progress'
           else 'verified' end,
         has_adverse_finding = v_adverse > 0,
         updated_at = now()
   where id = p_id;

  -- Document problems go back to the applicant.
  if v_doc_bad > 0 and v_app.stage = 'document_verification' and not v_app.clarification_requested then
    update onboarding_applications
       set clarification_requested = true,
           clarification_from_stage = 'document_verification',
           clarification_note = 'Some documents need to be corrected or re-submitted. '
             || 'See the remarks against each document.'
     where id = p_id;
    perform onb_log(p_id, 'clarification_requested', 'document_verification', 'document_verification',
                    'Documents need correction');
    perform onb_notify(v_app.applicant_user_id, 'Action needed on your application',
      'Please review the verification remarks and re-submit the requested documents.',
      '/onboarding/application', p_id);
    return;
  end if;

  if v_app.stage = 'document_verification' and v_doc_pending = 0 and v_doc_bad = 0 then
    update onboarding_applications set stage = 'background_verification' where id = p_id;
    perform onb_log(p_id, 'documents_verified', 'document_verification', 'background_verification', null);
    perform onb_notify(v_app.applicant_user_id, 'Documents verified',
      'Your documents were verified. Background verification has started.',
      '/onboarding/application', p_id);
  elsif v_app.stage = 'background_verification' and v_bg_pending = 0 then
    v_to := 'higher_review';
    update onboarding_applications set stage = v_to where id = p_id;
    perform onb_log(p_id, 'background_verified', 'background_verification', v_to,
                    case when v_adverse > 0 then 'Adverse finding recorded' end);
    if v_app.assigned_reviewer_user_id is not null then
      perform onb_notify(v_app.assigned_reviewer_user_id, 'Partner application awaiting your review',
        v_app.registration_id || ' — ' || v_app.full_name, '/team/partner-onboarding', p_id);
    elsif v_app.higher_reviewer_role = 'head_office' then
      perform onb_notify_permission('onboarding', 'approve', 'Partner application awaiting review',
        v_app.registration_id || ' — ' || v_app.full_name, '/team/partner-onboarding', p_id);
    else
      perform onb_notify_role(v_app.higher_reviewer_role, 'Partner application awaiting your review',
        v_app.registration_id || ' — ' || v_app.full_name, '/team/partner-onboarding', p_id);
    end if;
  end if;
end;
$$;

create or replace function onboarding_verify_check(
  p_check uuid, p_status text, p_remarks text default null, p_value text default null
) returns void
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_user uuid := onb_require_actor();
  v_c    onboarding_checks;
  v_app  onboarding_applications;
begin
  if not (is_super_admin() or has_permission('onboarding', 'edit')) then
    raise exception 'Only the verification team can record checks' using errcode = '42501';
  end if;
  if p_status not in ('pending','verified','verified_with_remarks','rejected','expired',
                      'resubmission_required','clarification_required','unsuccessful',
                      'on_hold','not_applicable') then
    raise exception 'Invalid check status' using errcode = '22023';
  end if;
  select * into v_c from onboarding_checks where id = p_check;
  if not found then raise exception 'Check not found' using errcode = 'P0002'; end if;

  v_app := onb_load(v_c.application_id);
  if v_app.clarification_requested then
    raise exception 'Waiting for the applicant to respond to a clarification request'
      using errcode = '22023';
  end if;
  if (v_c.check_group = 'document' and v_app.stage <> 'document_verification')
     or (v_c.check_group = 'background' and v_app.stage <> 'background_verification') then
    raise exception 'This check is not open at the application''s current stage' using errcode = '22023';
  end if;
  if p_status in ('rejected','unsuccessful','resubmission_required','verified_with_remarks')
     and coalesce(trim(p_remarks), '') = '' then
    raise exception 'Remarks are required for this outcome' using errcode = '22023';
  end if;

  update onboarding_checks
     set status = p_status, remarks = p_remarks, value = coalesce(p_value, value),
         verified_by = v_user, verified_at = now()
   where id = p_check;

  perform onb_log(v_c.application_id, 'check_' || p_status, v_app.stage, v_app.stage,
                  v_c.label || coalesce(' — ' || p_remarks, ''));
  perform onb_recompute_verification(v_c.application_id);
end;
$$;

create or replace function onboarding_set_document_status(
  p_doc uuid, p_status text, p_remarks text default null
) returns void
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_user uuid := onb_require_actor();
  v_d    onboarding_documents;
  v_app  onboarding_applications;
begin
  if not (is_super_admin() or has_permission('onboarding', 'edit')) then
    raise exception 'Only the verification team can review documents' using errcode = '42501';
  end if;
  if p_status not in ('pending','verified','rejected','expired','resubmission_required') then
    raise exception 'Invalid document status' using errcode = '22023';
  end if;
  select * into v_d from onboarding_documents where id = p_doc;
  if not found then raise exception 'Document not found' using errcode = 'P0002'; end if;
  v_app := onb_load(v_d.application_id, false);
  if p_status in ('rejected','resubmission_required','expired') and coalesce(trim(p_remarks), '') = '' then
    raise exception 'Remarks are required for this outcome' using errcode = '22023';
  end if;
  update onboarding_documents
     set status = p_status, remarks = p_remarks, verified_by = v_user, verified_at = now()
   where id = p_doc;
  perform onb_log(v_d.application_id, 'document_' || p_status, v_app.stage, v_app.stage,
                  v_d.doc_type || coalesce(' — ' || p_remarks, ''));

  -- A document sent back is a clarification request: the applicant must be told,
  -- and the application must wait for them.
  if p_status in ('rejected','resubmission_required','expired')
     and v_app.stage in ('document_verification','background_verification')
     and not v_app.clarification_requested then
    update onboarding_applications
       set clarification_requested = true, clarification_from_stage = v_app.stage,
           clarification_note = 'A document was sent back: ' || v_d.doc_type || ' — ' || p_remarks,
           updated_at = now()
     where id = v_d.application_id;
    perform onb_log(v_d.application_id, 'clarification_requested', v_app.stage, v_app.stage,
                    v_d.doc_type || ' — ' || p_remarks);
    perform onb_notify(v_app.applicant_user_id, 'Action needed on your application',
      'A document needs to be corrected: ' || p_remarks, '/onboarding/application', v_d.application_id);
  end if;
end;
$$;

-- 8.7 Clarification (staff → applicant → back) ──────────────────────────────
create or replace function onboarding_request_clarification(p_id uuid, p_note text)
returns void
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_user uuid := onb_require_actor();
  v_app  onboarding_applications;
  v_ok   boolean;
begin
  if coalesce(trim(p_note), '') = '' then
    raise exception 'Explain what the applicant needs to provide' using errcode = '22023';
  end if;
  v_app := onb_load(p_id);
  v_ok := case v_app.stage
    when 'document_verification'    then is_super_admin() or has_permission('onboarding', 'edit')
    when 'background_verification'  then is_super_admin() or has_permission('onboarding', 'edit')
    when 'higher_review'            then onb_is_reviewer(v_app)
    when 'admin_review'             then is_super_admin() or has_permission('onboarding', 'assign')
    when 'final_approval'           then is_super_admin() or has_permission('onboarding','approve')
    else false end;
  if not v_ok then
    raise exception 'Not permitted at this stage' using errcode = '42501';
  end if;

  update onboarding_applications
     set clarification_requested = true, clarification_note = p_note,
         clarification_from_stage = v_app.stage, updated_at = now()
   where id = p_id;
  perform onb_log(p_id, 'clarification_requested', v_app.stage, v_app.stage, p_note);
  perform onb_notify(v_app.applicant_user_id, 'Clarification required', p_note,
                     '/onboarding/application', p_id);
end;
$$;

create or replace function onboarding_resubmit(p_id uuid)
returns void
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_user uuid := onb_require_actor();
  v_app  onboarding_applications;
  v_miss text[];
begin
  v_app := onb_load(p_id);
  if v_app.applicant_user_id <> v_user then
    raise exception 'Only the applicant can respond' using errcode = '42501';
  end if;
  if not v_app.clarification_requested then
    raise exception 'There is nothing to re-submit' using errcode = '22023';
  end if;
  v_miss := onb_missing_fields(v_app);
  if array_length(v_miss, 1) is not null then
    raise exception 'Incomplete application — missing: %', array_to_string(v_miss, ', ')
      using errcode = '22023';
  end if;

  -- Documents that were sent back are re-opened for the verifier.
  update onboarding_documents set status = 'pending', remarks = remarks
   where application_id = p_id and status in ('rejected','resubmission_required','expired');
  update onboarding_checks set status = 'pending'
   where application_id = p_id and status in ('rejected','expired','resubmission_required',
                                               'clarification_required');

  update onboarding_applications
     set clarification_requested = false, clarification_note = null, updated_at = now()
   where id = p_id;
  perform onb_log(p_id, 'resubmitted', v_app.stage, v_app.stage, null);
  perform onb_recompute_verification(p_id);
end;
$$;

-- 8.8 Reviewer assignment ───────────────────────────────────────────────────
create or replace function onboarding_assign_reviewer(p_id uuid, p_user uuid, p_reason text)
returns void
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_app onboarding_applications;
begin
  if not (is_super_admin() or has_permission('onboarding', 'assign')) then
    raise exception 'Not permitted' using errcode = '42501';
  end if;
  if coalesce(trim(p_reason), '') = '' then
    raise exception 'Record the reason for assigning the reviewer' using errcode = '22023';
  end if;
  v_app := onb_load(p_id);
  update onboarding_applications set assigned_reviewer_user_id = p_user, updated_at = now()
   where id = p_id;
  perform onb_log(p_id, 'reviewer_assigned', v_app.stage, v_app.stage,
                  coalesce(onb_actor_name(p_user), 'unassigned') || ' — ' || p_reason);
  if p_user is not null and v_app.stage = 'higher_review' then
    perform onb_notify(p_user, 'Partner application awaiting your review',
      v_app.registration_id || ' — ' || v_app.full_name, '/team/partner-onboarding', p_id);
  end if;
end;
$$;

-- 8.9 Higher-partner review ─────────────────────────────────────────────────
create or replace function onboarding_higher_review(p_id uuid, p_decision text, p_remarks text)
returns void
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_user uuid := onb_require_actor();
  v_app  onboarding_applications;
  v_next text;
begin
  if p_decision not in ('recommended_for_approval','recommended_for_rejection',
                        'clarification_required','on_hold','escalate') then
    raise exception 'Invalid review decision' using errcode = '22023';
  end if;
  if coalesce(trim(p_remarks), '') = '' then
    raise exception 'Remarks are required for every review decision' using errcode = '22023';
  end if;
  v_app := onb_load(p_id);
  if v_app.stage <> 'higher_review' then
    raise exception 'This application is not awaiting higher-partner review' using errcode = '22023';
  end if;
  if v_app.clarification_requested then
    raise exception 'Waiting for the applicant to respond' using errcode = '22023';
  end if;
  if not onb_is_reviewer(v_app) then
    raise exception 'You are not the assigned reviewer for this application' using errcode = '42501';
  end if;

  if p_decision = 'clarification_required' then
    perform onboarding_request_clarification(p_id, p_remarks);
    return;
  elsif p_decision = 'on_hold' then
    update onboarding_applications set is_on_hold = true, hold_reason = p_remarks,
           updated_at = now() where id = p_id;
    perform onb_log(p_id, 'on_hold', 'higher_review', 'higher_review', p_remarks);
    perform onb_notify(v_app.applicant_user_id, 'Application on hold', p_remarks,
                       '/onboarding/application', p_id);
    return;
  elsif p_decision = 'escalate' then
    v_next := onb_next_level(v_app.higher_reviewer_role);
    if v_app.higher_reviewer_role = 'head_office' then
      raise exception 'Already at Head Office — nothing higher to escalate to' using errcode = '22023';
    end if;
    update onboarding_applications
       set higher_reviewer_role = v_next, assigned_reviewer_user_id = null, updated_at = now()
     where id = p_id;
    perform onb_log(p_id, 'escalated', 'higher_review', 'higher_review',
                    'Escalated to ' || upper(v_next) || ' — ' || p_remarks);
    if v_next = 'head_office' then
      perform onb_notify_permission('onboarding', 'approve', 'Escalated partner application',
        v_app.registration_id || ' — ' || v_app.full_name, '/team/partner-onboarding', p_id);
    else
      perform onb_notify_role(v_next, 'Escalated partner application',
        v_app.registration_id || ' — ' || v_app.full_name, '/team/partner-onboarding', p_id);
    end if;
    return;
  end if;

  update onboarding_applications
     set higher_review_outcome = p_decision, higher_review_remarks = p_remarks,
         higher_reviewed_by = v_user, higher_reviewed_at = now(),
         stage = 'admin_review', updated_at = now()
   where id = p_id;
  perform onb_log(p_id, p_decision, 'higher_review', 'admin_review', p_remarks);
  perform onb_notify(v_app.applicant_user_id, 'Review completed',
    'Your application has cleared the partner review stage and moved to Admin review.',
    '/onboarding/application', p_id);
  perform onb_notify_permission('onboarding', 'assign', 'Application ready for Admin review',
    v_app.registration_id || ' — ' || v_app.full_name || ' (' || replace(p_decision, '_', ' ') || ')',
    '/team/partner-onboarding', p_id);
end;
$$;

-- 8.10 Admin review ─────────────────────────────────────────────────────────
create or replace function onboarding_admin_review(
  p_id uuid, p_action text, p_remarks text default null, p_return_stage text default null
) returns void
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_user uuid := onb_require_actor();
  v_app  onboarding_applications;
  v_unverified int;
begin
  if not (is_super_admin() or has_permission('onboarding', 'assign')) then
    raise exception 'Only Admin can perform the Admin review' using errcode = '42501';
  end if;
  if p_action not in ('forward','return','hold') then
    raise exception 'Invalid Admin action' using errcode = '22023';
  end if;
  v_app := onb_load(p_id);
  if v_app.stage <> 'admin_review' then
    raise exception 'This application is not at Admin review' using errcode = '22023';
  end if;

  if p_action = 'hold' then
    if coalesce(trim(p_remarks), '') = '' then
      raise exception 'Give a reason for the hold' using errcode = '22023';
    end if;
    update onboarding_applications set is_on_hold = true, hold_reason = p_remarks,
           updated_at = now() where id = p_id;
    perform onb_log(p_id, 'on_hold', 'admin_review', 'admin_review', p_remarks);
    perform onb_notify(v_app.applicant_user_id, 'Application on hold', p_remarks,
                       '/onboarding/application', p_id);
    return;
  end if;

  if p_action = 'return' then
    if coalesce(trim(p_remarks), '') = '' then
      raise exception 'Explain why the application is being returned' using errcode = '22023';
    end if;
    if p_return_stage not in ('document_verification','background_verification','higher_review') then
      raise exception 'Choose the stage to return to' using errcode = '22023';
    end if;
    update onboarding_applications
       set stage = p_return_stage, updated_at = now(),
           higher_review_outcome = case when p_return_stage = 'higher_review'
                                        then null else higher_review_outcome end
     where id = p_id;
    perform onb_log(p_id, 'returned_by_admin', 'admin_review', p_return_stage, p_remarks);
    return;
  end if;

  -- forward: every box on the Admin checklist must be true.
  if v_app.fee_applicable and v_app.fee_status not in ('paid','waived') then
    raise exception 'Application fee has not been verified' using errcode = '22023';
  end if;
  select count(*) into v_unverified from onboarding_checks
   where application_id = p_id
     and status not in ('verified','verified_with_remarks','not_applicable','unsuccessful');
  if v_unverified > 0 then
    raise exception 'Verification is not complete' using errcode = '22023';
  end if;
  if v_app.higher_review_outcome is null then
    raise exception 'The higher partner''s recommendation has not been received' using errcode = '22023';
  end if;
  if v_app.clarification_requested then
    raise exception 'A clarification is still open' using errcode = '22023';
  end if;

  update onboarding_applications
     set stage = 'final_approval', admin_reviewed_by = v_user, admin_reviewed_at = now(),
         updated_at = now()
   where id = p_id;
  perform onb_log(p_id, 'admin_forwarded', 'admin_review', 'final_approval', p_remarks);
  perform onb_notify_permission('onboarding', 'approve', 'Application ready for final approval',
    v_app.registration_id || ' — ' || v_app.full_name, '/team/partner-onboarding', p_id);
end;
$$;

-- 8.11 Hold / resume ────────────────────────────────────────────────────────
create or replace function onboarding_resume(p_id uuid, p_remarks text default null)
returns void
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v_app onboarding_applications;
begin
  if not (is_super_admin() or has_permission('onboarding', 'assign')
          or has_permission('onboarding', 'approve')) then
    raise exception 'Not permitted' using errcode = '42501';
  end if;
  v_app := onb_load(p_id);
  update onboarding_applications set is_on_hold = false, hold_reason = null, updated_at = now()
   where id = p_id;
  perform onb_log(p_id, 'resumed', v_app.stage, v_app.stage, p_remarks);
  perform onb_notify(v_app.applicant_user_id, 'Application resumed',
    'Your application is moving again.', '/onboarding/application', p_id);
end;
$$;

-- 8.12 Final decision (Head Office) ─────────────────────────────────────────
create or replace function onboarding_final_decision(
  p_id uuid, p_decision text, p_remarks text,
  p_role text default null, p_territory text default null, p_org_unit uuid default null,
  p_reporting_manager uuid default null, p_commission_terms text default null,
  p_agreement_version text default null
) returns void
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_user uuid := onb_require_actor();
  v_app  onboarding_applications;
begin
  if not (is_super_admin() or has_permission('onboarding', 'approve')) then
    raise exception 'Only an authorised Head Office approver can take the final decision'
      using errcode = '42501';
  end if;
  if p_decision not in ('approved','rejected','on_hold','additional_information_required') then
    raise exception 'Invalid decision' using errcode = '22023';
  end if;
  if coalesce(trim(p_remarks), '') = '' then
    raise exception 'Remarks are required for the final decision' using errcode = '22023';
  end if;
  v_app := onb_load(p_id);
  if v_app.stage <> 'final_approval' then
    raise exception 'This application is not awaiting a final decision' using errcode = '22023';
  end if;

  if p_decision = 'on_hold' then
    update onboarding_applications set is_on_hold = true, hold_reason = p_remarks,
           updated_at = now() where id = p_id;
    perform onb_log(p_id, 'on_hold', 'final_approval', 'final_approval', p_remarks);
    perform onb_notify(v_app.applicant_user_id, 'Application on hold', p_remarks,
                       '/onboarding/application', p_id);
    return;
  elsif p_decision = 'additional_information_required' then
    perform onboarding_request_clarification(p_id, p_remarks);
    return;
  elsif p_decision = 'rejected' then
    update onboarding_applications
       set stage = 'rejected', decision = 'rejected', rejection_reason = p_remarks,
           final_decided_by = v_user, final_decided_at = now(),
           final_decision_remarks = p_remarks, updated_at = now()
     where id = p_id;
    perform onb_log(p_id, 'rejected', 'final_approval', 'rejected', p_remarks);
    perform onb_notify(v_app.applicant_user_id, 'Application decision',
      'Your application ' || v_app.registration_id || ' was not approved. ' || p_remarks,
      '/onboarding/application', p_id);
    return;
  end if;

  -- approved
  if coalesce(trim(p_territory), '') = '' then
    raise exception 'Confirm the approved territory / region' using errcode = '22023';
  end if;
  if p_reporting_manager is null and v_app.partner_type <> 'nsm' then
    raise exception 'Confirm the reporting manager' using errcode = '22023';
  end if;
  -- Approving a PERSON never authorises a branch by itself. A branch partner is
  -- appointed to an org unit that already exists (Head Office sets new ones up
  -- through its own branch-approval process).
  if v_app.kind = 'branch_partner' then
    if p_org_unit is null then
      raise exception 'Choose the approved branch / region / zone for this partner' using errcode = '22023';
    end if;
    if not exists (select 1 from org_units where id = p_org_unit and deleted_at is null) then
      raise exception 'Unknown org unit' using errcode = '22023';
    end if;
  end if;
  if coalesce(trim(p_commission_terms), '') = '' then
    raise exception 'Confirm the approved commission terms (rate comes from the approved plan)'
      using errcode = '22023';
  end if;

  update onboarding_applications
     set stage = 'agreement', decision = 'approved',
         approved_role = coalesce(nullif(trim(p_role), ''), partner_type),
         approved_territory = p_territory, approved_org_unit_id = p_org_unit,
         reporting_manager_user_id = p_reporting_manager,
         commission_terms = p_commission_terms,
         agreement_version = coalesce(nullif(trim(p_agreement_version), ''), 'v1.0'),
         agreement_status = 'not_generated',
         final_decided_by = v_user, final_decided_at = now(),
         final_decision_remarks = p_remarks, updated_at = now()
   where id = p_id;
  perform onb_log(p_id, 'approved', 'final_approval', 'agreement', p_remarks);
  perform onb_notify(v_app.applicant_user_id, 'Application approved',
    'Congratulations — your application ' || v_app.registration_id
    || ' is approved. Next step: agreement signing.',
    '/onboarding/application', p_id);
  perform onb_notify_permission('onboarding', 'assign', 'Approved — issue agreement',
    v_app.registration_id || ' — ' || v_app.full_name, '/team/partner-onboarding', p_id);
end;
$$;

-- 8.13 Agreement ────────────────────────────────────────────────────────────
create or replace function onboarding_issue_agreement(p_id uuid, p_deadline date default null)
returns void
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v_app onboarding_applications;
begin
  if not (is_super_admin() or has_permission('onboarding', 'assign')) then
    raise exception 'Not permitted' using errcode = '42501';
  end if;
  v_app := onb_load(p_id);
  if v_app.stage <> 'agreement' or v_app.decision <> 'approved' then
    raise exception 'An agreement can only be issued after final approval' using errcode = '22023';
  end if;
  update onboarding_applications
     set agreement_status = 'sent_for_signature', agreement_issued_at = now(),
         agreement_deadline = p_deadline, updated_at = now()
   where id = p_id;
  perform onb_log(p_id, 'agreement_issued', 'agreement', 'agreement',
                  'Version ' || coalesce(v_app.agreement_version, 'v1.0'));
  perform onb_notify(v_app.applicant_user_id, 'Agreement ready to sign',
    'Please review and accept your partner agreement.', '/onboarding/application', p_id);
end;
$$;

create or replace function onboarding_sign_agreement(p_id uuid, p_typed_name text)
returns void
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_user uuid := onb_require_actor();
  v_app  onboarding_applications;
begin
  v_app := onb_load(p_id);
  if v_app.applicant_user_id <> v_user then
    raise exception 'Only the applicant can sign this agreement' using errcode = '42501';
  end if;
  if v_app.stage <> 'agreement' or v_app.agreement_status <> 'sent_for_signature' then
    raise exception 'There is no agreement waiting for your signature' using errcode = '22023';
  end if;
  if lower(trim(coalesce(p_typed_name, ''))) <> lower(trim(v_app.full_name)) then
    raise exception 'Type your full name exactly as registered (%) to sign', v_app.full_name
      using errcode = '22023';
  end if;
  update onboarding_applications
     set agreement_status = 'fully_signed', agreement_signed_name = p_typed_name,
         agreement_signed_at = now(), stage = 'joining', updated_at = now()
   where id = p_id;
  perform onb_log(p_id, 'agreement_signed', 'agreement', 'joining', 'Accepted as ' || p_typed_name);
  perform onb_notify_permission('onboarding', 'assign', 'Agreement signed — complete joining',
    v_app.registration_id || ' — ' || v_app.full_name, '/team/partner-onboarding', p_id);
  perform onb_notify(v_user, 'Agreement signed',
    'Thank you. Joining and induction is the next step.', '/onboarding/application', p_id);
end;
$$;

-- Physical / uploaded signed copy recorded by Admin.
create or replace function onboarding_mark_agreement_signed(p_id uuid, p_remarks text default null)
returns void
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v_app onboarding_applications;
begin
  if not (is_super_admin() or has_permission('onboarding', 'assign')) then
    raise exception 'Not permitted' using errcode = '42501';
  end if;
  v_app := onb_load(p_id);
  if v_app.stage <> 'agreement' then
    raise exception 'Not at the agreement stage' using errcode = '22023';
  end if;
  update onboarding_applications
     set agreement_status = 'fully_signed', agreement_signed_name = v_app.full_name,
         agreement_signed_at = now(), stage = 'joining',
         agreement_issued_at = coalesce(agreement_issued_at, now()), updated_at = now()
   where id = p_id;
  perform onb_log(p_id, 'agreement_signed', 'agreement', 'joining',
                  coalesce(p_remarks, 'Signed copy recorded by Admin'));
  perform onb_notify(v_app.applicant_user_id, 'Agreement recorded',
    'Your signed agreement was recorded. Joining and induction is the next step.',
    '/onboarding/application', p_id);
end;
$$;

-- 8.14 Joining checklist ────────────────────────────────────────────────────
create or replace function onboarding_joining_item(p_id uuid, p_item text, p_done boolean)
returns void
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_user uuid := onb_require_actor();
  v_app  onboarding_applications;
  v_items text[] := array[
    'agreement_confirmed','documents_confirmed','region_confirmed','policies_provided',
    'product_training','lead_registration_training','lender_coordination','commission_explained',
    'acknowledgements_obtained'];
begin
  if not (is_super_admin() or has_permission('onboarding', 'assign')) then
    raise exception 'Not permitted' using errcode = '42501';
  end if;
  if not (p_item = any (v_items)) then
    raise exception 'Unknown joining item' using errcode = '22023';
  end if;
  v_app := onb_load(p_id);
  if v_app.stage <> 'joining' then
    raise exception 'Joining is not open for this application' using errcode = '22023';
  end if;
  update onboarding_applications
     set joining_checklist = jsonb_set(joining_checklist, array[p_item],
           jsonb_build_object('done', p_done, 'by', v_user, 'at', now())),
         updated_at = now()
   where id = p_id;
  perform onb_log(p_id, case when p_done then 'joining_item_done' else 'joining_item_undone' end,
                  'joining', 'joining', p_item);
end;
$$;

create or replace function onboarding_complete_joining(p_id uuid)
returns void
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_app onboarding_applications;
  v_items text[] := array[
    'agreement_confirmed','documents_confirmed','region_confirmed','policies_provided',
    'product_training','lead_registration_training','lender_coordination','commission_explained',
    'acknowledgements_obtained'];
  v_i text;
begin
  if not (is_super_admin() or has_permission('onboarding', 'assign')) then
    raise exception 'Not permitted' using errcode = '42501';
  end if;
  v_app := onb_load(p_id);
  if v_app.stage <> 'joining' then
    raise exception 'Joining is not open for this application' using errcode = '22023';
  end if;
  foreach v_i in array v_items loop
    if coalesce((v_app.joining_checklist->v_i->>'done')::boolean, false) is not true then
      raise exception 'Joining checklist incomplete — pending: %', v_i using errcode = '22023';
    end if;
  end loop;
  update onboarding_applications set joining_completed_at = now(), updated_at = now() where id = p_id;
  perform onb_log(p_id, 'joining_completed', 'joining', 'joining', null);
  perform onb_notify(v_app.applicant_user_id, 'Joining complete',
    'Your joining and induction are complete. Activation is the final step.',
    '/onboarding/application', p_id);
  perform onb_notify_permission('onboarding', 'create', 'Ready for activation',
    v_app.registration_id || ' — ' || v_app.full_name, '/team/partner-onboarding', p_id);
end;
$$;

-- 8.15 Activation — the final gate ──────────────────────────────────────────
create or replace function onboarding_activate(p_id uuid)
returns text
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_user     uuid := onb_require_actor();
  v_app      onboarding_applications;
  v_company  uuid;
  v_role_code text;
  v_role_id  uuid;
  v_cat_code text;
  v_cat      uuid;
  v_code     text;
  v_partner  uuid;
  v_parent   uuid;
  v_phone    text;
  v_org      uuid;
  v_dept     uuid;
  v_desig    uuid;
  v_mgr_emp  uuid;
begin
  if not (is_super_admin() or has_permission('onboarding', 'create')) then
    raise exception 'Not permitted to activate partners' using errcode = '42501';
  end if;
  v_app := onb_load(p_id);

  -- THE ACTIVATION GATE. Nothing short of all of these activates a partner.
  if v_app.decision <> 'approved' then
    raise exception 'Cannot activate: final approval has not been recorded' using errcode = '22023';
  end if;
  if v_app.agreement_status <> 'fully_signed' then
    raise exception 'Cannot activate: the agreement is not fully signed' using errcode = '22023';
  end if;
  if v_app.joining_completed_at is null then
    raise exception 'Cannot activate: joining and induction are not complete' using errcode = '22023';
  end if;
  if v_app.stage <> 'joining' then
    raise exception 'Cannot activate from stage %', v_app.stage using errcode = '22023';
  end if;
  if v_app.is_on_hold then
    raise exception 'Cannot activate: the application is on hold' using errcode = '22023';
  end if;

  select id into v_company from companies where deleted_at is null order by created_at limit 1;

  v_role_code := case when v_app.kind = 'branch_partner' then v_app.partner_type else 'partner' end;
  v_cat_code := case v_app.partner_type
    when 'nsm' then 'BRANCH_NSM' when 'zsm' then 'BRANCH_ZSM'
    when 'rsm' then 'BRANCH_RSM' when 'bsm' then 'BRANCH_BSM'
    when 'ca' then 'CA_PARTNER' when 'builder' then 'BUILDER'
    when 'referral_partner' then 'REFERRAL' else 'CHANNEL' end;

  select id into v_role_id from roles
   where company_id = v_company and code = v_role_code and deleted_at is null;
  if v_role_id is null then
    raise exception 'Role % is not configured', v_role_code using errcode = 'P0002';
  end if;
  select id into v_cat from partner_categories where code = v_cat_code;

  v_code := case when v_app.kind = 'branch_partner'
                 then onb_next_number('branch_partner', 'BP', 3, 0)
                 else onb_next_number('channel_partner', 'CP', 4, 0) end;

  v_phone := regexp_replace(coalesce(v_app.phone, ''), '\D', '', 'g');

  -- Parent partner = the reporting manager's own partner row, when they have one.
  if v_app.reporting_manager_user_id is not null then
    select id into v_parent from partners
     where user_id = v_app.reporting_manager_user_id and deleted_at is null;
  end if;

  insert into partners (
    user_id, company_id, category_id, partner_code, parent_partner_id, org_unit_id,
    full_name, business_name, phone, email, pincode, status, tier, onboarded_on, activated_on,
    created_by
  ) values (
    v_app.applicant_user_id, v_company, v_cat, v_code, v_parent,
    coalesce(v_app.approved_org_unit_id, v_app.preferred_org_unit_id),
    v_app.full_name, nullif(v_app.form_data->>'business_name', ''), v_phone, v_app.email,
    case when (v_app.form_data->>'pin_code') ~ '^[1-9][0-9]{5}$' then v_app.form_data->>'pin_code' end,
    'active', 'bronze', current_date, current_date, v_user
  ) returning id into v_partner;

  -- Swap the applicant role for the operating role.
  delete from user_roles
   where user_id = v_app.applicant_user_id
     and role_id in (select id from roles where company_id = v_company and code = 'partner_applicant');
  insert into user_roles (user_id, role_id, org_unit_id, assigned_by)
  values (v_app.applicant_user_id, v_role_id,
          coalesce(v_app.approved_org_unit_id, v_app.preferred_org_unit_id), v_user)
  on conflict do nothing;

  update users set principal_type = 'partner', status = 'active' where id = v_app.applicant_user_id;

  -- Branch-team partners hold a seat in the sales hierarchy: scope (RLS), the
  -- revenue-share resolver and manpower requests all key off an `employees`
  -- row. They are NOT payroll employees — employment_type 'consultant' records
  -- that, and the document is explicit that classification must reflect the
  -- real arrangement, not just the label.
  if v_app.kind = 'branch_partner' then
    v_org := coalesce(v_app.approved_org_unit_id, v_app.preferred_org_unit_id);
    if v_org is null then
      raise exception 'Cannot activate: no approved branch / region on record' using errcode = '22023';
    end if;
    select id into v_dept from departments where company_id = v_company and code = 'PARTNER';
    select id into v_desig from designations
     where company_id = v_company and code = 'BP-' || upper(v_app.partner_type);
    if v_dept is null or v_desig is null then
      raise exception 'Partner department / designation is not configured' using errcode = 'P0002';
    end if;
    if v_app.reporting_manager_user_id is not null then
      select id into v_mgr_emp from employees
       where user_id = v_app.reporting_manager_user_id and deleted_at is null;
    end if;
    insert into employees (user_id, company_id, employee_code, department_id, designation_id,
                           org_unit_id, reporting_manager_id, employment_type, joined_on)
    values (v_app.applicant_user_id, v_company, v_code, v_dept, v_desig, v_org, v_mgr_emp,
            'consultant', current_date)
    on conflict (user_id) do nothing;
  end if;

  update onboarding_applications
     set stage = 'active', partner_id = v_partner, partner_code = v_code,
         activated_at = now(), activated_by = v_user, updated_at = now()
   where id = p_id;

  perform onb_log(p_id, 'activated', 'joining', 'active', 'Partner ID ' || v_code);
  perform onb_notify(v_app.applicant_user_id, 'You are now active',
    'Your Partner ID is ' || v_code || '. Your portal access is enabled — sign out and back in to see your menu.',
    '/dashboard', p_id);
  perform emit_event('partner.activated', 'partner', v_partner,
    jsonb_build_object('partner_code', v_code, 'partner_type', v_app.partner_type),
    p_actor_user_id => v_user);
  return v_code;
end;
$$;

-- 8.16 Withdraw ─────────────────────────────────────────────────────────────
create or replace function onboarding_withdraw(p_id uuid, p_reason text default null)
returns void
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  v_user uuid := onb_require_actor();
  v_app  onboarding_applications;
begin
  v_app := onb_load(p_id);
  if v_app.applicant_user_id <> v_user then
    raise exception 'Only the applicant can withdraw' using errcode = '42501';
  end if;
  if v_app.stage in ('active','rejected','withdrawn') then
    raise exception 'This application can no longer be withdrawn' using errcode = '22023';
  end if;
  update onboarding_applications set stage = 'withdrawn', updated_at = now() where id = p_id;
  perform onb_log(p_id, 'withdrawn', v_app.stage, 'withdrawn', p_reason);
end;
$$;

-- 8.17 Dashboard counts (security invoker → RLS applies) ────────────────────
create or replace function onboarding_dashboard()
returns jsonb
language sql stable
as $$
  select jsonb_build_object(
    'total',            count(*),
    'draft',            count(*) filter (where stage = 'draft'),
    'in_verification',  count(*) filter (where stage in ('fee','document_verification','background_verification')),
    'pending_reviews',  count(*) filter (where stage in ('higher_review','admin_review','final_approval')),
    'pending_agreements', count(*) filter (where stage in ('agreement','joining')),
    'active',           count(*) filter (where stage = 'active'),
    'rejected',         count(*) filter (where stage = 'rejected'),
    'on_hold',          count(*) filter (where is_on_hold),
    'clarification',    count(*) filter (where clarification_requested)
  ) from onboarding_applications;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 9. FUNCTION PRIVILEGES — allowlist, not blocklist
-- ═══════════════════════════════════════════════════════════════════════════
-- Supabase exposes every public-schema function over REST and grants EXECUTE to
-- anon/authenticated by default. The helpers above (onb_notify, onb_log,
-- onb_load …) are SECURITY DEFINER; left callable they would let any visitor
-- forge notifications and audit rows or read any application. Everything is
-- revoked first, then only the real workflow RPCs and the one function RLS
-- policies must call are granted back to signed-in users.

do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig, p.proname
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and (p.proname like 'onb\_%' escape '\' or p.proname like 'onboarding\_%' escape '\')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.proname like 'onboarding\_%' escape '\' or f.proname = 'onb_can_view' then
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end
$$;

commit;
