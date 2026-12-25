-- 0082 — two permission-checked functions were declared STABLE but log refusals.
--
-- get_active_revenue_share_matrix() and compute_target_achievement() call
-- log_authorization_denial() (an INSERT) before raising PERMISSION_DENIED. Called
-- through PostgREST a STABLE function runs in a READ ONLY transaction, so for a
-- caller without permission the INSERT itself failed with
--   25006 "cannot execute INSERT in a read-only transaction"
-- and the refusal was neither logged nor reported properly. VOLATILE lets the
-- denial be recorded and the intended PERMISSION_DENIED error come back.
-- No behaviour change for callers who are allowed.
alter function get_active_revenue_share_matrix() volatile;
alter function compute_target_achievement(uuid) volatile;
-- ═══════════════════════════════════════════════════════════════════════════
-- 0083 — partner onboarding: a Branch Manager IS the BSM reviewer
-- ═══════════════════════════════════════════════════════════════════════════
-- Found while checking the NSM/RSM/BSM routing against the real role data:
-- channel-partner applications are routed to the BSM for the first review
-- (BSM → RSM → NSM → Head Office), but onb_has_role('bsm') matched only the
-- role code 'bsm' ("Business Sales Manager") — a catalog role nobody holds.
-- Every real branch-level manager holds 'branch_manager' ("Branch Sales
-- Manager"), the same organisational position (see 0076 for the identical fix
-- in resolve_sales_hierarchy). Result: no branch manager could see or review a
-- channel-partner application waiting at BSM level, so those applications could
-- only be moved by an Admin reassigning them by hand.
--
-- 'bsm' now matches either code, in both the permission check and the
-- notification fan-out. Other levels (rsm / nsm / zsm) are unchanged.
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
       and (r.code = p_code or (p_code = 'bsm' and r.code = 'branch_manager'))
       and r.is_active and r.deleted_at is null
       and ur.valid_from <= now()
       and (ur.valid_until is null or ur.valid_until > now())
  );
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
     where u.deleted_at is null and u.status = 'active'
       and (ro.code = p_role or (p_role = 'bsm' and ro.code = 'branch_manager'))
  loop
    perform onb_notify(r.id, p_title, p_body, p_url, p_entity);
  end loop;
end;
$$;
-- ═══════════════════════════════════════════════════════════════════════════
-- 0084 — EMPLOYEE MASTER, BANK MASTER WRITE ACCESS, LENDER INCOME CRITERIA
-- ═══════════════════════════════════════════════════════════════════════════
-- 1. employee_bank_accounts — the salary account. Phase 11 lists "Bank Details"
--    under the Employee Master's Financial Details and the joining checklist
--    asks for bank details and a cancelled cheque, but the employees table had
--    no place to keep them: the candidate's bank details stayed in
--    hr_candidate_sensitive forever and no payroll or HR screen could use them.
--    Readable only by the employee, HR (employees.edit), Payroll and Super Admin.
--
-- 2. Activation now carries the candidate's application form into the employee
--    record (date of birth, gender, marital status, emergency contact, addresses,
--    PAN, personal email) and creates the salary account — previously the
--    employee row held only what the login-creation step knew.
--
-- 3. Bank Master (lenders, lender_contacts, lender_products, lender_coverage) may
--    be maintained by the banking team (banking.edit), as the client's Master
--    Approval Matrix says "Bank Master — created by Banking Team". Super Admin /
--    settings.configure keep their access. (A maker-checker approval by Head –
--    Banking is NOT built; see docs/GAP-REGISTER.md.)
--
-- 4. lender_products.min_monthly_income — Phase 7's Lender Master lists "Income
--    Criteria" among a lender's policy details; the table had no column for it.
--
-- 5. employees may also be edited by holders of employees.edit (HR). Before, only
--    users.edit or Super Admin could write the table, so HR could not complete an
--    employee's record at all.
-- ═══════════════════════════════════════════════════════════════════════════

begin;

-- ── 1. employee_bank_accounts ───────────────────────────────────────────────
create table if not exists employee_bank_accounts (
  id                   uuid primary key default gen_random_uuid(),
  employee_id          uuid not null references employees (id) on delete cascade,
  account_holder_name  text not null,
  bank_name            text not null,
  branch_name          text,
  account_number       text not null,
  ifsc_code            text not null,
  account_type         text not null default 'savings',
  is_primary           boolean not null default true,
  is_verified          boolean not null default false,
  verified_by          uuid references users (id) on delete set null,
  verified_at          timestamptz,
  verification_note    text,
  is_active            boolean not null default true,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  created_by           uuid references users (id) on delete set null,
  updated_by           uuid references users (id) on delete set null,
  deleted_at           timestamptz,
  constraint employee_bank_account_number_format check (account_number ~ '^[0-9]{6,20}$'),
  constraint employee_bank_ifsc_format check (ifsc_code ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
  constraint employee_bank_type check (account_type in ('savings','current','salary','other')),
  constraint employee_bank_verified_consistency check (not is_verified or verified_at is not null)
);

-- one primary salary account per employee
create unique index if not exists uq_employee_bank_primary
  on employee_bank_accounts (employee_id) where is_primary and is_active and deleted_at is null;
create index if not exists idx_employee_bank_employee on employee_bank_accounts (employee_id) where deleted_at is null;

drop trigger if exists trg_employee_bank_updated_at on employee_bank_accounts;
create trigger trg_employee_bank_updated_at before update on employee_bank_accounts
  for each row execute function app_set_updated_at();

alter table employee_bank_accounts enable row level security;

drop policy if exists employee_bank_read on employee_bank_accounts;
create policy employee_bank_read on employee_bank_accounts for select to authenticated
  using (
    (select is_super_admin())
    or employee_id = (select auth_employee_id())
    or (select has_permission('employees', 'edit'))
    or (select has_permission('payroll', 'view'))
  );

drop policy if exists employee_bank_write on employee_bank_accounts;
create policy employee_bank_write on employee_bank_accounts for all to authenticated
  using ((select is_super_admin()) or (select has_permission('employees', 'edit')) or (select has_permission('payroll', 'edit')))
  with check ((select is_super_admin()) or (select has_permission('employees', 'edit')) or (select has_permission('payroll', 'edit')));

revoke all on employee_bank_accounts from anon;
revoke truncate, references, trigger on employee_bank_accounts from authenticated;
grant select, insert, update, delete on employee_bank_accounts to authenticated;

-- ── 5. HR may complete the employee record ──────────────────────────────────
drop policy if exists employees_admin_write on employees;
create policy employees_admin_write on employees for all to authenticated
  using ((select is_super_admin()) or (select has_permission('users', 'edit')) or (select has_permission('employees', 'edit')))
  with check ((select is_super_admin()) or (select has_permission('users', 'edit')) or (select has_permission('employees', 'edit')));

-- ── 3. Bank Master write access for the banking team ────────────────────────
do $$
declare t text;
begin
  foreach t in array array['lenders','lender_contacts','lender_products','lender_coverage'] loop
    execute format('drop policy if exists %I on %I', t || '_admin_write', t);
    execute format(
      'create policy %I on %I for all to authenticated '
      'using ((select is_super_admin()) or (select has_permission(''settings'',''configure'')) or (select has_permission(''banking'',''edit''))) '
      'with check ((select is_super_admin()) or (select has_permission(''settings'',''configure'')) or (select has_permission(''banking'',''edit'')))',
      t || '_admin_write', t);
  end loop;
end $$;

-- ── 4. Lender income criteria ───────────────────────────────────────────────
alter table lender_products add column if not exists min_monthly_income numeric(14,2);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'lender_products_min_income_check') then
    alter table lender_products add constraint lender_products_min_income_check
      check (min_monthly_income is null or min_monthly_income >= 0);
  end if;
end $$;

-- ── 2. Candidate → employee record at activation ────────────────────────────
create or replace function hr_copy_candidate_to_employee(p_candidate uuid, p_employee uuid)
returns void
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  c hr_candidates;
  f jsonb;
  s jsonb;
  k text;
  v_dob date; v_gender gender_type; v_marital marital_status_type;
  v_pan text; v_holder text; v_bank text; v_acct text; v_ifsc text; v_type text;
  v_addr text;
begin
  select * into c from hr_candidates where id = p_candidate;
  if not found then return; end if;
  select coalesce(data, '{}'::jsonb) into s from hr_candidate_sensitive where candidate_id = p_candidate;
  f := coalesce(c.form_data, '{}'::jsonb) || coalesce(s, '{}'::jsonb);

  -- Each field is validated before it is copied, so one malformed answer can
  -- never block the activation: it is simply left for HR to complete.
  if (f->>'dob') ~ '^\d{4}-\d{2}-\d{2}$' then
    begin v_dob := (f->>'dob')::date; exception when others then v_dob := null; end;
  end if;
  begin v_gender := lower(replace(f->>'gender', ' ', '_'))::gender_type; exception when others then v_gender := null; end;
  begin v_marital := lower(f->>'marital_status')::marital_status_type; exception when others then v_marital := null; end;
  v_pan := upper(nullif(trim(f->>'pan'), ''));
  if v_pan !~ '^[A-Z]{5}[0-9]{4}[A-Z]$' then v_pan := null; end if;
  v_addr := nullif(trim(concat_ws(', ', nullif(f->>'current_address',''), nullif(f->>'current_city',''), nullif(f->>'current_state',''), nullif(f->>'current_pin',''))), '');

  update employees set
    date_of_birth = coalesce(date_of_birth, v_dob),
    gender = coalesce(gender, v_gender),
    marital_status = coalesce(marital_status, v_marital),
    personal_email = coalesce(personal_email, nullif(lower(trim(c.email)), '')),
    emergency_contact_name = coalesce(emergency_contact_name, nullif(f->>'emergency_person','')),
    emergency_contact_phone = coalesce(emergency_contact_phone, nullif(regexp_replace(coalesce(f->>'emergency_phone',''), '\D', '', 'g'), '')),
    current_address = coalesce(current_address, v_addr),
    permanent_address = coalesce(permanent_address, nullif(f->>'permanent_address','')),
    pan = coalesce(pan, v_pan)
  where id = p_employee;

  v_holder := nullif(trim(f->>'bank_holder'), '');
  v_bank   := nullif(trim(f->>'bank_name'), '');
  v_acct   := regexp_replace(coalesce(f->>'bank_account',''), '\D', '', 'g');
  v_ifsc   := upper(nullif(trim(f->>'bank_ifsc'), ''));
  v_type   := lower(coalesce(nullif(trim(f->>'bank_type'),''), 'savings'));
  if v_type not in ('savings','current','salary','other') then v_type := 'other'; end if;

  if v_holder is not null and v_bank is not null and v_acct ~ '^[0-9]{6,20}$' and v_ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'
     and not exists (select 1 from employee_bank_accounts where employee_id = p_employee and deleted_at is null) then
    insert into employee_bank_accounts (employee_id, account_holder_name, bank_name, branch_name, account_number, ifsc_code, account_type)
    values (p_employee, v_holder, v_bank, nullif(trim(f->>'bank_branch'),''), v_acct, v_ifsc, v_type);
  end if;
exception when others then
  -- Never let the copy stop an activation; HR can complete the record by hand.
  raise warning 'hr_copy_candidate_to_employee: % (candidate %)', sqlerrm, p_candidate;
end;
$$;
revoke all on function hr_copy_candidate_to_employee(uuid, uuid) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.hr_activate_complete(p_id uuid, p_user_email text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$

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

  perform hr_copy_candidate_to_employee(p_id, v_emp);
  perform hr_log('candidate', p_id, 'activated', 'ready_for_login', 'active', 'Employee ID ' || c.employee_code);

  perform onb_notify(v_user, 'Welcome to Borofirst', 'Your Employee ID is ' || c.employee_code || '.', '/dashboard', p_id);

  return c.employee_code;

end;

$function$;

commit;
