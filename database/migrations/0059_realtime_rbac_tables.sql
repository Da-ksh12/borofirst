-- ═══════════════════════════════════════════════════════════════════════════
-- 0059 — ADD users/roles/role_permissions/user_roles TO supabase_realtime
-- ═══════════════════════════════════════════════════════════════════════════
-- Live production's `supabase_realtime` publication (checked directly via
-- `pg_publication_tables`) already carries 36 tables — `leads`, `documents`,
-- `partners`, `employees`, `customers` and more among them — far beyond the
-- 8 migration 0031 added. That expansion happened outside any migration in
-- this repo (likely the Supabase dashboard's per-table realtime toggle), so
-- the migration history under-describes what production actually runs. Not
-- fixed here — reconciling the other ~28 tables is a separate exercise —
-- this migration only adds the 4 tables the "core entities" realtime pass
-- (Leads/Tasks/Users/Partners/Roles/Documents + every dashboard) needs that
-- are still genuinely missing: `users`, `roles`, `role_permissions`,
-- `user_roles`. Same guarded, idempotent pattern as 0031, safe to run
-- against a publication that already has unrelated tables in it.
-- ═══════════════════════════════════════════════════════════════════════════

\set ON_ERROR_STOP on
begin;

do $$
declare
  t text;
  realtime_tables text[] := array[
    'users', 'roles', 'role_permissions', 'user_roles'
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

commit;
