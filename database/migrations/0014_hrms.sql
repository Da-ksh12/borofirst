-- ═══════════════════════════════════════════════════════════════════════════
-- 0014 — HUMAN RESOURCE MANAGEMENT (HRMS)
-- Ref: Phase 11 HRMS & Employee Lifecycle Management
-- ═══════════════════════════════════════════════════════════════════════════
-- The `employees` table itself lives in 0002 because identity and org
-- structure depend on it. This migration adds the lifecycle around it.
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══════════════════════════════════════════════════════════════════════════
-- RECRUITMENT   (Ref: Phase 11 Stage 1-3)
-- ═══════════════════════════════════════════════════════════════════════════

create table job_requisitions (
  id                uuid primary key default gen_random_uuid(),
  company_id        uuid not null references companies (id) on delete restrict,
  requisition_code  text not null,
  department_id     uuid not null references departments (id) on delete restrict,
  designation_id    uuid not null references designations (id) on delete restrict,
  org_unit_id       uuid not null references org_units (id) on delete restrict,
  positions_count   smallint not null default 1 check (positions_count > 0),
  positions_filled  smallint not null default 0 check (positions_filled >= 0),
  employment_type   employment_type not null default 'permanent',
  min_experience_months integer,
  budget_ctc_min    numeric(18,2),
  budget_ctc_max    numeric(18,2),
  justification     text,
  target_close_date date,
  status            approval_status not null default 'pending',
  raised_by         uuid references employees (id) on delete set null,
  approved_by       uuid references employees (id) on delete set null,
  approved_at       timestamptz,
  is_closed         boolean not null default false,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  created_by        uuid references users (id) on delete set null,
  deleted_at        timestamptz,

  constraint job_requisitions_filled_within check (positions_filled <= positions_count)
);

create unique index uq_job_requisitions_code on job_requisitions (company_id, requisition_code)
  where deleted_at is null;
create index idx_job_requisitions_open on job_requisitions (department_id) where not is_closed;

create table candidates (
  id                uuid primary key default gen_random_uuid(),
  requisition_id    uuid references job_requisitions (id) on delete set null,
  full_name         text not null,
  phone             text not null,
  email             text,
  -- website | job_portal | referral | campus | walk_in | agency | social_media
  source            text not null default 'job_portal',
  referred_by_employee_id uuid references employees (id) on delete set null,
  current_employer  text,
  total_experience_months integer,
  current_ctc       numeric(18,2),
  expected_ctc      numeric(18,2),
  resume_document_id uuid references documents (id) on delete set null,
  -- applied | screening | interviewing | offered | joined | rejected | withdrawn
  status            text not null default 'applied',
  rejection_reason  text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  created_by        uuid references users (id) on delete set null,
  deleted_at        timestamptz,

  constraint candidates_source check (source in
    ('website','job_portal','referral','campus','walk_in','agency','social_media')),
  constraint candidates_status check (status in
    ('applied','screening','interviewing','offered','joined','rejected','withdrawn')),
  constraint candidates_phone check (phone ~ '^[6-9][0-9]{9}$')
);

create index idx_candidates_requisition on candidates (requisition_id) where deleted_at is null;
create index idx_candidates_status on candidates (status) where deleted_at is null;

create table interviews (
  id              uuid primary key default gen_random_uuid(),
  candidate_id    uuid not null references candidates (id) on delete cascade,
  round_number    smallint not null default 1 check (round_number > 0),
  -- hr_screening | technical | department_head | management
  round_type      text not null,
  interviewer_id  uuid references employees (id) on delete set null,
  scheduled_at    timestamptz,
  conducted_at    timestamptz,
  rating          smallint check (rating is null or rating between 1 and 5),
  feedback        text,
  -- pending | selected | rejected | on_hold
  outcome         text not null default 'pending',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),

  constraint interviews_round_type check (round_type in
    ('hr_screening','technical','department_head','management')),
  constraint interviews_outcome check (outcome in ('pending','selected','rejected','on_hold'))
);

create unique index uq_interviews_round on interviews (candidate_id, round_number);
create index idx_interviews_interviewer on interviews (interviewer_id, scheduled_at);

-- ═══════════════════════════════════════════════════════════════════════════
-- COMPENSATION   (Ref: Phase 11 §Payroll Workflow)
-- ═══════════════════════════════════════════════════════════════════════════

create table salary_structures (
  id                uuid primary key default gen_random_uuid(),
  employee_id       uuid not null references employees (id) on delete cascade,
  effective_from    date not null,
  effective_to      date,

  annual_ctc        numeric(18,2) not null check (annual_ctc >= 0),
  basic             numeric(18,2) not null default 0,
  hra               numeric(18,2) not null default 0,
  conveyance        numeric(18,2) not null default 0,
  special_allowance numeric(18,2) not null default 0,
  other_allowances  numeric(18,2) not null default 0,

  pf_employee       numeric(18,2) not null default 0,
  pf_employer       numeric(18,2) not null default 0,
  esic_employee     numeric(18,2) not null default 0,
  esic_employer     numeric(18,2) not null default 0,
  professional_tax  numeric(18,2) not null default 0,

  revision_reason   text,
  approved_by       uuid references employees (id) on delete set null,
  approved_at       timestamptz,

  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  created_by        uuid references users (id) on delete set null,

  constraint salary_structures_period check (effective_to is null or effective_to >= effective_from)
);

create index idx_salary_structures_employee on salary_structures (employee_id, effective_from desc);
-- Salary periods for one employee must not overlap.
alter table salary_structures
  add constraint salary_structures_no_overlap
  exclude using gist (
    employee_id with =,
    daterange(effective_from, coalesce(effective_to, 'infinity'::date), '[]') with &&
  );

-- ═══════════════════════════════════════════════════════════════════════════
-- ATTENDANCE & LEAVE   (Ref: Phase 11)
-- ═══════════════════════════════════════════════════════════════════════════

create table attendance (
  id              uuid primary key default gen_random_uuid(),
  employee_id     uuid not null references employees (id) on delete cascade,
  attendance_date date not null,
  status          attendance_status not null,

  check_in_at     timestamptz,
  check_out_at    timestamptz,
  worked_minutes  integer check (worked_minutes is null or worked_minutes >= 0),

  -- Ref: Phase 11 §Attendance Sources; Phase 18 geo-tagged mobile attendance
  source          text not null default 'web_portal',
  check_in_latitude   numeric(10,7),
  check_in_longitude  numeric(10,7),
  check_out_latitude  numeric(10,7),
  check_out_longitude numeric(10,7),
  is_within_geofence  boolean,

  is_regularised  boolean not null default false,
  regularised_by  uuid references employees (id) on delete set null,
  regularisation_reason text,

  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),

  constraint attendance_source check (source in
    ('biometric','mobile_app','web_portal','manual','system')),
  constraint attendance_checkout_after_checkin check (
    check_out_at is null or check_in_at is null or check_out_at >= check_in_at)
);

create unique index uq_attendance_employee_date on attendance (employee_id, attendance_date);
create index idx_attendance_date on attendance (attendance_date);
create index idx_attendance_employee_month on attendance (employee_id, attendance_date desc);

create table leave_types (
  id                uuid primary key default gen_random_uuid(),
  company_id        uuid not null references companies (id) on delete restrict,
  code              text not null,
  name              text not null,
  annual_quota_days numeric(6,2),
  is_paid           boolean not null default true,
  carry_forward     boolean not null default false,
  max_carry_forward_days numeric(6,2),
  requires_document boolean not null default false,
  is_active         boolean not null default true,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create unique index uq_leave_types_code on leave_types (company_id, code);

create table leave_balances (
  id              uuid primary key default gen_random_uuid(),
  employee_id     uuid not null references employees (id) on delete cascade,
  leave_type_id   uuid not null references leave_types (id) on delete cascade,
  financial_year  text not null,           -- '2026-27'
  entitled_days   numeric(6,2) not null default 0,
  availed_days    numeric(6,2) not null default 0,
  carried_forward_days numeric(6,2) not null default 0,
  encashed_days   numeric(6,2) not null default 0,
  updated_at      timestamptz not null default now(),

  constraint leave_balances_non_negative check (
    entitled_days >= 0 and availed_days >= 0 and carried_forward_days >= 0)
);

create unique index uq_leave_balances on leave_balances (employee_id, leave_type_id, financial_year);

create table leave_requests (
  id              uuid primary key default gen_random_uuid(),
  employee_id     uuid not null references employees (id) on delete cascade,
  leave_type_id   uuid not null references leave_types (id) on delete restrict,
  from_date       date not null,
  to_date         date not null,
  days_count      numeric(6,2) not null check (days_count > 0),
  is_half_day     boolean not null default false,
  reason          text,
  document_id     uuid references documents (id) on delete set null,

  status          leave_status not null default 'pending',
  approved_by     uuid references employees (id) on delete set null,
  approved_at     timestamptz,
  rejection_reason text,

  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),

  constraint leave_requests_period check (to_date >= from_date)
);

create index idx_leave_requests_employee on leave_requests (employee_id, from_date desc);
create index idx_leave_requests_pending on leave_requests (status) where status = 'pending';

-- ═══════════════════════════════════════════════════════════════════════════
-- PAYROLL   (Ref: Phase 11 §Payroll Workflow)
-- ═══════════════════════════════════════════════════════════════════════════

create table payroll_runs (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid not null references companies (id) on delete restrict,
  period          text not null,               -- '2026-07'
  period_start    date not null,
  period_end      date not null,
  -- draft | processing | verified | approved | paid | cancelled
  status          text not null default 'draft',
  employee_count  integer not null default 0,
  gross_total     numeric(18,2) not null default 0,
  deduction_total numeric(18,2) not null default 0,
  net_total       numeric(18,2) not null default 0,
  verified_by     uuid references users (id) on delete set null,
  approved_by     uuid references users (id) on delete set null,
  approved_at     timestamptz,
  paid_on         date,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  created_by      uuid references users (id) on delete set null,

  constraint payroll_runs_status check (status in
    ('draft','processing','verified','approved','paid','cancelled')),
  constraint payroll_runs_period check (period_end >= period_start)
);

create unique index uq_payroll_runs_period on payroll_runs (company_id, period);

create table payslips (
  id                uuid primary key default gen_random_uuid(),
  payroll_run_id    uuid not null references payroll_runs (id) on delete cascade,
  employee_id       uuid not null references employees (id) on delete restrict,

  days_payable      numeric(6,2),
  days_lop          numeric(6,2) not null default 0,

  earnings_basic    numeric(18,2) not null default 0,
  earnings_hra      numeric(18,2) not null default 0,
  earnings_other    numeric(18,2) not null default 0,
  -- Incentives sourced from commission_earnings (rule_kind = employee_incentive)
  earnings_incentive numeric(18,2) not null default 0,
  gross_earnings    numeric(18,2) not null default 0,

  deduction_pf      numeric(18,2) not null default 0,
  deduction_esic    numeric(18,2) not null default 0,
  deduction_pt      numeric(18,2) not null default 0,
  deduction_tds     numeric(18,2) not null default 0,
  deduction_other   numeric(18,2) not null default 0,
  total_deductions  numeric(18,2) not null default 0,

  net_pay           numeric(18,2) not null default 0,
  document_id       uuid references documents (id) on delete set null,

  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),

  constraint payslips_net_math check (net_pay = gross_earnings - total_deductions)
);

create unique index uq_payslips on payslips (payroll_run_id, employee_id);
create index idx_payslips_employee on payslips (employee_id);

-- ═══════════════════════════════════════════════════════════════════════════
-- PERFORMANCE, TRAINING, EXIT   (Ref: Phase 11)
-- ═══════════════════════════════════════════════════════════════════════════

create table employee_targets (
  id              uuid primary key default gen_random_uuid(),
  employee_id     uuid not null references employees (id) on delete cascade,
  period          text not null,
  period_start    date not null,
  period_end      date not null,
  product_id      uuid references products (id) on delete set null,

  target_logins       integer,
  target_sanctions    integer,
  target_disbursements integer,
  target_disbursed_amount numeric(18,2),
  target_revenue      numeric(18,2),

  achieved_logins       integer not null default 0,
  achieved_sanctions    integer not null default 0,
  achieved_disbursements integer not null default 0,
  achieved_disbursed_amount numeric(18,2) not null default 0,
  achieved_revenue      numeric(18,2) not null default 0,

  set_by          uuid references employees (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),

  constraint employee_targets_period check (period_end >= period_start)
);

create unique index uq_employee_targets on employee_targets (
  employee_id, period, coalesce(product_id, '00000000-0000-0000-0000-000000000000'::uuid));
create index idx_employee_targets_period on employee_targets (period_start, period_end);

create table performance_reviews (
  id              uuid primary key default gen_random_uuid(),
  employee_id     uuid not null references employees (id) on delete cascade,
  period          text not null,
  reviewer_id     uuid references employees (id) on delete set null,

  kpi_score       numeric(5,2) check (kpi_score is null or kpi_score between 0 and 100),
  behavioural_score numeric(5,2),
  overall_rating  smallint check (overall_rating is null or overall_rating between 1 and 5),
  strengths       text,
  improvements    text,
  reviewer_comments text,
  employee_comments text,

  -- draft | submitted | reviewed | acknowledged | closed
  status          text not null default 'draft',
  reviewed_at     timestamptz,
  acknowledged_at timestamptz,

  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),

  constraint performance_reviews_status check (status in
    ('draft','submitted','reviewed','acknowledged','closed'))
);

create unique index uq_performance_reviews on performance_reviews (employee_id, period);

create table training_programs (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid not null references companies (id) on delete restrict,
  code            text not null,
  name            text not null,
  description     text,
  -- Ref: Phase 11 §Training & Certification — mandatory programmes
  is_mandatory    boolean not null default false,
  -- Certification may gate handling a specific product.
  product_id      uuid references products (id) on delete set null,
  validity_months integer,
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create unique index uq_training_programs_code on training_programs (company_id, code);

create table employee_trainings (
  id                uuid primary key default gen_random_uuid(),
  employee_id       uuid not null references employees (id) on delete cascade,
  training_program_id uuid not null references training_programs (id) on delete restrict,
  -- assigned | in_progress | completed | expired | failed
  status            text not null default 'assigned',
  assigned_on       date not null default current_date,
  completed_on      date,
  score             numeric(5,2),
  -- bronze | silver | gold | platinum
  certification_level text,
  valid_until       date,
  certificate_document_id uuid references documents (id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),

  constraint employee_trainings_status check (status in
    ('assigned','in_progress','completed','expired','failed')),
  constraint employee_trainings_level check (certification_level is null or
    certification_level in ('bronze','silver','gold','platinum'))
);

create unique index uq_employee_trainings on employee_trainings (employee_id, training_program_id);
create index idx_employee_trainings_expiry on employee_trainings (valid_until)
  where status = 'completed' and valid_until is not null;

create table employee_transfers (
  id                    uuid primary key default gen_random_uuid(),
  employee_id           uuid not null references employees (id) on delete cascade,
  from_org_unit_id      uuid references org_units (id) on delete set null,
  to_org_unit_id        uuid references org_units (id) on delete set null,
  from_department_id    uuid references departments (id) on delete set null,
  to_department_id      uuid references departments (id) on delete set null,
  from_designation_id   uuid references designations (id) on delete set null,
  to_designation_id     uuid references designations (id) on delete set null,
  from_manager_id       uuid references employees (id) on delete set null,
  to_manager_id         uuid references employees (id) on delete set null,
  -- transfer | promotion | demotion | department_change
  transfer_type         text not null,
  effective_from        date not null,
  reason                text,
  status                approval_status not null default 'pending',
  approved_by           uuid references employees (id) on delete set null,
  approved_at           timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  created_by            uuid references users (id) on delete set null,

  constraint employee_transfers_type check (transfer_type in
    ('transfer','promotion','demotion','department_change'))
);

create index idx_employee_transfers_employee on employee_transfers (employee_id, effective_from desc);

create table employee_exits (
  id                    uuid primary key default gen_random_uuid(),
  employee_id           uuid not null unique references employees (id) on delete cascade,
  exit_type             exit_type not null,
  resignation_date      date,
  notice_period_days    integer,
  last_working_date     date,
  reason                text,

  -- Clearance chain (Ref: Phase 11 §Exit Workflow)
  manager_cleared       boolean not null default false,
  hr_cleared            boolean not null default false,
  finance_cleared       boolean not null default false,
  it_access_revoked     boolean not null default false,
  assets_returned       boolean not null default false,

  full_final_amount     numeric(18,2),
  full_final_paid_on    date,
  experience_letter_document_id uuid references documents (id) on delete set null,

  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  created_by            uuid references users (id) on delete set null
);

create index idx_employee_exits_date on employee_exits (last_working_date);
