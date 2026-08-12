-- ═══════════════════════════════════════════════════════════════════════════
-- 0031 — RLS FOR ENGINE TABLES & REALTIME PUBLICATION
-- Phase 06 · Steps 7, 8
-- ═══════════════════════════════════════════════════════════════════════════
-- Every table added in Phase 06 gets RLS enabled, forced, and at least one
-- policy. Deny-by-default, exactly as in Phase 04.
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══════════════════════════════════════════════════════════════════════════
-- 1. ENABLE + FORCE ON EVERYTHING NEW
-- ═══════════════════════════════════════════════════════════════════════════

do $$
declare
  t text;
  engine_tables text[] := array[
    'event_types','domain_events','event_subscriptions','event_deliveries',
    'workflow_actions','status_transitions','status_history','timeline_entries',
    'assignments','task_types','tasks',
    'approval_steps','approval_decisions',
    'comments','comment_mentions','comment_attachments',
    'notification_rules','business_error_codes'
  ];
begin
  foreach t in array engine_tables loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
  end loop;
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 2. CONFIGURATION TABLES  (read by all; written by admins)
-- ═══════════════════════════════════════════════════════════════════════════
-- The client needs these to render: which transitions exist, what an error
-- code means, which task types are available. None is sensitive.

do $$
declare
  t text;
  config_tables text[] := array[
    'event_types','event_subscriptions','workflow_actions',
    'status_transitions','task_types','notification_rules','business_error_codes'
  ];
begin
  foreach t in array config_tables loop
    execute format($f$
      create policy %I on public.%I
        for select to authenticated using (true)
    $f$, t || '_read', t);

    execute format($f$
      create policy %I on public.%I
        for all to authenticated
        using ((select is_super_admin()) or (select has_permission('workflow','configure')))
        with check ((select is_super_admin()) or (select has_permission('workflow','configure')))
    $f$, t || '_admin', t);
  end loop;
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 3. DOMAIN EVENTS & DELIVERIES
-- ═══════════════════════════════════════════════════════════════════════════
-- An event describes something that happened to an entity. A user may read it
-- only if they could see that entity — otherwise the event log becomes a side
-- channel that leaks the existence of records RLS is hiding.
--
-- Scope is approximated from the event's denormalised org/department context
-- plus actorship. It is deliberately conservative.

create policy domain_events_read on public.domain_events
  for select to authenticated
  using (
    (select is_super_admin())
    or (select auth_scope_level()) = 'company'
    or actor_user_id = (select auth_user_id())
    or org_unit_id in (select unnest(auth_org_unit_scope()))
    or department_id = (select auth_department_id())
    or (select has_permission('audit_logs','audit_view'))
  );

-- Events are written only by emit_event() (SECURITY DEFINER). No INSERT,
-- UPDATE or DELETE policy exists, so the log is append-only from every client.

create policy event_deliveries_read on public.event_deliveries
  for select to authenticated
  using ((select is_super_admin()) or (select has_permission('settings','view')));

-- ═══════════════════════════════════════════════════════════════════════════
-- 4. TIMELINE
-- ═══════════════════════════════════════════════════════════════════════════
-- Internal entries are invisible to customers and partners. This is enforced
-- here as well as in get_timeline(), because a future caller might query the
-- table directly.

create policy timeline_read on public.timeline_entries
  for select to authenticated
  using (
    (select is_super_admin())
    -- Staff see everything they have scope for.
    or ((select auth_employee_id()) is not null
        and ((select auth_scope_level()) = 'company'
             or department_id = (select auth_department_id())
             or actor_user_id = (select auth_user_id())
             or (select has_permission('applications','view'))))
    -- External principals see only non-internal entries.
    or (not is_internal
        and ((select auth_customer_id()) is not null or (select auth_partner_id()) is not null))
  );

-- Written only by write_timeline() / the domain-event trigger.

-- ═══════════════════════════════════════════════════════════════════════════
-- 5. STATUS HISTORY
-- ═══════════════════════════════════════════════════════════════════════════

create policy status_history_read on public.status_history
  for select to authenticated
  using (
    (select is_super_admin())
    or (select auth_employee_id()) is not null
    or changed_by = (select auth_user_id())
  );

-- ═══════════════════════════════════════════════════════════════════════════
-- 6. ASSIGNMENTS
-- ═══════════════════════════════════════════════════════════════════════════

create policy assignments_read on public.assignments
  for select to authenticated
  using (
    (select is_super_admin())
    or (select auth_scope_level()) = 'company'
    or assigned_to_employee_id in (select unnest(auth_team_scope()))
    or assigned_to_department_id = (select auth_department_id())
    or assigned_to_partner_id in (select unnest(auth_partner_scope()))
    or org_unit_id in (select unnest(auth_org_unit_scope()))
    or assigned_by = (select auth_user_id())
  );

-- Assignment changes go through assign_entity(); direct writes need authority.
create policy assignments_write on public.assignments
  for all to authenticated
  using ((select has_permission('applications','assign'))
         or (select has_permission('leads','assign'))
         or (select is_super_admin()))
  with check ((select has_permission('applications','assign'))
         or (select has_permission('leads','assign'))
         or (select is_super_admin()));

-- ═══════════════════════════════════════════════════════════════════════════
-- 7. TASKS
-- ═══════════════════════════════════════════════════════════════════════════

create policy tasks_read on public.tasks
  for select to authenticated
  using (
    (select is_super_admin())
    or (select auth_scope_level()) = 'company'
    or department_id = (select auth_department_id())
    or org_unit_id in (select unnest(auth_org_unit_scope()))
    or created_by = (select auth_user_id())
    or exists (
      select 1 from assignments a
      where a.entity_type = 'task' and a.entity_id = tasks.id
        and a.released_at is null
        and (a.assigned_to_employee_id in (select unnest(auth_team_scope()))
             or a.assigned_to_department_id = (select auth_department_id()))
    )
  );

create policy tasks_insert on public.tasks
  for insert to authenticated
  with check ((select auth_employee_id()) is not null);

create policy tasks_update on public.tasks
  for update to authenticated
  using (
    (select is_super_admin())
    or created_by = (select auth_user_id())
    or exists (
      select 1 from assignments a
      where a.entity_type = 'task' and a.entity_id = tasks.id
        and a.released_at is null
        and a.assigned_to_employee_id in (select unnest(auth_team_scope()))
    )
  )
  with check (true);

-- ═══════════════════════════════════════════════════════════════════════════
-- 8. APPROVALS
-- ═══════════════════════════════════════════════════════════════════════════

create policy approval_steps_read on public.approval_steps
  for select to authenticated
  using (
    (select is_super_admin())
    or exists (
      select 1 from approval_requests ar
      where ar.id = approval_steps.approval_request_id
        and (ar.requested_by = (select auth_user_id())
             or (select auth_scope_level()) = 'company')
    )
    or can_decide_step(approval_steps.id)
  );

-- Decisions are recorded by decide_approval() only. Read access is broad
-- within staff because the approval trail is an accountability record.
create policy approval_decisions_read on public.approval_decisions
  for select to authenticated
  using (
    (select is_super_admin())
    or (select auth_employee_id()) is not null
    or decided_by = (select auth_user_id())
  );

-- ═══════════════════════════════════════════════════════════════════════════
-- 9. COMMENTS
-- ═══════════════════════════════════════════════════════════════════════════
-- The visibility boundary. A customer must never read an internal credit note.

create policy comments_read on public.comments
  for select to authenticated
  using (
    deleted_at is null
    and (
      (select is_super_admin())
      -- Staff: internal, outward-facing, and their own department's notes.
      or ((select auth_employee_id()) is not null
          and (visibility in ('internal','customer','partner','approval')
               or (visibility = 'department'
                   and department_id = (select auth_department_id()))))
      -- Customer: customer-visible only.
      or ((select auth_customer_id()) is not null and visibility = 'customer')
      -- Partner: partner-visible only.
      or ((select auth_partner_id()) is not null and visibility = 'partner')
    )
  );

create policy comments_insert on public.comments
  for insert to authenticated
  with check (
    author_user_id = (select auth_user_id())
    -- External principals may only post outward-facing comments; they can
    -- never create an "internal" note.
    and (
      (select auth_employee_id()) is not null
      or ((select auth_customer_id()) is not null and visibility = 'customer')
      or ((select auth_partner_id())  is not null and visibility = 'partner')
    )
  );

-- Authors may edit their own comment; nobody may edit another's.
create policy comments_update_own on public.comments
  for update to authenticated
  using (author_user_id = (select auth_user_id()))
  with check (author_user_id = (select auth_user_id()));

create policy comment_mentions_read on public.comment_mentions
  for select to authenticated
  using (
    mentioned_user_id = (select auth_user_id())
    or exists (select 1 from comments c where c.id = comment_mentions.comment_id)
  );

create policy comment_mentions_update on public.comment_mentions
  for update to authenticated
  using (mentioned_user_id = (select auth_user_id()))
  with check (mentioned_user_id = (select auth_user_id()));

create policy comment_attachments_read on public.comment_attachments
  for select to authenticated
  using (exists (select 1 from comments c where c.id = comment_attachments.comment_id));

create policy comment_attachments_write on public.comment_attachments
  for insert to authenticated
  with check (exists (
    select 1 from comments c
    where c.id = comment_attachments.comment_id
      and c.author_user_id = (select auth_user_id())));

-- ═══════════════════════════════════════════════════════════════════════════
-- 10. GRANTS
-- ═══════════════════════════════════════════════════════════════════════════

grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
revoke all on all tables in schema public from anon;

-- ═══════════════════════════════════════════════════════════════════════════
-- 11. REALTIME PUBLICATION  (Step 8)
-- ═══════════════════════════════════════════════════════════════════════════
-- Supabase Realtime streams changes from the `supabase_realtime` publication.
-- On a plain PostgreSQL instance that publication does not exist, so this block
-- is guarded and becomes a no-op locally.
--
-- IMPORTANT: Realtime respects RLS. A client subscribing to `tasks` receives
-- only rows its policies permit — the publication widens the stream, not the
-- security boundary.

do $$
declare
  t text;
  realtime_tables text[] := array[
    'notifications',       -- badge + toast
    'tasks',               -- work queue
    'assignments',         -- ownership changes
    'timeline_entries',    -- live timeline
    'comments',            -- live discussion
    'workflow_instances',  -- stage changes
    'approval_requests',   -- approval queue
    'domain_events'        -- generic hook for dashboards
  ];
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    raise notice 'Publication supabase_realtime not found - skipping (expected on local PostgreSQL).';
    return;
  end if;

  foreach t in array realtime_tables loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
      raise notice 'Realtime enabled for %', t;
    end if;
  end loop;
end
$$;

-- REPLICA IDENTITY FULL makes the OLD row available to subscribers on UPDATE
-- and DELETE. Without it a client sees only the primary key and cannot tell
-- what changed. Applied only where the UI needs the diff.
alter table notifications      replica identity full;
alter table tasks              replica identity full;
alter table assignments        replica identity full;
alter table workflow_instances replica identity full;

comment on table timeline_entries is
  'Read-optimised projection of domain_events, streamed over Realtime. '
  'REPLICA IDENTITY is left DEFAULT here: entries are insert-only, so the OLD '
  'row is never needed and FULL would double WAL volume on the busiest table.';
