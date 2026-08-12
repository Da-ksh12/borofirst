-- ═══════════════════════════════════════════════════════════════════════════
-- 0021 — ROW LEVEL SECURITY POLICIES
-- ═══════════════════════════════════════════════════════════════════════════
--
-- PRINCIPLE: DENY BY DEFAULT.
-- RLS is enabled on EVERY table in public and audit. A table with RLS disabled
-- is fully readable through PostgREST by anyone holding the anon key, so
-- "no policy yet" must mean "no access", never "open".
--
-- Policies are grouped into four tiers:
--   Tier 1  Reference data      — readable by all authenticated; writable by admins
--   Tier 2  Operational records — can_access_case() scope predicate
--   Tier 3  Restricted/financial— explicit permission required
--   Tier 4  Audit               — read-only to auditors; INSERT only via
--                                 SECURITY DEFINER triggers; never UPDATE/DELETE
--
-- The service_role bypasses RLS entirely (Supabase grants it BYPASSRLS), which
-- is how Edge Functions perform privileged work.
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══════════════════════════════════════════════════════════════════════════
-- STEP 1 — Enable RLS everywhere, and force it even for table owners.
-- ═══════════════════════════════════════════════════════════════════════════

do $$
declare r record;
begin
  for r in
    select schemaname, tablename
    from pg_tables
    where schemaname in ('public','audit')
  loop
    execute format('alter table %I.%I enable row level security', r.schemaname, r.tablename);
    execute format('alter table %I.%I force row level security', r.schemaname, r.tablename);
  end loop;
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- TIER 1 — REFERENCE / MASTER DATA
-- Every authenticated user may read; only holders of settings.configure or
-- super_admin may write. Applied programmatically to keep the 40+ lookup
-- tables consistent.
-- ═══════════════════════════════════════════════════════════════════════════

do $$
declare
  t text;
  reference_tables text[] := array[
    'states','districts','cities','pincodes',
    'constitutions','occupations','industries','property_types','income_programs',
    'lead_sources','campaigns','document_categories','document_types',
    'holidays','working_hours','reason_codes',
    'product_categories','products','product_variants',
    'eligibility_parameters','eligibility_rules','document_requirements',
    'lenders','lender_contacts','lender_products','lender_coverage',
    'partner_categories','leave_types','training_programs',
    'ticket_categories','notification_templates',
    'lead_score_parameters','compliance_requirements',
    'workflow_definitions','workflow_stages','workflow_transitions',
    'escalation_rules','approval_matrix','ledger_accounts','feature_flags',
    'report_definitions','departments','designations','org_units','companies',
    'roles','permissions'
  ];
begin
  foreach t in array reference_tables loop
    execute format($f$
      create policy %I on public.%I
        for select to authenticated
        using (true)
    $f$, t || '_read', t);

    execute format($f$
      create policy %I on public.%I
        for all to authenticated
        using ((select is_super_admin()) or (select has_permission('settings','configure')))
        with check ((select is_super_admin()) or (select has_permission('settings','configure')))
    $f$, t || '_admin_write', t);
  end loop;
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- TIER 2 — IDENTITY & ORGANISATION
-- ═══════════════════════════════════════════════════════════════════════════

-- A user always sees their own row; managers see their downline; HR/admin see all.
create policy users_read on public.users
  for select to authenticated
  using (
    auth_user_id() = id
    or (select is_super_admin())
    or (select has_permission('users','view'))
    or exists (
      select 1 from employees e
      where e.user_id = users.id
        and e.id in (select unnest(auth_team_scope()))
    )
  );

create policy users_self_update on public.users
  for update to authenticated
  using (auth_user_id() = id)
  with check (auth_user_id() = id);

create policy users_admin_write on public.users
  for all to authenticated
  using ((select is_super_admin()) or (select has_permission('users','edit')))
  with check ((select is_super_admin()) or (select has_permission('users','edit')));

create policy employees_read on public.employees
  for select to authenticated
  using (
    (select is_super_admin())
    or (select auth_scope_level()) = 'company'
    or id in (select unnest(auth_team_scope()))
    or org_unit_id in (select unnest(auth_org_unit_scope()))
    or (select has_permission('users','view'))
  );

create policy employees_admin_write on public.employees
  for all to authenticated
  using ((select is_super_admin()) or (select has_permission('users','edit')))
  with check ((select is_super_admin()) or (select has_permission('users','edit')));

-- Role grants are a privilege boundary: only explicit role managers may touch them.
create policy user_roles_read on public.user_roles
  for select to authenticated
  using (
    user_id = (select auth_user_id())
    or (select is_super_admin())
    or (select has_permission('roles','view'))
  );

create policy user_roles_write on public.user_roles
  for all to authenticated
  using ((select is_super_admin()) or (select has_permission('roles','edit')))
  with check ((select is_super_admin()) or (select has_permission('roles','edit')));

create policy role_permissions_read on public.role_permissions
  for select to authenticated using (true);

create policy role_permissions_write on public.role_permissions
  for all to authenticated
  using ((select is_super_admin()))
  with check ((select is_super_admin()));

-- Closure tables: readable (they drive scope) but only writable by triggers.
create policy org_unit_closure_read on public.org_unit_closure
  for select to authenticated using (true);
create policy employee_closure_read on public.employee_hierarchy_closure
  for select to authenticated using (true);
create policy partner_closure_read on public.partner_hierarchy_closure
  for select to authenticated using (true);

create policy user_devices_own on public.user_devices
  for all to authenticated
  using (user_id = (select auth_user_id()))
  with check (user_id = (select auth_user_id()));

-- ═══════════════════════════════════════════════════════════════════════════
-- TIER 2 — CUSTOMERS
-- ═══════════════════════════════════════════════════════════════════════════

create policy customers_read on public.customers
  for select to authenticated
  using (
    (select can_access_case(relationship_manager_id, org_unit_id, source_partner_id, id))
    or (select has_permission('customers','view'))
  );

create policy customers_insert on public.customers
  for insert to authenticated
  with check ((select has_permission('customers','create')));

create policy customers_update on public.customers
  for update to authenticated
  using (
    (select can_access_case(relationship_manager_id, org_unit_id, source_partner_id, id))
    and (select has_permission('customers','edit'))
  )
  with check (
    (select can_access_case(relationship_manager_id, org_unit_id, source_partner_id, id))
  );

-- Customer child tables inherit the parent's visibility.
do $$
declare
  t text;
  child_tables text[] := array[
    'customer_addresses','customer_employments','customer_liabilities','customer_relations'
  ];
begin
  foreach t in array child_tables loop
    execute format($f$
      create policy %I on public.%I
        for select to authenticated
        using (exists (
          select 1 from customers c
          where c.id = %I.customer_id
            and (select can_access_case(c.relationship_manager_id, c.org_unit_id,
                                        c.source_partner_id, c.id))
        ))
    $f$, t || '_read', t, t);

    execute format($f$
      create policy %I on public.%I
        for all to authenticated
        using ((select has_permission('customers','edit')) and exists (
          select 1 from customers c
          where c.id = %I.customer_id
            and (select can_access_case(c.relationship_manager_id, c.org_unit_id,
                                        c.source_partner_id, c.id))
        ))
        with check ((select has_permission('customers','edit')))
    $f$, t || '_write', t, t);
  end loop;
end
$$;

-- KYC holds identity data — a narrower gate than the customer record itself.
create policy customer_kyc_read on public.customer_kyc
  for select to authenticated
  using (
    (select has_permission('kyc','view'))
    or customer_id = (select auth_customer_id())
  );

create policy customer_kyc_write on public.customer_kyc
  for all to authenticated
  using ((select has_permission('kyc','edit')))
  with check ((select has_permission('kyc','edit')));

-- ═══════════════════════════════════════════════════════════════════════════
-- TIER 2 — PARTNERS
-- ═══════════════════════════════════════════════════════════════════════════

create policy partners_read on public.partners
  for select to authenticated
  using (
    id in (select unnest(auth_partner_scope()))
    or (select is_super_admin())
    or (select auth_scope_level()) = 'company'
    or relationship_manager_id in (select unnest(auth_team_scope()))
    or org_unit_id in (select unnest(auth_org_unit_scope()))
    or (select has_permission('partners','view'))
  );

create policy partners_self_update on public.partners
  for update to authenticated
  using (id = (select auth_partner_id()))
  with check (id = (select auth_partner_id()));

create policy partners_staff_write on public.partners
  for all to authenticated
  using ((select has_permission('partners','edit')))
  with check ((select has_permission('partners','edit')));

do $$
declare
  t text;
  partner_child text[] := array[
    'partner_kyc','partner_agreements','partner_product_mappings',
    'partner_certifications','partner_performance_snapshots'
  ];
begin
  foreach t in array partner_child loop
    execute format($f$
      create policy %I on public.%I
        for select to authenticated
        using (partner_id in (select unnest(auth_partner_scope()))
               or (select has_permission('partners','view')))
    $f$, t || '_read', t);

    execute format($f$
      create policy %I on public.%I
        for all to authenticated
        using ((select has_permission('partners','edit')))
        with check ((select has_permission('partners','edit')))
    $f$, t || '_write', t);
  end loop;
end
$$;

-- Bank details are Restricted data: the owning partner, or Finance only.
create policy partner_bank_read on public.partner_bank_accounts
  for select to authenticated
  using (
    partner_id = (select auth_partner_id())
    or (select has_permission('payouts','view'))
  );

create policy partner_bank_write on public.partner_bank_accounts
  for all to authenticated
  using (
    partner_id = (select auth_partner_id())
    or (select has_permission('payouts','edit'))
  )
  with check (
    partner_id = (select auth_partner_id())
    or (select has_permission('payouts','edit'))
  );

-- ═══════════════════════════════════════════════════════════════════════════
-- TIER 2 — LEADS & APPLICATIONS
-- ═══════════════════════════════════════════════════════════════════════════

create policy leads_read on public.leads
  for select to authenticated
  using ((select can_access_case(assigned_to_id, org_unit_id, partner_id, customer_id)));

create policy leads_insert on public.leads
  for insert to authenticated
  with check ((select has_permission('leads','create')));

create policy leads_update on public.leads
  for update to authenticated
  using (
    (select can_access_case(assigned_to_id, org_unit_id, partner_id, customer_id))
    and (select has_permission('leads','edit'))
  )
  with check ((select can_access_case(assigned_to_id, org_unit_id, partner_id, customer_id)));

create policy leads_delete on public.leads
  for delete to authenticated
  using ((select has_permission('leads','delete')));

create policy applications_read on public.applications
  for select to authenticated
  using ((select can_access_case(assigned_to_id, org_unit_id, partner_id, customer_id)));

create policy applications_insert on public.applications
  for insert to authenticated
  with check ((select has_permission('applications','create')));

create policy applications_update on public.applications
  for update to authenticated
  using (
    (select can_access_case(assigned_to_id, org_unit_id, partner_id, customer_id))
    and (select has_permission('applications','edit'))
  )
  with check ((select can_access_case(assigned_to_id, org_unit_id, partner_id, customer_id)));

-- Everything hanging off an application inherits its visibility. Applied
-- programmatically so a new child table cannot silently ship without a policy.
do $$
declare
  t text;
  app_child text[] := array[
    -- NOTE: application_query_responses is NOT in this list — it keys on
    -- query_id, not application_id, and gets its own policy below.
    'application_applicants','application_stage_history','application_assignments',
    'application_queries','application_properties',
    'application_document_checklist','application_resubmissions',
    'credit_assessments','income_assessments','banking_analyses',
    'lender_recommendations','policy_deviations','credit_bureau_reports',
    'legal_reviews','technical_reviews',
    'bank_logins','sanctions','disbursements'
  ];
  fk_col text;
begin
  foreach t in array app_child loop
    -- application_resubmissions keys on original_application_id.
    fk_col := case t when 'application_resubmissions'
                     then 'original_application_id' else 'application_id' end;

    execute format($f$
      create policy %I on public.%I
        for select to authenticated
        using (exists (
          select 1 from applications a
          where a.id = %I.%I
            and (select can_access_case(a.assigned_to_id, a.org_unit_id,
                                        a.partner_id, a.customer_id))
        ))
    $f$, t || '_read', t, t, fk_col);

    execute format($f$
      create policy %I on public.%I
        for all to authenticated
        using ((select has_permission('applications','edit')) and exists (
          select 1 from applications a
          where a.id = %I.%I
            and (select can_access_case(a.assigned_to_id, a.org_unit_id,
                                        a.partner_id, a.customer_id))
        ))
        with check ((select has_permission('applications','edit')))
    $f$, t || '_write', t, t, fk_col);
  end loop;
end
$$;

-- Query responses hang off a query, which hangs off an application.
create policy application_query_responses_read on public.application_query_responses
  for select to authenticated
  using (exists (
    select 1 from application_queries q
    join applications a on a.id = q.application_id
    where q.id = application_query_responses.query_id
      and (select can_access_case(a.assigned_to_id, a.org_unit_id, a.partner_id, a.customer_id))
  ));

create policy application_query_responses_write on public.application_query_responses
  for all to authenticated
  using ((select has_permission('applications','edit')))
  with check ((select has_permission('applications','edit')));

-- Credit approval is a separate authority from editing an application.
create policy credit_assessments_approve on public.credit_assessments
  for update to authenticated
  using ((select has_permission('credit','approve')))
  with check ((select has_permission('credit','approve')));

create policy legal_reviews_approve on public.legal_reviews
  for update to authenticated
  using ((select has_permission('legal','approve')))
  with check ((select has_permission('legal','approve')));

create policy technical_reviews_approve on public.technical_reviews
  for update to authenticated
  using ((select has_permission('technical','approve')))
  with check ((select has_permission('technical','approve')));

-- Activities and follow-ups: own records, or team scope.
create policy activities_read on public.activities
  for select to authenticated
  using (
    performed_by_id in (select unnest(auth_team_scope()))
    or performed_by_partner_id in (select unnest(auth_partner_scope()))
    or (select auth_scope_level()) = 'company'
    or (select is_super_admin())
  );

create policy activities_insert on public.activities
  for insert to authenticated
  with check ((select auth_user_id()) is not null);

create policy followups_all on public.followups
  for all to authenticated
  using (
    assigned_to_id in (select unnest(auth_team_scope()))
    or (select auth_scope_level()) = 'company'
    or (select is_super_admin())
  )
  with check ((select auth_user_id()) is not null);

create policy lead_assignments_read on public.lead_assignments
  for select to authenticated
  using (
    assigned_to_id in (select unnest(auth_team_scope()))
    or (select has_permission('leads','assign'))
  );

create policy lead_assignments_write on public.lead_assignments
  for all to authenticated
  using ((select has_permission('leads','assign')))
  with check ((select has_permission('leads','assign')));

create policy lead_scores_read on public.lead_scores
  for select to authenticated
  using (exists (
    select 1 from leads l
    where l.id = lead_scores.lead_id
      and (select can_access_case(l.assigned_to_id, l.org_unit_id, l.partner_id, l.customer_id))
  ));

-- ═══════════════════════════════════════════════════════════════════════════
-- TIER 2 — PROPERTY / PANEL VENDORS
-- ═══════════════════════════════════════════════════════════════════════════

create policy properties_read on public.properties
  for select to authenticated
  using (exists (
    select 1 from application_properties ap
    join applications a on a.id = ap.application_id
    where ap.property_id = properties.id
      and (select can_access_case(a.assigned_to_id, a.org_unit_id, a.partner_id, a.customer_id))
  ) or (select has_permission('properties','view')));

create policy properties_write on public.properties
  for all to authenticated
  using ((select has_permission('properties','edit')))
  with check ((select has_permission('properties','edit')));

create policy property_owners_read on public.property_owners
  for select to authenticated
  using ((select has_permission('properties','view')));

create policy panel_vendors_read on public.panel_vendors
  for select to authenticated using (true);

create policy panel_vendors_write on public.panel_vendors
  for all to authenticated
  using ((select has_permission('settings','configure')))
  with check ((select has_permission('settings','configure')));

create policy tech_photos_read on public.technical_review_photos
  for select to authenticated
  using (exists (
    select 1 from technical_reviews tr
    join applications a on a.id = tr.application_id
    where tr.id = technical_review_photos.technical_review_id
      and (select can_access_case(a.assigned_to_id, a.org_unit_id, a.partner_id, a.customer_id))
  ));

create policy tech_photos_write on public.technical_review_photos
  for all to authenticated
  using ((select has_permission('technical','edit')))
  with check ((select has_permission('technical','edit')));

create policy bank_login_history_read on public.bank_login_stage_history
  for select to authenticated
  using (exists (
    select 1 from bank_logins bl
    join applications a on a.id = bl.application_id
    where bl.id = bank_login_stage_history.bank_login_id
      and (select can_access_case(a.assigned_to_id, a.org_unit_id, a.partner_id, a.customer_id))
  ));

create policy sanction_conditions_read on public.sanction_conditions
  for select to authenticated
  using (exists (
    select 1 from sanctions s
    join applications a on a.id = s.application_id
    where s.id = sanction_conditions.sanction_id
      and (select can_access_case(a.assigned_to_id, a.org_unit_id, a.partner_id, a.customer_id))
  ));

create policy sanction_conditions_write on public.sanction_conditions
  for all to authenticated
  using ((select has_permission('applications','edit')))
  with check ((select has_permission('applications','edit')));

create policy lender_perf_read on public.lender_performance_snapshots
  for select to authenticated
  using ((select has_permission('reports','view')));

-- ═══════════════════════════════════════════════════════════════════════════
-- TIER 2 — DOCUMENTS
-- ═══════════════════════════════════════════════════════════════════════════
-- Ref: Phase 15 §Department Access Matrix. A user may read a document if they
-- can access the subject it belongs to, or any application it is linked to.

create policy documents_read on public.documents
  for select to authenticated
  using (
    (select has_permission('documents','view'))
    and (
      -- Owned by a customer the caller can see
      (customer_id is not null and exists (
        select 1 from customers c where c.id = documents.customer_id
          and (select can_access_case(c.relationship_manager_id, c.org_unit_id,
                                      c.source_partner_id, c.id))))
      -- Owned by a partner in the caller's partner scope
      or (partner_id is not null and partner_id in (select unnest(auth_partner_scope())))
      -- The caller's own employee documents
      or (employee_id is not null and employee_id = (select auth_employee_id()))
      -- Linked to an application the caller can see
      or exists (
        select 1 from document_links dl
        join applications a on a.id = dl.application_id
        where dl.document_id = documents.id
          and (select can_access_case(a.assigned_to_id, a.org_unit_id,
                                      a.partner_id, a.customer_id)))
    )
  );

create policy documents_insert on public.documents
  for insert to authenticated
  with check ((select has_permission('documents','create')));

create policy documents_update on public.documents
  for update to authenticated
  using ((select has_permission('documents','edit')))
  with check ((select has_permission('documents','edit')));

-- HR documents are a separate gate: line managers must not read HR files.
create policy documents_hr_read on public.documents
  for select to authenticated
  using (employee_id is not null and (select has_permission('hr','view')));

create policy document_links_read on public.document_links
  for select to authenticated
  using (exists (
    select 1 from documents d where d.id = document_links.document_id
  ));

create policy document_links_write on public.document_links
  for all to authenticated
  using ((select has_permission('documents','edit')))
  with check ((select has_permission('documents','edit')));

-- ═══════════════════════════════════════════════════════════════════════════
-- TIER 3 — FINANCE  (explicit permission, no scope shortcut)
-- ═══════════════════════════════════════════════════════════════════════════

-- Partners see their own commission; Finance sees all.
create policy commission_earnings_read on public.commission_earnings
  for select to authenticated
  using (
    (partner_id is not null and partner_id in (select unnest(auth_partner_scope())))
    or (employee_id is not null and employee_id = (select auth_employee_id()))
    or (select has_permission('commissions','view'))
  );

create policy commission_earnings_write on public.commission_earnings
  for all to authenticated
  using ((select has_permission('commissions','edit')))
  with check ((select has_permission('commissions','edit')));

create policy commission_earnings_approve on public.commission_earnings
  for update to authenticated
  using ((select has_permission('commissions','approve')))
  with check ((select has_permission('commissions','approve')));

create policy payouts_read on public.payouts
  for select to authenticated
  using (
    (partner_id is not null and partner_id in (select unnest(auth_partner_scope())))
    or (employee_id is not null and employee_id = (select auth_employee_id()))
    or (select has_permission('payouts','view'))
  );

create policy payouts_write on public.payouts
  for all to authenticated
  using ((select has_permission('payouts','edit')))
  with check ((select has_permission('payouts','edit')));

create policy payouts_approve on public.payouts
  for update to authenticated
  using ((select has_permission('payouts','approve')))
  with check ((select has_permission('payouts','approve')));

do $$
declare
  t text;
  finance_tables text[] := array[
    'commission_rules','commission_rule_slabs','invoices','invoice_lines',
    'lender_receipts','receipt_allocations','payout_items','vendors',
    'journal_entries','journal_lines','tax_registers','company_bank_accounts'
  ];
begin
  foreach t in array finance_tables loop
    execute format($f$
      create policy %I on public.%I
        for select to authenticated
        using ((select has_permission('financials','view')))
    $f$, t || '_read', t);

    execute format($f$
      create policy %I on public.%I
        for all to authenticated
        using ((select has_permission('financials','edit')))
        with check ((select has_permission('financials','edit')))
    $f$, t || '_write', t);
  end loop;
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- TIER 3 — HRMS  (an employee sees their own record; HR sees all)
-- ═══════════════════════════════════════════════════════════════════════════

do $$
declare
  t text;
  self_tables text[] := array[
    'attendance','leave_requests','leave_balances','payslips',
    'employee_targets','performance_reviews','employee_trainings',
    'salary_structures','employee_transfers','employee_exits'
  ];
begin
  foreach t in array self_tables loop
    execute format($f$
      create policy %I on public.%I
        for select to authenticated
        using (employee_id = (select auth_employee_id())
               or employee_id in (select unnest(auth_team_scope()))
               or (select has_permission('hr','view')))
    $f$, t || '_read', t);

    execute format($f$
      create policy %I on public.%I
        for all to authenticated
        using ((select has_permission('hr','edit')))
        with check ((select has_permission('hr','edit')))
    $f$, t || '_write', t);
  end loop;
end
$$;

-- An employee may raise their own leave request.
create policy leave_requests_self_insert on public.leave_requests
  for insert to authenticated
  with check (employee_id = (select auth_employee_id()));

do $$
declare
  t text;
  hr_only text[] := array[
    'job_requisitions','candidates','interviews','payroll_runs'
  ];
begin
  foreach t in array hr_only loop
    execute format($f$
      create policy %I on public.%I
        for select to authenticated
        using ((select has_permission('hr','view')))
    $f$, t || '_read', t);

    execute format($f$
      create policy %I on public.%I
        for all to authenticated
        using ((select has_permission('hr','edit')))
        with check ((select has_permission('hr','edit')))
    $f$, t || '_write', t);
  end loop;
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- TIER 2 — WORKFLOW, NOTIFICATIONS, SUPPORT
-- ═══════════════════════════════════════════════════════════════════════════

do $$
declare
  t text;
  workflow_tables text[] := array[
    'workflow_instances','workflow_history','sla_trackers','escalations',
    'approval_requests'
  ];
begin
  foreach t in array workflow_tables loop
    execute format($f$
      create policy %I on public.%I
        for select to authenticated using ((select auth_user_id()) is not null)
    $f$, t || '_read', t);

    execute format($f$
      create policy %I on public.%I
        for all to authenticated
        using ((select has_permission('applications','edit'))
               or (select is_super_admin()))
        with check ((select has_permission('applications','edit'))
               or (select is_super_admin()))
    $f$, t || '_write', t);
  end loop;
end
$$;

-- Notifications are strictly personal.
create policy notifications_own on public.notifications
  for select to authenticated
  using (recipient_user_id = (select auth_user_id()));

create policy notifications_own_update on public.notifications
  for update to authenticated
  using (recipient_user_id = (select auth_user_id()))
  with check (recipient_user_id = (select auth_user_id()));

create policy notification_deliveries_own on public.notification_deliveries
  for select to authenticated
  using (recipient_user_id = (select auth_user_id())
         or (select has_permission('settings','configure')));

create policy notification_preferences_own on public.notification_preferences
  for all to authenticated
  using (user_id = (select auth_user_id()))
  with check (user_id = (select auth_user_id()));

create policy tickets_read on public.tickets
  for select to authenticated
  using (
    raised_by_user_id = (select auth_user_id())
    or assigned_to_id in (select unnest(auth_team_scope()))
    or (customer_id is not null and customer_id = (select auth_customer_id()))
    or (partner_id is not null and partner_id in (select unnest(auth_partner_scope())))
    or (select has_permission('tickets','view'))
  );

create policy tickets_insert on public.tickets
  for insert to authenticated
  with check ((select auth_user_id()) is not null);

create policy tickets_update on public.tickets
  for update to authenticated
  using ((select has_permission('tickets','edit'))
         or assigned_to_id = (select auth_employee_id()))
  with check (true);

-- Internal notes must never reach a customer or partner.
create policy ticket_comments_read on public.ticket_comments
  for select to authenticated
  using (
    exists (select 1 from tickets t where t.id = ticket_comments.ticket_id)
    and (not is_internal or (select auth_employee_id()) is not null)
  );

create policy ticket_comments_insert on public.ticket_comments
  for insert to authenticated
  with check ((select auth_user_id()) is not null);

create policy cross_sell_read on public.cross_sell_opportunities
  for select to authenticated
  using (
    assigned_to_id in (select unnest(auth_team_scope()))
    or customer_id = (select auth_customer_id())
    or (select has_permission('leads','view'))
  );

create policy cross_sell_write on public.cross_sell_opportunities
  for all to authenticated
  using ((select has_permission('leads','edit')))
  with check ((select has_permission('leads','edit')));

-- ═══════════════════════════════════════════════════════════════════════════
-- TIER 3 — COMPLIANCE / CONSENT / SYSTEM
-- ═══════════════════════════════════════════════════════════════════════════

create policy consents_read on public.consents
  for select to authenticated
  using (
    customer_id = (select auth_customer_id())
    or partner_id = (select auth_partner_id())
    or user_id = (select auth_user_id())
    or (select has_permission('compliance','view'))
    or (select has_permission('kyc','view'))
  );

create policy consents_insert on public.consents
  for insert to authenticated
  with check ((select auth_user_id()) is not null);

do $$
declare
  t text;
  compliance_tables text[] := array[
    'compliance_records','security_incidents','setting_change_requests'
  ];
begin
  foreach t in array compliance_tables loop
    execute format($f$
      create policy %I on public.%I
        for select to authenticated
        using ((select has_permission('compliance','view')))
    $f$, t || '_read', t);

    execute format($f$
      create policy %I on public.%I
        for all to authenticated
        using ((select has_permission('compliance','edit'))
               or (select is_super_admin()))
        with check ((select has_permission('compliance','edit'))
               or (select is_super_admin()))
    $f$, t || '_write', t);
  end loop;
end
$$;

do $$
declare
  t text;
  system_tables text[] := array[
    'settings','integrations','scheduled_jobs','job_runs','job_queue',
    'report_schedules','report_runs','number_series'
  ];
begin
  foreach t in array system_tables loop
    execute format($f$
      create policy %I on public.%I
        for select to authenticated
        using ((select is_super_admin()) or (select has_permission('settings','view')))
    $f$, t || '_read', t);

    execute format($f$
      create policy %I on public.%I
        for all to authenticated
        using ((select is_super_admin()) or (select has_permission('settings','configure')))
        with check ((select is_super_admin()) or (select has_permission('settings','configure')))
    $f$, t || '_write', t);
  end loop;
end
$$;

create policy watchlists_read on public.watchlists
  for select to authenticated
  using ((select has_permission('credit','view')) or (select has_permission('compliance','view')));

create policy watchlists_write on public.watchlists
  for all to authenticated
  using ((select has_permission('compliance','edit')))
  with check ((select has_permission('compliance','edit')));

-- ═══════════════════════════════════════════════════════════════════════════
-- TIER 4 — AUDIT SCHEMA
-- ═══════════════════════════════════════════════════════════════════════════
-- Readable only with an explicit audit permission. NO update or delete policy
-- exists on any audit table — with RLS forced and no permissive policy, those
-- operations are impossible for every client role, which is what "immutable"
-- means in practice (Phase 19 §5). Inserts arrive via SECURITY DEFINER
-- triggers or the service_role.

do $$
declare r record;
begin
  for r in select tablename from pg_tables where schemaname = 'audit'
  loop
    execute format($f$
      create policy %I on audit.%I
        for select to authenticated
        using ((select has_permission('audit_logs','audit_view'))
               or (select is_super_admin()))
    $f$, r.tablename || '_read', r.tablename);
  end loop;
end
$$;

-- A user may always read their own login history.
create policy login_history_own on audit.login_history
  for select to authenticated
  using (user_id = (select auth_user_id()));

-- ═══════════════════════════════════════════════════════════════════════════
-- GRANTS
-- ═══════════════════════════════════════════════════════════════════════════
-- RLS filters rows; GRANT still controls whether the role may touch the table
-- at all. Both are required.

grant usage on schema public to authenticated;
grant usage on schema audit  to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant select on all tables in schema audit to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- anon gets nothing. Public marketing pages must go through an Edge Function.
revoke all on all tables in schema public from anon;
revoke all on all tables in schema audit from anon;
