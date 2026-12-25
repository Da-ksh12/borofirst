-- 0092 — Every permission in the Roles window now does something.
--
-- Before: 68 of the 168 permissions were ticks that nothing checked, "Department"
-- scope behaved like "Branch", and salary tables opened with plain HR access.
-- After: each remaining permission is checked by the database (the screens
-- mirror it), seven permissions with no job of their own are retired, and
-- nobody loses anything they can do today: wherever a tick starts to matter,
-- the roles that could already do the thing are given that tick (section 8).
--
-- Safe to run more than once. It adds rules on top of the existing ones
-- (permissive policies are ORed, restrictive ones ANDed, guards are triggers).
-- Existing function bodies are untouched except can_access_case,
-- can_manage_invoices and three finance functions patched in section 5.

-- ── 1. Marker, so the website knows these rules are installed ────────────────
create or replace function public.permission_wiring_version()
returns integer language sql immutable as $$ select 1 $$;
revoke execute on function public.permission_wiring_version() from public, anon;
grant execute on function public.permission_wiring_version() to authenticated, service_role;

-- ── 2. Helpers ───────────────────────────────────────────────────────────────
-- "May this person do it?" Also true for background jobs (nobody signed in) and
-- for Super Admin, so system work and administrators are never blocked.
create or replace function public.perm_ok(p_resource text, p_action text)
returns boolean language sql stable security definer set search_path = pg_catalog, public as $$
  select auth.uid() is null or is_super_admin() or has_permission(p_resource, p_action)
$$;
revoke execute on function public.perm_ok(text, text) from public, anon;
grant execute on function public.perm_ok(text, text) to authenticated, service_role;

create or replace function public.assert_can_any(p_codes text[])
returns void language plpgsql stable security definer set search_path = pg_catalog, public as $$
declare c text;
begin
  if auth.uid() is null or is_super_admin() then return; end if;
  foreach c in array p_codes loop
    if has_permission(split_part(c, '.', 1), split_part(c, '.', 2)) then return; end if;
  end loop;
  raise exception 'You do not have permission to see these figures.' using errcode = '42501';
end $$;
revoke execute on function public.assert_can_any(text[]) from public, anon;
grant execute on function public.assert_can_any(text[]) to authenticated, service_role;

-- Creates (or replaces) one row rule; skips tables that do not exist here.
create or replace function public.perm_policy(
  p_table text, p_name text, p_cmd text, p_using text, p_check text default null, p_restrictive boolean default false)
returns void language plpgsql as $$
begin
  if to_regclass('public.' || p_table) is null then return; end if;
  execute format('drop policy if exists %I on public.%I', p_name, p_table);
  execute format('create policy %I on public.%I as %s for %s to authenticated %s %s',
    p_name, p_table, case when p_restrictive then 'restrictive' else 'permissive' end, p_cmd,
    case when p_using is not null then 'using (' || p_using || ')' else '' end,
    case when p_check is not null then 'with check (' || p_check || ')' else '' end);
end $$;

-- Gives `p_new` to every role that holds any of `p_if_any`, so nothing is lost.
create or replace function public.perm_backfill(p_new text, p_if_any text[], p_principal text default null)
returns void language plpgsql as $$
begin
  insert into role_permissions (role_id, permission_id)
  select r.id, np.id
    from roles r
    join permissions np on np.code = p_new
   where r.deleted_at is null and r.code <> 'super_admin'
     and (p_principal is null or r.principal_type::text = p_principal)
     and exists (select 1 from role_permissions rp join permissions p on p.id = rp.permission_id
                  where rp.role_id = r.id and p.code = any (p_if_any))
  on conflict do nothing;
end $$;

-- Adds an alternative permission inside an existing function, leaving the rest
-- of the function (including earlier guards) as it is.
create or replace function public.perm_patch_function(p_proc text, p_pattern text, p_replacement text, p_marker text)
returns void language plpgsql as $$
declare v_oid regprocedure; def text; patched text;
begin
  v_oid := to_regprocedure(p_proc);
  if v_oid is null then return; end if;
  def := pg_get_functiondef(v_oid);
  if position(p_marker in def) > 0 then return; end if;
  patched := regexp_replace(def, p_pattern, p_replacement, 'g');
  if patched is distinct from def then execute patched; end if;
end $$;

-- ── 3. Department scope really means "my department" ─────────────────────────
-- Same rule as before, plus: rows assigned to someone in the caller's own
-- department. It only ever widens what a Department-scope role could see.
create or replace function public.can_access_case(
  p_assigned_employee_id uuid, p_org_unit_id uuid, p_partner_id uuid, p_customer_id uuid)
returns boolean language sql stable security definer set search_path = pg_catalog, public as $$
  select
    is_super_admin()
    or auth_scope_level() = 'company'
    or (auth_scope_level() in ('branch','department')
        and p_org_unit_id = any (auth_org_unit_scope()))
    or (auth_scope_level() = 'department'
        and p_assigned_employee_id is not null
        and auth_department_id() is not null
        and exists (select 1 from employees e
                     where e.id = p_assigned_employee_id and e.department_id = auth_department_id()))
    or (auth_scope_level() in ('team','branch','department')
        and p_assigned_employee_id = any (auth_team_scope()))
    or (p_assigned_employee_id is not null
        and p_assigned_employee_id = auth_employee_id())
    or (p_partner_id is not null
        and p_partner_id = any (auth_partner_scope()))
    or (p_customer_id is not null
        and p_customer_id = auth_customer_id());
$$;

-- ── 4. Rules that GRANT: a tick opens something an older tick also opened ────
do $$
declare t text;
  v_master text[] := array['states','districts','cities','pincodes','constitutions','occupations','industries',
    'property_types','income_programs','lead_sources','campaigns','document_categories','document_types','holidays',
    'working_hours','reason_codes','product_categories','products','product_variants','eligibility_parameters',
    'eligibility_rules','document_requirements','lenders','lender_contacts','lender_products','lender_coverage',
    'partner_categories','leave_types','training_programs','ticket_categories','notification_templates',
    'lead_score_parameters','compliance_requirements','panel_vendors','designations'];
begin
  -- Finance: invoices and ledger read rights
  foreach t in array array['invoices','invoice_lines','credit_notes','lender_receipts','receipt_allocations'] loop
    perform perm_policy(t, 'wp_' || t || '_invoices_view', 'select', '(select has_permission(''invoices'',''view''))');
  end loop;
  foreach t in array array['journal_entries','journal_lines'] loop
    perform perm_policy(t, 'wp_' || t || '_ledger_view', 'select', '(select has_permission(''ledger'',''view''))');
  end loop;

  -- Communication logs, follow-ups, loan-file queries: wider reading
  perform perm_policy('activities', 'wp_activities_view', 'select', '(select has_permission(''activities'',''view''))');
  perform perm_policy('followups', 'wp_followups_view', 'select', '(select has_permission(''followups'',''view''))');
  perform perm_policy('application_queries', 'wp_queries_view', 'select', '(select has_permission(''queries'',''view''))');
  perform perm_policy('application_query_responses', 'wp_query_responses_view', 'select', '(select has_permission(''queries'',''view''))');

  -- HR: attendance, leave, adding records, approving
  perform perm_policy('attendance', 'wp_attendance_view', 'select', '(select has_permission(''attendance'',''view''))');
  perform perm_policy('attendance', 'wp_attendance_insert', 'insert', null,
    '(select has_permission(''attendance'',''edit'')) or (select has_permission(''hr'',''create''))');
  perform perm_policy('attendance', 'wp_attendance_update', 'update',
    '(select has_permission(''attendance'',''edit''))', '(select has_permission(''attendance'',''edit''))');
  perform perm_policy('leave_requests', 'wp_leave_requests_view', 'select', '(select has_permission(''leave'',''view''))');
  perform perm_policy('leave_balances', 'wp_leave_balances_view', 'select', '(select has_permission(''leave'',''view''))');
  perform perm_policy('leave_requests', 'wp_leave_requests_decide', 'update',
    '(select has_permission(''leave'',''approve'')) or (select has_permission(''hr'',''approve''))',
    '(select has_permission(''leave'',''approve'')) or (select has_permission(''hr'',''approve''))');
  foreach t in array array['candidates','job_requisitions','interviews','performance_reviews','employee_exits',
                           'employee_trainings','employee_transfers','leave_balances'] loop
    perform perm_policy(t, 'wp_' || t || '_hr_create', 'insert', null, '(select has_permission(''hr'',''create''))');
  end loop;
  perform perm_policy('employee_transfers', 'wp_employee_transfers_hr_approve', 'update',
    '(select has_permission(''hr'',''approve''))', '(select has_permission(''hr'',''approve''))');
  perform perm_policy('expenses', 'wp_expenses_claims_hr_approve', 'update',
    'is_claim and (select has_permission(''hr'',''approve''))', 'is_claim and (select has_permission(''hr'',''approve''))');

  -- Payroll: the payroll ticks work on their own, not only next to hr.view / hr.edit
  foreach t in array array['salary_structures','payslips','payroll_runs'] loop
    perform perm_policy(t, 'wp_' || t || '_payroll_view', 'select', '(select has_permission(''payroll'',''view''))');
  end loop;
  foreach t in array array['salary_structures','payslips'] loop
    perform perm_policy(t, 'wp_' || t || '_payroll_edit', 'all', '(select has_permission(''payroll'',''edit''))', '(select has_permission(''payroll'',''edit''))');
  end loop;
  perform perm_policy('payroll_runs', 'wp_payroll_runs_payroll_edit', 'all',
    '(select has_permission(''payroll'',''edit'')) or (select has_permission(''payroll'',''approve''))',
    '(select has_permission(''payroll'',''edit'')) or (select has_permission(''payroll'',''approve''))');

  -- KYC: approving or rejecting works with its own tick (kyc.edit is for recording the checks)
  perform perm_policy('customer_kyc', 'wp_kyc_decide', 'update',
    '(select has_permission(''kyc'',''approve'')) or (select has_permission(''kyc'',''reject''))',
    '(select has_permission(''kyc'',''approve'')) or (select has_permission(''kyc'',''reject''))');

  -- Branches, regions, departments, designations
  perform perm_policy('org_units', 'wp_org_units_create', 'insert', null, '(select has_permission(''org_units'',''create''))');
  perform perm_policy('org_units', 'wp_org_units_edit', 'update', '(select has_permission(''org_units'',''edit''))', '(select has_permission(''org_units'',''edit''))');
  perform perm_policy('org_units', 'wp_org_units_delete', 'delete', '(select has_permission(''org_units'',''delete''))');
  foreach t in array array['departments','designations'] loop
    perform perm_policy(t, 'wp_' || t || '_create', 'insert', null, '(select has_permission(''departments'',''create''))');
    perform perm_policy(t, 'wp_' || t || '_edit', 'update', '(select has_permission(''departments'',''edit''))', '(select has_permission(''departments'',''edit''))');
    perform perm_policy(t, 'wp_' || t || '_delete', 'delete', '(select has_permission(''departments'',''delete''))');
  end loop;

  -- removing (hiding) a branch, department or designation
  perform perm_policy('org_units', 'wp_org_units_delete_soft', 'update', '(select has_permission(''org_units'',''delete''))', '(select has_permission(''org_units'',''delete''))');
  foreach t in array array['departments','designations'] loop
    perform perm_policy(t, 'wp_' || t || '_delete_soft', 'update', '(select has_permission(''departments'',''delete''))', '(select has_permission(''departments'',''delete''))');
  end loop;

  -- Roles: create and delete without needing the administrator key
  perform perm_policy('roles', 'wp_roles_create', 'insert', null, '(select has_permission(''roles'',''create'')) and not is_system');
  perform perm_policy('roles', 'wp_roles_delete', 'update', '(select has_permission(''roles'',''delete'')) and not is_system', '(select has_permission(''roles'',''delete'')) and not is_system');
  -- and creating a role needs the roles.create tick, even for the administrator key
  perform perm_policy('roles', 'wp_roles_need_create', 'insert', null, '(select is_super_admin()) or (select has_permission(''roles'',''create''))', true);

  -- Integrations and master lists
  perform perm_policy('integrations', 'wp_integrations_view', 'select',
    '(select has_permission(''integrations'',''view'')) or (select has_permission(''integrations'',''configure''))');
  perform perm_policy('integrations', 'wp_integrations_configure', 'all',
    '(select has_permission(''integrations'',''configure''))', '(select has_permission(''integrations'',''configure''))');
  foreach t in array v_master loop
    perform perm_policy(t, 'wp_' || t || '_masters', 'all',
      '(select has_permission(''masters'',''configure''))', '(select has_permission(''masters'',''configure''))');
  end loop;
end $$;

-- ── 5. Finance functions: the finer ticks are accepted next to financials.edit ─
create or replace function public.can_manage_invoices()
returns boolean language sql stable security definer set search_path = pg_catalog, public as $$
  select is_super_admin() or has_permission('financials', 'edit') or has_permission('invoices', 'create')
      or has_permission('invoices', 'approve') or has_permission('invoices', 'edit')
$$;

select perm_patch_function('public.record_adjustment(text,text,numeric,text,uuid,uuid)',
  'has_permission\(\s*''financials''\s*,\s*''edit''\s*\)',
  '(has_permission(''financials'',''edit'') or has_permission(''ledger'',''create''))', 'has_permission(''ledger'',''create'')');
select perm_patch_function('public.reverse_journal_entry(uuid,text)',
  'has_permission\(\s*''financials''\s*,\s*''edit''\s*\)',
  '(has_permission(''financials'',''edit'') or has_permission(''ledger'',''approve''))', 'has_permission(''ledger'',''approve'')');
select perm_patch_function('public.ledger_entries(date,date,text,integer)',
  'assert_can\(\s*''financials''\s*,\s*''view''\s*\)',
  'assert_can_any(array[''financials.view'',''ledger.view''])', 'ledger.view');

-- ── 6. Rules that LIMIT: the tick now decides, and the roles that could do it ─
--       already get the tick in section 8, so nothing changes on day one.
do $$
declare t text;
begin
  -- Staff logging a call, follow-up or ticket needs the matching tick
  perform perm_policy('activities', 'wp_activities_need_create', 'insert', null,
    '(select is_super_admin()) or (select has_permission(''activities'',''create'')) or (select auth_is_outsider())', true);
  perform perm_policy('followups', 'wp_followups_need_create', 'insert', null,
    '(select is_super_admin()) or (select has_permission(''followups'',''create''))', true);
  perform perm_policy('followups', 'wp_followups_need_edit', 'update',
    '(select is_super_admin()) or (select has_permission(''followups'',''edit''))',
    '(select is_super_admin()) or (select has_permission(''followups'',''edit''))', true);
  perform perm_policy('followups', 'wp_followups_need_edit_del', 'delete',
    '(select is_super_admin()) or (select has_permission(''followups'',''edit''))', null, true);
  perform perm_policy('tickets', 'wp_tickets_need_create', 'insert', null,
    '(select is_super_admin()) or (select has_permission(''tickets'',''create'')) or (select auth_is_outsider())', true);

  -- Salary: opened by payroll.view (and your own payslip), changed by payroll.edit / approve
  perform perm_policy('salary_structures', 'wp_salary_need_view', 'select',
    '(select is_super_admin()) or (select has_permission(''payroll'',''view'')) or employee_id = (select auth_employee_id())', null, true);
  perform perm_policy('payslips', 'wp_payslips_need_view', 'select',
    '(select is_super_admin()) or (select has_permission(''payroll'',''view'')) or employee_id = (select auth_employee_id())', null, true);
  perform perm_policy('payroll_runs', 'wp_payroll_runs_need_view', 'select',
    '(select is_super_admin()) or (select has_permission(''payroll'',''view''))', null, true);
  foreach t in array array['salary_structures','payslips'] loop
    perform perm_policy(t, 'wp_' || t || '_need_edit_i', 'insert', null, '(select is_super_admin()) or (select has_permission(''payroll'',''edit''))', true);
    perform perm_policy(t, 'wp_' || t || '_need_edit_u', 'update', '(select is_super_admin()) or (select has_permission(''payroll'',''edit''))', '(select is_super_admin()) or (select has_permission(''payroll'',''edit''))', true);
    perform perm_policy(t, 'wp_' || t || '_need_edit_d', 'delete', '(select is_super_admin()) or (select has_permission(''payroll'',''edit''))', null, true);
  end loop;
  perform perm_policy('payroll_runs', 'wp_payroll_runs_need_edit_i', 'insert', null,
    '(select is_super_admin()) or (select has_permission(''payroll'',''edit'')) or (select has_permission(''payroll'',''approve''))', true);
  perform perm_policy('payroll_runs', 'wp_payroll_runs_need_edit_u', 'update',
    '(select is_super_admin()) or (select has_permission(''payroll'',''edit'')) or (select has_permission(''payroll'',''approve''))',
    '(select is_super_admin()) or (select has_permission(''payroll'',''edit'')) or (select has_permission(''payroll'',''approve''))', true);
  perform perm_policy('payroll_runs', 'wp_payroll_runs_need_edit_d', 'delete',
    '(select is_super_admin()) or (select has_permission(''payroll'',''edit''))', null, true);

  -- Deleting: a person who may only edit can no longer remove a record
  perform perm_policy('customers', 'wp_customers_delete', 'update',
    '(select has_permission(''customers'',''delete'')) and (select can_access_case(relationship_manager_id, org_unit_id, source_partner_id, id))',
    '(select has_permission(''customers'',''delete''))');
  perform perm_policy('leads', 'wp_leads_delete_soft', 'update',
    '(select has_permission(''leads'',''delete'')) and (select can_access_case(assigned_to_id, org_unit_id, partner_id, customer_id))',
    '(select has_permission(''leads'',''delete''))');
  perform perm_policy('documents', 'wp_documents_delete', 'update',
    '(select has_permission(''documents'',''delete'')) and can_view_document(customer_id, partner_id, employee_id, id)',
    '(select has_permission(''documents'',''delete''))');
  perform perm_policy('partners', 'wp_partners_delete', 'update',
    '(select has_permission(''partners'',''delete'')) and (select has_permission(''partners'',''view''))',
    '(select has_permission(''partners'',''delete''))');
  perform perm_policy('properties', 'wp_properties_delete', 'update',
    '(select has_permission(''properties'',''delete'')) and (select has_permission(''properties'',''view''))',
    '(select has_permission(''properties'',''delete''))');
  perform perm_policy('employees', 'wp_employees_delete', 'update',
    '(select has_permission(''employees'',''delete'')) and id is distinct from (select auth_employee_id()) and ((select auth_scope_level()) = ''company'' or id in (select unnest(auth_team_scope())) or org_unit_id in (select unnest(auth_org_unit_scope())) or (select has_permission(''users'',''view'')))',
    '(select has_permission(''employees'',''delete''))');
  perform perm_policy('users', 'wp_users_delete', 'update',
    '(select has_permission(''users'',''delete'')) and id is distinct from (select auth_user_id()) and not exists (select 1 from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = users.id and r.code = ''super_admin'')',
    '(select has_permission(''users'',''delete''))');
  perform perm_policy('performance_targets', 'wp_targets_delete', 'update',
    '(select has_permission(''targets'',''delete'')) and status in (''draft'',''cancelled'')',
    '(select has_permission(''targets'',''delete''))');
end $$;

-- ── 7. Guards on single changes (triggers) ───────────────────────────────────
create or replace function public.trg_queries_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    if not perm_ok('queries', 'create') then
      raise exception 'You do not have permission to raise queries.' using errcode = '42501';
    end if;
    if (new.assigned_to_id is not null or new.assigned_department_id is not null) and not perm_ok('queries', 'assign') then
      raise exception 'You do not have permission to assign queries.' using errcode = '42501';
    end if;
  else
    if (new.assigned_to_id is distinct from old.assigned_to_id
        or new.assigned_department_id is distinct from old.assigned_department_id) and not perm_ok('queries', 'assign') then
      raise exception 'You do not have permission to assign queries.' using errcode = '42501';
    end if;
    if new.status is distinct from old.status and new.status::text in ('responded', 'resolved', 'closed')
       and not perm_ok('queries', 'edit') then
      raise exception 'You do not have permission to answer or close queries.' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

create or replace function public.trg_query_responses_guard() returns trigger language plpgsql as $$
begin
  if not perm_ok('queries', 'edit') then
    raise exception 'You do not have permission to answer queries.' using errcode = '42501';
  end if;
  return new;
end $$;

create or replace function public.trg_kyc_guard() returns trigger language plpgsql as $$
begin
  -- someone who may only decide (not record checks) can change nothing but the decision
  if not perm_ok('kyc', 'edit')
     and (to_jsonb(new) - 'status' - 'reviewed_at' - 'reviewed_by' - 'approved_at' - 'approved_by' - 'rejection_reason_id' - 'rejection_notes' - 'updated_at' - 'updated_by')
         is distinct from
         (to_jsonb(old) - 'status' - 'reviewed_at' - 'reviewed_by' - 'approved_at' - 'approved_by' - 'rejection_reason_id' - 'rejection_notes' - 'updated_at' - 'updated_by') then
    raise exception 'You may only approve or reject, not change the checks.' using errcode = '42501';
  end if;
  if new.status is distinct from old.status then
    if new.status::text = 'approved' and not perm_ok('kyc', 'approve') then
      raise exception 'You do not have permission to approve KYC.' using errcode = '42501';
    elsif new.status::text = 'rejected' and not perm_ok('kyc', 'reject') then
      raise exception 'You do not have permission to reject KYC.' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

create or replace function public.trg_documents_guard() returns trigger language plpgsql as $$
begin
  if new.status is distinct from old.status and new.status::text = 'rejected' and not perm_ok('documents', 'reject') then
    raise exception 'You do not have permission to reject documents.' using errcode = '42501';
  end if;
  return new;
end $$;

create or replace function public.trg_invoices_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    if not (perm_ok('financials', 'edit') or has_permission('invoices', 'create')) then
      raise exception 'You do not have permission to create invoices.' using errcode = '42501';
    end if;
  elsif new.status is distinct from old.status then
    if new.status::text in ('raised', 'cancelled') and not (perm_ok('financials', 'edit') or has_permission('invoices', 'approve')) then
      raise exception 'You do not have permission to approve or cancel invoices.' using errcode = '42501';
    elsif new.status::text in ('paid', 'partially_paid') and not (perm_ok('financials', 'edit') or has_permission('invoices', 'edit')) then
      raise exception 'You do not have permission to record invoice payments.' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

create or replace function public.trg_credit_notes_guard() returns trigger language plpgsql as $$
begin
  if not (perm_ok('financials', 'edit') or has_permission('invoices', 'create')) then
    raise exception 'You do not have permission to issue credit notes.' using errcode = '42501';
  end if;
  return new;
end $$;

create or replace function public.trg_payroll_runs_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and new.status is distinct from old.status then
    if new.status::text = 'approved' and not perm_ok('payroll', 'approve') then
      raise exception 'You do not have permission to approve payroll.' using errcode = '42501';
    elsif new.status::text <> 'approved' and not perm_ok('payroll', 'edit') then
      raise exception 'You do not have permission to change payroll.' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

create or replace function public.trg_tickets_guard() returns trigger language plpgsql as $$
begin
  if (tg_op = 'INSERT' and new.assigned_to_id is not null)
     or (tg_op = 'UPDATE' and new.assigned_to_id is distinct from old.assigned_to_id) then
    if not perm_ok('tickets', 'assign') and not auth_is_outsider() then
      raise exception 'You do not have permission to assign tickets.' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

-- Removing a record needs the delete tick, and a delete-only person may change nothing else.
create or replace function public.trg_soft_delete_guard() returns trigger language plpgsql as $$
declare v_res text := tg_argv[0]; v_alt text := tg_argv[1];
begin
  if new.deleted_at is not null and old.deleted_at is null then
    if not perm_ok(v_res, 'delete') then
      raise exception 'You do not have permission to delete this record.' using errcode = '42501';
    end if;
    if (to_jsonb(new) - 'deleted_at' - 'updated_at' - 'updated_by' - 'status' - 'is_active')
       is distinct from (to_jsonb(old) - 'deleted_at' - 'updated_at' - 'updated_by' - 'status' - 'is_active')
       and not (perm_ok(v_res, 'edit') or (v_alt is not null and perm_ok(v_alt, 'edit'))) then
      raise exception 'Deleting does not allow other changes.' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

-- Removing an employee also switches their login off (they have left).
create or replace function public.trg_employee_removed() returns trigger language plpgsql security definer
set search_path = pg_catalog, public as $$
begin
  if new.deleted_at is not null and old.deleted_at is null and new.user_id is not null then
    update users set status = 'inactive'
     where id = new.user_id and status <> 'inactive'
       and not exists (select 1 from user_roles ur join roles r on r.id = ur.role_id where ur.user_id = users.id and r.code = 'super_admin');
  end if;
  return new;
end $$;

-- Only a Super Admin gives or changes a system role (closes a direct-API gap).
create or replace function public.trg_user_roles_guard() returns trigger language plpgsql security definer
set search_path = pg_catalog, public as $$
declare v_system boolean; v_code text;
begin
  if auth.uid() is null or is_super_admin() then return new; end if;
  select r.is_system, r.code into v_system, v_code from roles r where r.id = new.role_id;
  if coalesce(v_system, false) or v_code = 'super_admin' then
    raise exception 'Only a Super Admin can give or change a system role.' using errcode = '42501';
  end if;
  return new;
end $$;

do $$
declare r record;
begin
  for r in select * from (values
      ('application_queries',          'trg_queries_guard',         'before insert or update', null, null),
      ('application_query_responses',  'trg_query_responses_guard', 'before insert',           null, null),
      ('customer_kyc',                 'trg_kyc_guard',             'before update',           null, null),
      ('documents',                    'trg_documents_guard',       'before update',           null, null),
      ('invoices',                     'trg_invoices_guard',        'before insert or update', null, null),
      ('credit_notes',                 'trg_credit_notes_guard',    'before insert',           null, null),
      ('payroll_runs',                 'trg_payroll_runs_guard',    'before update',           null, null),
      ('tickets',                      'trg_tickets_guard',         'before insert or update', null, null),
      ('user_roles',                   'trg_user_roles_guard',      'before insert or update', null, null),
      ('customers',                    'trg_soft_delete_guard',     'before update', 'customers', null),
      ('leads',                        'trg_soft_delete_guard',     'before update', 'leads', null),
      ('documents',                    'trg_soft_delete_guard',     'before update', 'documents', null),
      ('partners',                     'trg_soft_delete_guard',     'before update', 'partners', null),
      ('properties',                   'trg_soft_delete_guard',     'before update', 'properties', null),
      ('employees',                    'trg_soft_delete_guard',     'before update', 'employees', 'users'),
      ('users',                        'trg_soft_delete_guard',     'before update', 'users', null),
      ('performance_targets',          'trg_soft_delete_guard',     'before update', 'targets', null),
      ('roles',                        'trg_soft_delete_guard',     'before update', 'roles', null),
      ('departments',                  'trg_soft_delete_guard',     'before update', 'departments', null),
      ('designations',                 'trg_soft_delete_guard',     'before update', 'departments', null),
      ('org_units',                    'trg_soft_delete_guard',     'before update', 'org_units', null)
    ) as v(tbl, fn, ev, arg1, arg2)
  loop
    continue when to_regclass('public.' || r.tbl) is null;
    execute format('drop trigger if exists %I on public.%I', 'wp_' || r.fn || '_' || coalesce(r.arg1, r.tbl), r.tbl);
    execute format('create trigger %I %s on public.%I for each row execute function public.%I(%s)',
      'wp_' || r.fn || '_' || coalesce(r.arg1, r.tbl), r.ev, r.tbl, r.fn,
      case when r.arg1 is null then '' when r.arg2 is null then quote_literal(r.arg1)
           else quote_literal(r.arg1) || ',' || quote_literal(r.arg2) end);
  end loop;
end $$;

drop trigger if exists wp_trg_employee_removed on public.employees;
create trigger wp_trg_employee_removed after update on public.employees for each row execute function public.trg_employee_removed();

-- Send a message to colleagues (notifications.create)
create or replace function public.send_notification(
  p_user_ids uuid[], p_title text, p_body text, p_priority priority_level default 'medium', p_everyone boolean default false)
returns integer language plpgsql security definer set search_path = pg_catalog, public as $$
declare n integer;
begin
  perform assert_staff();
  if not (is_super_admin() or has_permission('notifications', 'create')) then
    raise exception 'You do not have permission to send notifications.' using errcode = '42501';
  end if;
  if coalesce(btrim(p_title), '') = '' or coalesce(btrim(p_body), '') = '' then
    raise exception 'Write a title and a message.' using errcode = '22023';
  end if;
  insert into notifications (recipient_user_id, title, body, event_key, priority)
  select u.id, left(btrim(p_title), 160), left(btrim(p_body), 2000), 'manual.announcement', p_priority
    from users u
   where u.deleted_at is null and u.status = 'active' and u.principal_type = 'employee'
     and (p_everyone or u.id = any (coalesce(p_user_ids, '{}'::uuid[])));
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.send_notification(uuid[], text, text, priority_level, boolean) from public, anon;
grant execute on function public.send_notification(uuid[], text, text, priority_level, boolean) to authenticated, service_role;

-- ── 8. Keep everybody's current abilities: grant the new ticks to the roles ──
--       that could already do the thing.
do $$
begin
  -- exporting, downloading, printing
  perform perm_backfill('reports.export',     array['dashboard.view']);
  perform perm_backfill('analytics.export',   array['analytics.view']);
  perform perm_backfill('applications.export',array['applications.view']);
  perform perm_backfill('audit_logs.export',  array['audit_logs.view','audit_logs.audit_view']);
  perform perm_backfill('commissions.export', array['commissions.view']);
  perform perm_backfill('customers.export',   array['customers.view','kyc.view']);
  perform perm_backfill('financials.export',  array['financials.view']);
  perform perm_backfill('ledger.export',      array['financials.view']);
  perform perm_backfill('leads.export',       array['leads.view']);
  perform perm_backfill('payouts.export',     array['payouts.view']);
  perform perm_backfill('documents.download', array['documents.view']);
  perform perm_backfill('documents.print',    array['documents.view']);
  -- decisions
  perform perm_backfill('documents.reject',   array['documents.approve','documents.edit']);
  perform perm_backfill('kyc.approve',        array['kyc.edit']);
  perform perm_backfill('kyc.reject',         array['kyc.edit']);
  -- loan-file queries
  perform perm_backfill('queries.create', array['applications.edit','banking.edit','credit.edit','operations.edit','legal.edit','technical.edit']);
  perform perm_backfill('queries.edit',   array['applications.edit','banking.edit','credit.edit','operations.edit','legal.edit','technical.edit']);
  perform perm_backfill('queries.assign', array['applications.edit','banking.edit','credit.edit','operations.edit','legal.edit','technical.edit']);
  -- logs, follow-ups, tickets
  perform perm_backfill('activities.create', array['customers.view','partners.view','banking.view','leads.view','applications.view'], 'employee');
  perform perm_backfill('followups.create',  array['leads.view','customers.view'], 'employee');
  perform perm_backfill('followups.edit',    array['leads.view','customers.view'], 'employee');
  perform perm_backfill('tickets.create',    array['dashboard.view','tickets.view'], 'employee');
  perform perm_backfill('tickets.assign',    array['tickets.view','tickets.edit'], 'employee');
  -- payroll: those who could run it can still run and approve it
  insert into role_permissions (role_id, permission_id)
  select r.id, p.id from roles r join permissions p on p.code in ('payroll.edit','payroll.approve')
   where r.deleted_at is null and r.code <> 'super_admin'
     and exists (select 1 from role_permissions a join permissions pa on pa.id = a.permission_id where a.role_id = r.id and pa.code = 'hr.edit')
     and exists (select 1 from role_permissions b join permissions pb on pb.id = b.permission_id where b.role_id = r.id and pb.code = 'payroll.view')
  on conflict do nothing;
  -- creating and deleting roles was possible for the administrator key
  perform perm_backfill('roles.create', array['settings.configure']);
  perform perm_backfill('roles.delete', array['settings.configure']);
  -- removing a user was possible for anyone who could edit users
  perform perm_backfill('users.delete', array['users.edit']);
  -- the notification bell is for everyone today
  insert into role_permissions (role_id, permission_id)
  select r.id, p.id from roles r join permissions p on p.code = 'notifications.view'
   where r.deleted_at is null and r.code <> 'super_admin'
  on conflict do nothing;
end $$;

-- ── 9. Retire the permissions that never had a job of their own ───────────────
--       applications.approve / applications.reject  (real approvals are credit.*, legal.*, technical.*, banking.*)
--       employees.create   (creating a staff login is users.create)
--       users.approve      (activation happens by e-mail confirmation or by hiring)
--       roles.assign       (giving a role is roles.edit)
--       permissions.view / permissions.configure (only Super Admin changes what a role can do)
delete from permissions where code in
  ('applications.approve', 'applications.reject', 'employees.create', 'users.approve',
   'roles.assign', 'permissions.view', 'permissions.configure');

-- ── 10. Tidy up the helper that is only needed while this script runs ───────
drop function if exists public.perm_patch_function(text, text, text, text);
