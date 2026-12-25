-- ═══════════════════════════════════════════════════════════════════════════
-- FRESH START — STEP 2 OF 2: DELETE  (IRREVERSIBLE — run the PREVIEW first)
-- ═══════════════════════════════════════════════════════════════════════════
-- What it does, in one transaction (all or nothing — if anything fails, nothing
-- is deleted):
--   • KEEPS every user who holds the Super Admin role, and the Super Admin role.
--   • DELETES every other user (employees, partners, customers, applicants),
--     their sign-in accounts, every role except Super Admin, and all role/permission
--     links.
--   • DELETES the business records those users created or own: leads,
--     applications, customers, partners, onboarding, recruitment, tasks, tickets,
--     documents, notifications, commissions, payouts, payslips, credit/bank/legal
--     work, approvals, targets, timelines and event logs.
--   • RESETS the numbering counters (lead, application, partner … numbers start
--     again from 1).
--   • KEEPS master data: company, branches / org units, departments, designations,
--     products and categories, lenders, lead sources, geography, document types,
--     workflow definitions, settings, the permission catalogue, reason codes.
--
-- NOT touched (SQL cannot do these): files already uploaded to Supabase Storage
-- (empty the buckets in Dashboard → Storage if you want them gone).
--
-- AFTER RUNNING: Admin signs in with the Super Admin account, creates the roles
-- (Roles page), grants their permissions, then creates users. Until the standard
-- roles (customer, partner, partner_applicant, nsm, rsm, bsm / branch_manager …)
-- are created again with the SAME codes, public sign-up, partner registration and
-- partner-review routing have nobody to attach to.
-- ═══════════════════════════════════════════════════════════════════════════

begin;

do $$
declare
  v_keepers  int;
  v_wipe     text[] := array[
    -- leads & applications
    'activities','leads','lead_assignments','lead_scores','applications','application_applicants',
    'application_assignments','application_document_checklist','application_properties',
    'application_queries','application_query_responses','application_resubmissions',
    'application_stage_history','assignments','followups','tasks','status_history','timeline_entries',
    'comments','comment_attachments','comment_mentions','cross_sell_opportunities','consents',
    'deficiencies','escalations','sla_trackers','policy_deviations',
    -- customers
    'customers','customer_addresses','customer_employments','customer_kyc','customer_liabilities',
    'customer_relations','income_assessments','properties','property_owners','watchlists',
    -- credit / bank / legal / technical
    'credit_assessments','credit_bureau_reports','banking_analyses','bank_logins',
    'bank_login_stage_history','sanctions','sanction_conditions','disbursements',
    'lender_recommendations','lender_receipts','lender_performance_snapshots','legal_reviews',
    'technical_reviews','technical_review_photos','approval_requests','approval_decisions',
    -- documents & tickets
    'documents','document_links','tickets','ticket_comments','compliance_records',
    -- partners & onboarding
    'partner_agreements','partner_bank_accounts','partner_certifications',
    'partner_hierarchy_closure','partner_kyc','partner_performance_snapshots','partner_product_mappings',
    'onboarding_applications','onboarding_checks','onboarding_documents','onboarding_events',
    -- HR & payroll
    'hr_candidate_sensitive','hr_candidates','hr_events','hr_interviews','hr_manpower_requests',
    'candidates','interviews','job_requisitions','attendance','leave_balances','leave_requests',
    'employee_exits','employee_targets','employee_trainings','employee_transfers',
    'performance_reviews','performance_targets','salary_structures','payroll_runs','payslips',
    -- money
    'commission_earnings','payouts','payout_items','revenue_share_distributions','invoices',
    'invoice_lines','journal_entries','journal_lines','receipt_allocations',
    -- notifications, events, jobs, sessions
    'notifications','notification_deliveries','notification_preferences','domain_events',
    'event_deliveries','job_queue','job_runs','report_runs','report_schedules',
    'security_incidents','setting_change_requests','user_devices','user_sessions',
    'password_history','auth_rate_limits','approval_steps'
  ];
  t text;
  v_list text := '';
begin
  -- Safety: there must be a Super Admin who can still sign in afterwards.
  select count(*) into v_keepers
    from users u
    join user_roles ur on ur.user_id = u.id
    join roles r on r.id = ur.role_id and r.code = 'super_admin' and r.deleted_at is null
   where u.deleted_at is null and u.status = 'active' and u.auth_user_id is not null;
  if v_keepers = 0 then
    raise exception 'Stopped: no active Super Admin with a sign-in account was found. Nothing was deleted.';
  end if;

  -- Who stays / who goes.
  create temp table fs_keep on commit drop as
    select distinct u.id from users u
      join user_roles ur on ur.user_id = u.id
      join roles r on r.id = ur.role_id and r.code = 'super_admin' and r.deleted_at is null
     where u.deleted_at is null;
  create temp table fs_gone on commit drop as
    select id, auth_user_id from users where id not in (select id from fs_keep);

  -- 1. Business records (one statement so the tables may reference each other).
  foreach t in array v_wipe loop
    if to_regclass('public.' || t) is not null then
      v_list := v_list || case when v_list = '' then '' else ', ' end || format('public.%I', t);
    end if;
  end loop;
  execute 'truncate table ' || v_list || ' restart identity';
  -- Partners are deleted row by row (not truncated) because the general commission
  -- rules point at this table; only partner-specific rules go with them.
  delete from partners;

  -- 2. Roles other than Super Admin, and everything that points at them.
  delete from user_roles where role_id in (select id from roles where code <> 'super_admin' or deleted_at is not null);
  delete from role_permissions where role_id in (select id from roles where code <> 'super_admin' or deleted_at is not null);
  delete from roles where code <> 'super_admin' or deleted_at is not null;

  -- 3. People: employee seats, role links, then the users themselves.
  delete from employees where user_id in (select id from fs_gone);
  delete from user_roles where user_id in (select id from fs_gone);
  delete from users where id in (select id from fs_gone);

  -- 4. Their sign-in accounts, so the same emails can be created again.
  begin
    delete from auth.users where id in (select auth_user_id from fs_gone where auth_user_id is not null);
  exception when others then
    raise warning 'Could not remove sign-in accounts from auth.users (%). Delete them from Authentication → Users in the dashboard.', sqlerrm;
  end;

  -- 5. Numbering starts again from 1.
  update number_series set current_value = 0, updated_at = now();

  raise notice 'Fresh start complete. Kept % Super Admin(s).', v_keepers;
end
$$;

commit;

-- What is left:
select 'users'   as what, count(*) as remaining from users
union all select 'roles', count(*) from roles
union all select 'leads', count(*) from leads
union all select 'applications', count(*) from applications
union all select 'partners', count(*) from partners
union all select 'branches / org units (kept)', count(*) from org_units
union all select 'products (kept)', count(*) from products;
select u.email as "signs in with", u.full_name from users u order by 1;
