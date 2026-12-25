-- BOROFIRST: the remaining client features. Safe to run again.

-- 0088 — The remaining items from the client's PDFs: lead hand-over, PD/FI/RCU,
-- customer fees, partner-referral review, login method, banker coordination,
-- portal access, vendor bills, staff reports, partner changes, and permission
-- checks on reports. Safe to run more than once.

-- ── Columns on existing tables ───────────────────────────────────────────────
alter table leads add column if not exists referral_decision text;
alter table leads add column if not exists referral_note text;
alter table leads add column if not exists referral_decided_by uuid references users(id) on delete set null;
alter table leads add column if not exists referral_decided_at timestamptz;
alter table leads drop constraint if exists leads_referral_decision;
alter table leads add constraint leads_referral_decision check (referral_decision is null or referral_decision in ('accepted', 'returned', 'duplicate'));

alter table bank_logins add column if not exists login_mode text;
alter table bank_logins drop constraint if exists bank_logins_login_mode;
alter table bank_logins add constraint bank_logins_login_mode check (login_mode is null or login_mode in ('self_portal', 'banker_email'));

alter table activities add column if not exists lender_id uuid references lenders(id) on delete cascade;
alter table activities drop constraint if exists activities_subject_present;
alter table activities add constraint activities_subject_present check (num_nonnulls(lead_id, customer_id, application_id, partner_id, lender_id) >= 1);

-- ── New records ──────────────────────────────────────────────────────────────
create table if not exists public.lead_handovers (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references leads(id) on delete cascade,
  from_employee_id uuid references employees(id) on delete set null,
  to_employee_id uuid not null references employees(id) on delete restrict,
  outstanding_items text,
  note text,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'returned')),
  decision_note text,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid references users(id) on delete set null
);

create table if not exists public.lender_checks (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references applications(id) on delete cascade,
  check_type text not null check (check_type in ('pd', 'fi', 'rcu')),
  status text not null default 'pending' check (status in ('pending', 'scheduled', 'positive', 'negative', 'referred', 'waived')),
  scheduled_on date,
  completed_on date,
  conducted_by text,
  remarks text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references users(id) on delete set null
);

create table if not exists public.customer_fees (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id),
  lead_id uuid references leads(id) on delete set null,
  application_id uuid references applications(id) on delete set null,
  fee_type text not null default 'cibil' check (fee_type in ('cibil', 'login', 'processing', 'legal', 'technical', 'other')),
  amount numeric(12,2) not null check (amount > 0),
  status text not null default 'collected' check (status in ('pending', 'collected', 'refunded', 'waived')),
  collected_on date,
  method payment_method,
  reference text,
  remarks text,
  created_at timestamptz not null default now(),
  created_by uuid references users(id) on delete set null,
  check (num_nonnulls(lead_id, application_id) >= 1)
);

create table if not exists public.lender_portal_access (
  id uuid primary key default gen_random_uuid(),
  lender_id uuid not null references lenders(id) on delete cascade,
  employee_id uuid references employees(id) on delete set null,
  login_method text not null default 'portal' check (login_method in ('portal', 'app_link', 'email', 'banker')),
  access_link text,
  user_label text,
  status text not null default 'requested' check (status in ('requested', 'active', 'suspended', 'closed')),
  valid_until date,
  notes text,
  created_at timestamptz not null default now(),
  created_by uuid references users(id) on delete set null
);

create table if not exists public.purchase_bills (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id),
  vendor_name text not null,
  vendor_gstin text,
  bill_number text not null,
  bill_date date not null,
  category text not null default 'services',
  description text,
  taxable_amount numeric(14,2) not null check (taxable_amount >= 0),
  cgst_amount numeric(14,2) not null default 0,
  sgst_amount numeric(14,2) not null default 0,
  igst_amount numeric(14,2) not null default 0,
  tds_amount numeric(14,2) not null default 0,
  total_amount numeric(14,2) not null check (total_amount >= 0),
  itc_eligible boolean not null default true,
  status text not null default 'unpaid' check (status in ('unpaid', 'approved', 'paid')),
  paid_on date,
  payment_reference text,
  created_at timestamptz not null default now(),
  created_by uuid references users(id) on delete set null,
  unique (company_id, vendor_name, bill_number)
);

create table if not exists public.staff_reports (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references employees(id) on delete cascade,
  period_type text not null default 'daily' check (period_type in ('daily', 'weekly', 'monthly')),
  period_date date not null,
  calls integer check (calls >= 0),
  contacts integer check (contacts >= 0),
  qualified_leads integer check (qualified_leads >= 0),
  appointments integer check (appointments >= 0),
  visits integer check (visits >= 0),
  new_leads integer check (new_leads >= 0),
  logins integer check (logins >= 0),
  work_done text,
  issues text,
  reviewed_by uuid references users(id) on delete set null,
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz not null default now(),
  unique (employee_id, period_type, period_date)
);

create table if not exists public.partner_change_requests (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references partners(id) on delete cascade,
  change_type text not null check (change_type in ('branch', 'territory', 'role', 'reporting')),
  new_org_unit_id uuid references org_units(id) on delete set null,
  new_value text,
  reason text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  decided_by uuid references users(id) on delete set null,
  decided_at timestamptz,
  decision_note text,
  created_at timestamptz not null default now(),
  created_by uuid references users(id) on delete set null
);

-- ── Who may read and write them (staff only) ─────────────────────────────────
do $$
declare r record; v_read text; v_write text;
begin
  for r in
    select * from (values
      ('lead_handovers',          'leads.view',        'leads.edit,leads.assign'),
      ('lender_checks',           'applications.view', 'applications.edit,banking.edit'),
      ('customer_fees',           'applications.view,financials.view', 'applications.edit,financials.edit'),
      ('lender_portal_access',    'banking.view,masters.view', 'banking.edit,settings.configure'),
      ('purchase_bills',          'financials.view',   'financials.edit'),
      ('partner_change_requests', 'partners.view',     'partners.edit')
    ) as v(tbl, rd, wr)
  loop
    select string_agg(format('(select has_permission(%L, %L))', split_part(x, '.', 1), split_part(x, '.', 2)), ' or ')
      into v_read from unnest(string_to_array(r.rd || ',' || r.wr, ',')) x;
    select string_agg(format('(select has_permission(%L, %L))', split_part(x, '.', 1), split_part(x, '.', 2)), ' or ')
      into v_write from unnest(string_to_array(r.wr, ',')) x;
    execute format('alter table public.%I enable row level security', r.tbl);
    execute format('alter table public.%I force row level security', r.tbl);
    execute format('drop policy if exists %I on public.%I', r.tbl || '_read', r.tbl);
    execute format('drop policy if exists %I on public.%I', r.tbl || '_write', r.tbl);
    execute format('create policy %I on public.%I for select to authenticated using (not (select auth_is_outsider()) and ((select is_super_admin()) or %s))', r.tbl || '_read', r.tbl, v_read);
    execute format('create policy %I on public.%I for all to authenticated using (not (select auth_is_outsider()) and ((select is_super_admin()) or %s)) with check (not (select auth_is_outsider()) and ((select is_super_admin()) or %s))', r.tbl || '_write', r.tbl, v_write, v_write);
    execute format('revoke all on public.%I from anon', r.tbl);
    execute format('grant select, insert, update, delete on public.%I to authenticated', r.tbl);
  end loop;
end $$;

-- Staff reports: your own, or those of people you manage.
alter table staff_reports enable row level security;
alter table staff_reports force row level security;
drop policy if exists staff_reports_read on staff_reports;
create policy staff_reports_read on staff_reports for select to authenticated
  using (not (select auth_is_outsider()) and (employee_id = (select auth_employee_id()) or employee_id in (select unnest(auth_team_scope()))
         or (select is_super_admin()) or (select has_permission('hr', 'view'))));
drop policy if exists staff_reports_insert on staff_reports;
create policy staff_reports_insert on staff_reports for insert to authenticated
  with check (not (select auth_is_outsider()) and (employee_id = (select auth_employee_id()) or (select is_super_admin())));
drop policy if exists staff_reports_update on staff_reports;
create policy staff_reports_update on staff_reports for update to authenticated
  using (not (select auth_is_outsider()) and (employee_id = (select auth_employee_id()) or employee_id in (select unnest(auth_team_scope()))
         or (select is_super_admin()) or (select has_permission('hr', 'edit'))));
revoke all on staff_reports from anon;
grant select, insert, update on staff_reports to authenticated;

-- Banker coordination notes carry only a lender: let banking staff read them.
drop policy if exists activities_bank_read on activities;
create policy activities_bank_read on activities for select to authenticated
  using (lender_id is not null and not (select auth_is_outsider()) and ((select is_super_admin()) or (select has_permission('banking', 'view'))));

-- ── Approving a partner's change of branch or territory ──────────────────────
create or replace function public.decide_partner_change(p_id uuid, p_approve boolean, p_note text default null)
returns void language plpgsql security definer set search_path = pg_catalog, public as $$
declare v partner_change_requests%rowtype;
begin
  if auth_is_outsider() or not (is_super_admin() or has_permission('partners', 'approve') or has_permission('partners', 'edit')) then
    raise exception 'You do not have permission to decide partner changes.' using errcode = '42501';
  end if;
  select * into v from partner_change_requests where id = p_id for update;
  if not found then raise exception 'That request no longer exists.'; end if;
  if v.status <> 'pending' then raise exception 'This request has already been decided.'; end if;
  if not p_approve and coalesce(trim(p_note), '') = '' then raise exception 'Say why it is being rejected.'; end if;
  if p_approve and v.change_type = 'branch' then
    if v.new_org_unit_id is null then raise exception 'No new branch was chosen.'; end if;
    update partners set org_unit_id = v.new_org_unit_id where id = v.partner_id;
  end if;
  update partner_change_requests
     set status = case when p_approve then 'approved' else 'rejected' end,
         decided_by = auth_user_id(), decided_at = now(), decision_note = nullif(trim(p_note), '')
   where id = p_id;
end $$;
revoke execute on function public.decide_partner_change(uuid, boolean, text) from public, anon;
grant execute on function public.decide_partner_change(uuid, boolean, text) to authenticated, service_role;

-- ── Reports need permission, not just a staff login ──────────────────────────
create or replace function public.assert_can(p_resource text, p_action text)
returns void language plpgsql stable security definer set search_path = pg_catalog, public as $$
begin
  if auth.uid() is not null and not (is_super_admin() or has_permission(p_resource, p_action)) then
    raise exception 'You do not have permission to see these figures.' using errcode = '42501';
  end if;
end $$;
revoke execute on function public.assert_can(text, text) from public, anon;
grant execute on function public.assert_can(text, text) to authenticated, service_role;

do $$
declare f record; def text; guarded text; need text;
begin
  for f in
    select p.oid, p.proname, l.lanname
      from pg_proc p join pg_language l on l.oid = p.prolang
     where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and p.prosecdef
       and p.proname ~ '^(report_|ledger_)|^(finance_dashboard|finance_queue|finance_file_summary|accounts_dashboard|accounts_queue)$'
       and p.prosrc not like '%assert_can(%'
  loop
    need := case when f.proname like 'report\_%' then 'reports' else 'financials' end;
    def := pg_get_functiondef(f.oid);
    if f.lanname = 'sql' then
      guarded := replace(def, 'AS $function$', 'AS $function$' || E'\n' || format('  select public.assert_can(%L, %L);', need, 'view'));
    elsif f.lanname = 'plpgsql' then
      guarded := regexp_replace(def, '\n([ \t]*)begin([ \t\r]*)\n', E'\n\\1begin\n' || format('  perform public.assert_can(%L, %L);', need, 'view') || E'\n', 'i');
    else
      continue;
    end if;
    if guarded = def then raise exception 'Could not add the permission check to %', f.proname; end if;
    execute guarded;
  end loop;
end $$;

notify pgrst, 'reload schema';
