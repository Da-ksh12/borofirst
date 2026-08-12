-- ═══════════════════════════════════════════════════════════════════════════
-- 0002 — CORE: COMPANY, ORG STRUCTURE, IDENTITY & RBAC
-- ═══════════════════════════════════════════════════════════════════════════
--
-- Conventions used throughout this schema:
--   * PK            : uuid, default gen_random_uuid()
--   * Timestamps    : timestamptz (never timestamp)
--   * Money         : numeric(18,2)  — exact; never float
--   * Percentage    : numeric(7,4)   — e.g. 0.3500 = 0.35%
--   * Soft delete   : deleted_at timestamptz; uniqueness enforced by PARTIAL
--                     unique indexes "where deleted_at is null" so a deleted
--                     row does not block re-use of its business key
--   * Audit columns : created_at, updated_at, created_by, updated_by
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══════════════════════════════════════════════════════════════════════════
-- COMPANY
-- ═══════════════════════════════════════════════════════════════════════════

create table companies (
  id                  uuid primary key default gen_random_uuid(),
  legal_name          text        not null,
  trade_name          text,
  cin                 text,                       -- Corporate Identity Number
  pan                 text,
  gstin               text,
  registered_address  text,
  corporate_address   text,
  contact_phone       text,
  contact_email       text,
  website             text,
  logo_path           text,                       -- storage object path
  financial_year_start_month smallint not null default 4
                        check (financial_year_start_month between 1 and 12),
  is_active           boolean     not null default true,

  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  created_by          uuid,
  updated_by          uuid,
  deleted_at          timestamptz,

  constraint companies_cin_format   check (cin   is null or cin   ~ '^[A-Z0-9]{21}$'),
  constraint companies_pan_format   check (pan   is null or pan   ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
  constraint companies_gstin_format check (gstin is null or gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]{3}$')
);

create unique index uq_companies_cin on companies (cin) where deleted_at is null and cin is not null;
create unique index uq_companies_pan on companies (pan) where deleted_at is null and pan is not null;

comment on table companies is
  'Owning legal entity. Single row expected (Borofirst Services Pvt Ltd), but '
  'modelled as a table to support future group entities.';

-- ═══════════════════════════════════════════════════════════════════════════
-- ORGANISATION UNITS  (company > zone > region > area > branch)
-- ═══════════════════════════════════════════════════════════════════════════

create table org_units (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid not null references companies (id) on delete restrict,
  parent_id       uuid references org_units (id) on delete restrict,
  unit_type       org_unit_type not null,
  code            text not null,
  name            text not null,

  -- Branch-specific attributes (null for higher units)
  address         text,
  state_id        uuid,          -- FK added in 0003 once geography exists
  district_id     uuid,
  city_id         uuid,
  pincode         text,
  phone           text,
  email           text,
  opened_on       date,

  head_employee_id uuid,         -- FK added after employees exists (0002 end)

  is_active       boolean not null default true,

  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  created_by      uuid,
  updated_by      uuid,
  deleted_at      timestamptz,

  -- A company node is the only one permitted to have no parent.
  constraint org_units_root_rule
    check ((unit_type = 'company' and parent_id is null)
        or (unit_type <> 'company' and parent_id is not null)),
  constraint org_units_no_self_parent check (parent_id is null or parent_id <> id),
  constraint org_units_pincode_format check (pincode is null or pincode ~ '^[1-9][0-9]{5}$')
);

create unique index uq_org_units_code on org_units (company_id, code) where deleted_at is null;
create index idx_org_units_parent on org_units (parent_id) where deleted_at is null;
create index idx_org_units_type   on org_units (unit_type) where deleted_at is null;

comment on table org_units is
  'Self-referencing organisation tree. Ref: Phase 20 requires the hierarchy to '
  'be reconfigurable by administrators, so it is one tree rather than four '
  'fixed tables (zone/region/area/branch).';

-- Transitive closure of org_units. Maintained by trigger (0019).
-- Exists because RLS must answer "is org unit X at or below the user's unit?"
-- on every row read; a recursive CTE per row would not scale.
create table org_unit_closure (
  ancestor_id   uuid not null references org_units (id) on delete cascade,
  descendant_id uuid not null references org_units (id) on delete cascade,
  depth         integer not null check (depth >= 0),
  primary key (ancestor_id, descendant_id)
);

create index idx_org_unit_closure_descendant on org_unit_closure (descendant_id);

comment on table org_unit_closure is
  'Materialised ancestor/descendant pairs for org_units, maintained by trigger. '
  'Depth 0 = self. Used by RLS to test branch/region scope in O(1).';

-- ═══════════════════════════════════════════════════════════════════════════
-- DEPARTMENTS & DESIGNATIONS   (lookup tables — configurable, not enums)
-- ═══════════════════════════════════════════════════════════════════════════

create table departments (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid not null references companies (id) on delete restrict,
  code          text not null,
  name          text not null,
  description   text,
  parent_id     uuid references departments (id) on delete restrict,
  head_employee_id uuid,
  sort_order    integer not null default 0,
  is_active     boolean not null default true,

  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  created_by    uuid,
  updated_by    uuid,
  deleted_at    timestamptz,

  constraint departments_no_self_parent check (parent_id is null or parent_id <> id)
);

create unique index uq_departments_code on departments (company_id, code) where deleted_at is null;

comment on table departments is
  'The 12 documented departments (Sales, Partner, Credit, Operations, Banking, '
  'Legal, Technical, Finance, HR, Customer Success, IT, Compliance) plus any '
  'added later. Seeded in 0024.';

create table designations (
  id             uuid primary key default gen_random_uuid(),
  company_id     uuid not null references companies (id) on delete restrict,
  department_id  uuid references departments (id) on delete restrict,
  code           text not null,
  name           text not null,
  -- Seniority band: lower number = more senior. Used for reporting sanity
  -- checks and promotion eligibility, NOT for authorisation.
  grade_level    smallint,
  is_active      boolean not null default true,

  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  created_by     uuid,
  updated_by     uuid,
  deleted_at     timestamptz
);

create unique index uq_designations_code on designations (company_id, code) where deleted_at is null;
create index idx_designations_department on designations (department_id) where deleted_at is null;

-- ═══════════════════════════════════════════════════════════════════════════
-- USERS
-- ═══════════════════════════════════════════════════════════════════════════
--
-- `auth_user_id` is nullable ON PURPOSE. HR and Partner teams pre-provision
-- accounts before the person has ever signed in; the row is linked to a
-- Supabase auth identity on first successful login. This reproduces the
-- `pending:{email}` promotion behaviour found in the legacy Convex
-- implementation (see docs/PHASE_03_MIGRATION_REPORT.md §1.2).
-- ═══════════════════════════════════════════════════════════════════════════

create table users (
  id                uuid primary key default gen_random_uuid(),
  auth_user_id      uuid unique references auth.users (id) on delete set null,
  principal_type    principal_type not null,

  full_name         text not null,
  email             text,
  phone             text,
  avatar_path       text,

  status            user_status not null default 'pending_activation',

  -- Security (Ref: Phase 19 §1 IAM)
  mfa_enabled       boolean not null default false,
  mfa_enforced      boolean not null default false,
  last_login_at     timestamptz,
  last_login_ip     inet,
  failed_login_count integer not null default 0,
  locked_until      timestamptz,
  password_changed_at timestamptz,
  must_change_password boolean not null default false,

  -- Preferences
  locale            text not null default 'en-IN',
  timezone          text not null default 'Asia/Kolkata',

  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  created_by        uuid references users (id) on delete set null,
  updated_by        uuid references users (id) on delete set null,
  deleted_at        timestamptz,

  constraint users_email_format check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  constraint users_phone_format check (phone is null or phone ~ '^[6-9][0-9]{9}$'),
  constraint users_contactable  check (email is not null or phone is not null)
);

create unique index uq_users_email on users (lower(email)) where deleted_at is null and email is not null;
create unique index uq_users_phone on users (phone) where deleted_at is null and phone is not null;
create index idx_users_status     on users (status) where deleted_at is null;
create index idx_users_principal  on users (principal_type) where deleted_at is null;
create index idx_users_auth       on users (auth_user_id) where auth_user_id is not null;

comment on column users.auth_user_id is
  'Null until the person first signs in. Pre-provisioned staff/partner records '
  'are linked to their Supabase identity at first login.';
comment on column users.phone is
  'Indian mobile, 10 digits starting 6-9, stored WITHOUT country code.';

-- ═══════════════════════════════════════════════════════════════════════════
-- RBAC: ROLES, PERMISSIONS
-- ═══════════════════════════════════════════════════════════════════════════

create table roles (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid not null references companies (id) on delete restrict,
  code          text not null,
  name          text not null,
  description   text,
  principal_type principal_type not null default 'employee',
  -- System roles cannot be deleted or renamed by administrators.
  is_system     boolean not null default false,
  -- Data-scope width this role grants. Interpreted by RLS helper functions.
  --   self         : only rows the user owns / is assigned
  --   team         : self + direct and indirect reports (employee closure)
  --   branch       : all rows in the user's org unit subtree
  --   department   : all rows belonging to the user's department
  --   company      : all rows in the company
  scope_level   text not null default 'self'
                  check (scope_level in ('self','team','branch','department','company')),
  is_active     boolean not null default true,

  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  created_by    uuid references users (id) on delete set null,
  updated_by    uuid references users (id) on delete set null,
  deleted_at    timestamptz
);

create unique index uq_roles_code on roles (company_id, code) where deleted_at is null;

comment on column roles.scope_level is
  'Horizontal data scope. Permissions answer "which action"; scope_level '
  'answers "over which rows". Both are required for an RLS decision.';

create table permissions (
  id          uuid primary key default gen_random_uuid(),
  -- Stable machine key, e.g. 'leads.approve'
  code        text not null unique,
  resource    text not null,   -- 'leads', 'applications', 'payouts', ...
  action      text not null,   -- view|create|edit|delete|approve|reject|export|print|download|configure|audit_view
  description text,
  -- Grouping for the permission-matrix UI
  module      text not null,
  is_active   boolean not null default true,

  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),

  constraint permissions_action_allowed check (action in (
    'view','create','edit','delete','approve','reject',
    'export','print','download','configure','audit_view','assign'
  ))
);

create unique index uq_permissions_resource_action on permissions (resource, action);
create index idx_permissions_module on permissions (module);

comment on table permissions is
  'Ref: Phase 20 §2 Permission Types. One row per resource+action pair. '
  'Seeded in 0024 — never created ad hoc by application code.';

create table role_permissions (
  role_id       uuid not null references roles (id) on delete cascade,
  permission_id uuid not null references permissions (id) on delete cascade,
  granted_at    timestamptz not null default now(),
  granted_by    uuid references users (id) on delete set null,
  primary key (role_id, permission_id)
);

create index idx_role_permissions_permission on role_permissions (permission_id);

-- ═══════════════════════════════════════════════════════════════════════════
-- USER ↔ ROLE  (many-to-many, optionally scoped and time-bounded)
-- ═══════════════════════════════════════════════════════════════════════════

create table user_roles (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references users (id) on delete cascade,
  role_id      uuid not null references roles (id) on delete restrict,
  -- Optional narrowing: grant this role only within one org unit / department.
  org_unit_id  uuid references org_units (id) on delete cascade,
  department_id uuid references departments (id) on delete cascade,

  -- Temporary elevation (e.g. covering for a manager on leave) is auditable.
  valid_from   timestamptz not null default now(),
  valid_until  timestamptz,

  assigned_by  uuid references users (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),

  constraint user_roles_valid_period check (valid_until is null or valid_until > valid_from)
);

create unique index uq_user_roles_grant
  on user_roles (user_id, role_id, coalesce(org_unit_id, '00000000-0000-0000-0000-000000000000'::uuid),
                 coalesce(department_id, '00000000-0000-0000-0000-000000000000'::uuid));
create index idx_user_roles_user on user_roles (user_id);
create index idx_user_roles_role on user_roles (role_id);
-- NOTE: no partial "where valid_until > now()" predicate — now() is STABLE,
-- not IMMUTABLE, and PostgreSQL rejects it in an index predicate. The validity
-- window is indexed as columns instead so the planner can still range-scan it.
create index idx_user_roles_validity on user_roles (user_id, valid_from, valid_until);

-- ═══════════════════════════════════════════════════════════════════════════
-- EMPLOYEES   (Ref: Phase 11 HRMS — Employee Master)
-- ═══════════════════════════════════════════════════════════════════════════

create table employees (
  id                    uuid primary key default gen_random_uuid(),
  user_id               uuid not null unique references users (id) on delete restrict,
  company_id            uuid not null references companies (id) on delete restrict,

  employee_code         text not null,
  department_id         uuid not null references departments (id) on delete restrict,
  designation_id        uuid not null references designations (id) on delete restrict,
  org_unit_id           uuid not null references org_units (id) on delete restrict,
  reporting_manager_id  uuid references employees (id) on delete set null,

  -- Personal
  date_of_birth         date,
  gender                gender_type,
  marital_status        marital_status_type,
  personal_email        text,
  emergency_contact_name  text,
  emergency_contact_phone text,
  current_address       text,
  permanent_address     text,

  -- Statutory
  pan                   text,
  aadhaar_last4         char(4),    -- full Aadhaar is NEVER stored here; see note
  uan                   text,       -- PF universal account number
  esic_number           text,

  -- Employment
  employment_type       employment_type not null default 'permanent',
  status                employee_status not null default 'joined',
  joined_on             date not null,
  probation_end_date    date,
  confirmed_on          date,
  exit_date             date,

  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  created_by            uuid references users (id) on delete set null,
  updated_by            uuid references users (id) on delete set null,
  deleted_at            timestamptz,

  constraint employees_no_self_manager check (reporting_manager_id is null or reporting_manager_id <> id),
  constraint employees_pan_format check (pan is null or pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
  constraint employees_aadhaar_last4 check (aadhaar_last4 is null or aadhaar_last4 ~ '^[0-9]{4}$'),
  constraint employees_exit_after_join check (exit_date is null or exit_date >= joined_on),
  constraint employees_probation_after_join check (probation_end_date is null or probation_end_date >= joined_on)
);

create unique index uq_employees_code on employees (company_id, employee_code) where deleted_at is null;
create unique index uq_employees_pan  on employees (pan) where deleted_at is null and pan is not null;
create index idx_employees_manager    on employees (reporting_manager_id) where deleted_at is null;
create index idx_employees_department on employees (department_id) where deleted_at is null;
create index idx_employees_org_unit   on employees (org_unit_id) where deleted_at is null;
create index idx_employees_status     on employees (status) where deleted_at is null;

comment on column employees.aadhaar_last4 is
  'Only the last four digits are retained for identification. Ref: Phase 19 '
  '§4 — Aadhaar is Restricted data; the full number is held only in the KYC '
  'vault (customer_kyc / partner_kyc), never duplicated across tables.';

-- Transitive closure of the employee reporting tree. Maintained by trigger (0019).
-- This is what makes "a manager sees their whole downline" an indexed lookup
-- instead of a recursive CTE evaluated per row inside an RLS policy.
create table employee_hierarchy_closure (
  manager_id     uuid not null references employees (id) on delete cascade,
  subordinate_id uuid not null references employees (id) on delete cascade,
  depth          integer not null check (depth >= 0),
  primary key (manager_id, subordinate_id)
);

create index idx_emp_closure_subordinate on employee_hierarchy_closure (subordinate_id);

comment on table employee_hierarchy_closure is
  'Materialised manager/subordinate pairs, depth 0 = self. Rebuilt by trigger '
  'on employees.reporting_manager_id change. Critical for RLS performance.';

-- ── Deferred FKs now that employees exists ─────────────────────────────────
alter table org_units
  add constraint fk_org_units_head_employee
  foreign key (head_employee_id) references employees (id) on delete set null;

alter table departments
  add constraint fk_departments_head_employee
  foreign key (head_employee_id) references employees (id) on delete set null;

-- ═══════════════════════════════════════════════════════════════════════════
-- SESSIONS & LOGIN SECURITY   (Ref: Phase 19 §1, Phase 18 device binding)
-- ═══════════════════════════════════════════════════════════════════════════

create table user_devices (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references users (id) on delete cascade,
  device_id     text not null,
  device_name   text,
  platform      text,          -- ios | android | web
  app_version   text,
  push_token    text,
  is_trusted    boolean not null default false,
  last_seen_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),

  constraint user_devices_platform check (platform is null or platform in ('ios','android','web'))
);

create unique index uq_user_devices on user_devices (user_id, device_id);
create index idx_user_devices_push on user_devices (push_token) where push_token is not null;
