-- ═══════════════════════════════════════════════════════════════════════════
-- 0061 — ADD product_categories/products TO supabase_realtime
-- ═══════════════════════════════════════════════════════════════════════════
-- The new /products page (see docs/RUNTIME_APPLICATION_AUDIT.md RC-2 and
-- src/data/products.ts) subscribes to these two tables via
-- `useRealtime("products")`. Same guarded, idempotent pattern as 0059/0031 —
-- safe to run even if production's publication already carries these two
-- tables from a dashboard toggle outside this repo's migration history (see
-- 0059's note on that drift); this is a no-op in that case.
-- ═══════════════════════════════════════════════════════════════════════════

\set ON_ERROR_STOP on
begin;

do $$
declare
  t text;
  realtime_tables text[] := array[
    'product_categories', 'products'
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
