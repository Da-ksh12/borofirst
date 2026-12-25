-- BOROFIRST: customers and partners see only their own records. Safe to run again.

-- 0087 — Customers and channel partners may see only their own records.
--
-- Found while walking a customer and a partner through onboarding: several
-- access rules granted "see everything" to anyone holding a permission that the
-- customer and partner roles also hold, and the report / dashboard functions
-- did not check who was asking. This adds fences ON TOP of the existing rules
-- (restrictive policies are ANDed with them), so staff access is unchanged.
-- Safe to run more than once.

-- An outsider is a customer or partner account that is not also on the staff
-- list (branch-team partners are, and keep their reviewer access).
create or replace function public.auth_is_outsider()
returns boolean language sql stable security definer set search_path = pg_catalog, public as $$
  select exists (select 1 from users u where u.auth_user_id = auth.uid() and u.principal_type in ('partner', 'customer'))
     and not exists (select 1 from employees e join users u on u.id = e.user_id
                      where u.auth_user_id = auth.uid() and e.deleted_at is null)
$$;

create or replace function public.assert_staff()
returns void language plpgsql stable security definer set search_path = pg_catalog, public as $$
begin
  if auth_is_outsider() then
    raise exception 'This information is only for Borofirst staff.' using errcode = '42501';
  end if;
end $$;

revoke execute on function public.auth_is_outsider() from public, anon;
revoke execute on function public.assert_staff() from public, anon;
grant execute on function public.auth_is_outsider() to authenticated, service_role;
grant execute on function public.assert_staff() to authenticated, service_role;

-- ── 1. Row rules ─────────────────────────────────────────────────────────────
do $$
declare
  r record;
begin
  for r in
    select * from (values
      -- table, command, condition an OUTSIDER must meet
      ('customers', 'select', 'can_access_case(relationship_manager_id, org_unit_id, source_partner_id, id)'),
      ('commission_earnings', 'select', 'rule_kind = ''partner_payable'' and partner_id in (select unnest(auth_partner_scope()))'),
      ('payouts', 'select', 'partner_id in (select unnest(auth_partner_scope()))'),
      ('partner_bank_accounts', 'select', 'partner_id in (select unnest(auth_partner_scope()))'),
      ('revenue_share_distributions', 'select', 'false'),
      ('consents', 'select', 'customer_id = auth_customer_id() or user_id = auth_user_id() or partner_id in (select unnest(auth_partner_scope()))'),
      ('customer_kyc', 'select', 'customer_id = auth_customer_id()'),
      ('cross_sell_opportunities', 'all', 'false'),
      ('customer_feedback', 'all', 'customer_id = auth_customer_id()'),
      ('lender_performance_snapshots', 'select', 'false'),
      ('credit_assessments', 'select', 'false'),
      ('lender_contacts', 'select', 'false'),
      ('lender_documents', 'all', 'false'),
      ('panel_vendors', 'select', 'false'),
      ('sla_trackers', 'select', 'false'),
      ('tickets', 'select', 'raised_by_user_id = auth_user_id() or customer_id = auth_customer_id() or partner_id in (select unnest(auth_partner_scope()))'),
      ('tickets', 'insert', '(raised_by_user_id is null or raised_by_user_id = auth_user_id()) and (customer_id is null or customer_id = auth_customer_id()) and (partner_id is null or partner_id = auth_partner_id())'),
      ('ticket_comments', 'insert', 'not is_internal and exists (select 1 from tickets t where t.id = ticket_id)'),
      ('timeline_entries', 'select', 'not is_internal and (actor_user_id = auth_user_id() or exists (select 1 from applications a where a.id = entity_id or a.id = parent_entity_id) or exists (select 1 from leads l where l.id = entity_id or l.id = parent_entity_id))'),
      ('workflow_instances', 'select', 'exists (select 1 from applications a where a.id = entity_id)'),
      ('workflow_history', 'select', 'exists (select 1 from workflow_instances i where i.id = workflow_instance_id)'),
      ('documents', 'insert', '(customer_id is null or customer_id = auth_customer_id()) and (partner_id is null or partner_id = auth_partner_id()) and employee_id is null')
    ) as v(tbl, cmd, own)
  loop
    continue when to_regclass('public.' || r.tbl) is null;
    execute format('drop policy if exists %I on public.%I', r.tbl || '_outsider_' || r.cmd, r.tbl);
    execute format(
      'create policy %I on public.%I as restrictive for %s to authenticated %s',
      r.tbl || '_outsider_' || r.cmd, r.tbl, r.cmd,
      case r.cmd
        when 'insert' then format('with check (not (select auth_is_outsider()) or (%s))', r.own)
        when 'select' then format('using (not (select auth_is_outsider()) or (%s))', r.own)
        else format('using (not (select auth_is_outsider()) or (%1$s)) with check (not (select auth_is_outsider()) or (%1$s))', r.own)
      end);
  end loop;
end $$;

drop policy if exists document_buckets_outsider_insert on storage.objects;
create policy document_buckets_outsider_insert on storage.objects as restrictive for insert to authenticated
  with check (not (select auth_is_outsider()) or bucket_id not in ('reports', 'employee-documents'));

-- ── 2. Reports, dashboards and work queues are for staff ─────────────────────
do $$
declare
  f record; def text; guarded text;
begin
  for f in
    select p.oid, p.proname, l.lanname
      from pg_proc p join pg_language l on l.oid = p.prolang
     where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and p.prosecdef
       and p.proname ~ '^(report_|ledger_)|_dashboard$|_queue$|^(activity_summary|finance_file_summary|lender_performance|list_targets_with_achievement|compute_target_achievement|get_active_revenue_share_matrix|eligible_lenders_for|recommend_lenders|find_duplicate_properties|application_deficiency_list|customer_existing_emi|get_timeline|get_comments|resolve_sales_hierarchy|missing_inspection_photos|current_workflow_state|available_transitions|available_status_changes)$'
       and p.prosrc not like '%assert_staff%'
  loop
    def := pg_get_functiondef(f.oid);
    if f.lanname = 'sql' then
      guarded := replace(def, 'AS $function$', 'AS $function$' || E'\n  select public.assert_staff();');
    elsif f.lanname = 'plpgsql' then
      -- \r: functions pasted from Windows are stored with CRLF line endings.
      guarded := regexp_replace(def, '\n([ \t]*)begin([ \t\r]*)\n', E'\n\\1begin\n  perform public.assert_staff();\n', 'i');
    else
      continue;
    end if;
    if guarded = def then
      raise exception 'Could not add the staff check to %', f.proname;
    end if;
    execute guarded;
  end loop;
end $$;

-- ── 3. Maintenance functions are not for any signed-in user ──────────────────
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure::text as sig from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and p.prosecdef
       and p.proname in ('cancel_workflow', 'escalate_overdue_deficiencies', 'escalate_overdue_queries', 'escalate_overdue_tasks',
         'expire_stale_sessions', 'send_task_reminders', 'sweep_sanction_expiry', 'sweep_sla_breaches', 'purge_rate_limits',
         'reclaim_stale_deliveries', 'claim_event_deliveries', 'complete_event_delivery', 'replay_event_delivery',
         'dispatch_notification', 'dispatch_event_worker', 'reset_rate_limit', 'revoke_user_sessions', 'onb_load',
         'onb_next_number', 'onb_notify', 'onb_notify_permission', 'onb_notify_role', 'onb_recompute_verification', 'onb_log',
         'hr_cand_move', 'hr_log', 'hr_load_candidate', 'hr_load_request', 'hr_copy_candidate_to_employee')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

notify pgrst, 'reload schema';
