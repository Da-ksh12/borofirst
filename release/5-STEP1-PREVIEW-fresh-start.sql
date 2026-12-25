-- ═══════════════════════════════════════════════════════════════════════════
-- FRESH START — STEP 1 OF 2: PREVIEW (changes nothing, safe to run any time)
-- Paste into Supabase → SQL Editor → Run. It shows exactly what STEP 2 would
-- delete and what it would keep. Read the three result tables before running
-- fresh-start.sql.
-- ═══════════════════════════════════════════════════════════════════════════

-- 1. The logins that will be KEPT (everyone holding the Super Admin role).
--    If this list is empty or is not the account you sign in with, STOP.
select 'KEEP' as action, u.email, u.full_name, u.status
  from users u
  join user_roles ur on ur.user_id = u.id
  join roles r on r.id = ur.role_id and r.code = 'super_admin' and r.deleted_at is null
 where u.deleted_at is null
 order by u.email;

-- 2. How many users and roles will be DELETED.
select 'users deleted' as what, count(*) as how_many
  from users u
 where not exists (select 1 from user_roles ur join roles r on r.id = ur.role_id
                    where ur.user_id = u.id and r.code = 'super_admin' and r.deleted_at is null)
union all
select 'roles deleted', count(*) from roles where code <> 'super_admin'
union all
select 'roles kept (Super Admin)', count(*) from roles where code = 'super_admin';

-- 3. Business records that will be DELETED (rows per table, only tables that have rows).
with wipe(t) as (values
 ('leads'),('lead_assignments'),('lead_scores'),('applications'),('application_applicants'),
 ('application_assignments'),('application_queries'),('application_stage_history'),
 ('customers'),('partners'),('onboarding_applications'),('onboarding_events'),
 ('hr_manpower_requests'),('hr_candidates'),('tasks'),('followups'),('tickets'),
 ('documents'),('notifications'),('domain_events'),('timeline_entries'),
 ('commission_earnings'),('payouts'),('payslips'),('credit_assessments'),
 ('approval_requests'),('performance_targets'),('revenue_share_distributions'))
select t as "table", (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', t), false, true, '')))[1]::text::int as rows_to_delete
  from wipe
 where to_regclass('public.' || t) is not null
 order by 2 desc, 1;
