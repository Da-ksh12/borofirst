-- QA environment prep (LOCAL ONLY — never apply to Supabase).
-- Run on a copy of a fully migrated database, after the seed files:
--   0001_geography_india.sql, 0002_import_master_data.sql, 0003_lead_sources.sql
--
-- 1. Every seeded user gets an auth identity so a signed JWT can act as them.
-- 2. auth.uid() also understands PostgREST's `request.jwt.claims` JSON setting
--    (PostgREST 10+ no longer sets the legacy per-claim settings), so real RLS
--    runs exactly as it does in Supabase.
-- 3. `authenticator` role so PostgREST can switch into anon/authenticated.

create or replace function auth.uid()
returns uuid language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    nullif((nullif(current_setting('request.jwt.claims', true), '')::jsonb) ->> 'sub', '')
  )::uuid;
$$;

insert into auth.users (id, email, raw_user_meta_data)
select gen_random_uuid(), u.email, '{}'::jsonb
  from users u
 where u.auth_user_id is null and u.email is not null
on conflict do nothing;

update users u set auth_user_id = a.id
  from auth.users a
 where u.auth_user_id is null and lower(a.email) = lower(u.email);

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'authenticator') then
    create role authenticator noinherit login password 'borofirst';
  end if;
  grant anon, authenticated to authenticator;
  grant usage on schema public, auth to anon, authenticated;
end $$;

-- 4. Mirror Supabase's default privileges: every table/sequence/function in
--    `public` is granted to anon/authenticated/service_role and ROW LEVEL SECURITY
--    does the restricting. Without this the local DB is stricter than production
--    and reports "permission denied" for tables Supabase would serve. Hardening
--    migrations that revoke on purpose (0081) must run AFTER this, as in prod.
grant all on all tables in schema public to anon, authenticated, service_role;
grant all on all sequences in schema public to anon, authenticated, service_role;
grant execute on all functions in schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;

select count(*) as users_with_identity from users where auth_user_id is not null;
