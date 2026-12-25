-- ═══════════════════════════════════════════════════════════════════════════
-- 0000 — LOCAL VALIDATION SHIM
--
-- ███ DO NOT APPLY THIS FILE TO SUPABASE ███
--
-- Supabase already provides the `auth` and `storage` schemas, the `auth.users`
-- table, and the `auth.uid()` / `auth.jwt()` helper functions. This file
-- recreates the minimum surface of those objects so the remaining migrations
-- can be executed and validated against a plain PostgreSQL instance.
--
-- Apply order locally:  0000, then 0001..00NN
-- Apply order Supabase: 0001..00NN  (skip this file)
-- ═══════════════════════════════════════════════════════════════════════════

create schema if not exists auth;
create schema if not exists storage;

-- Minimal stand-in for Supabase's auth.users. `raw_user_meta_data` and
-- `invited_at` were added alongside 0070 (self-signup provisioning) — that
-- migration's trigger reads both, and without them here every local test
-- that inserts a fixture row into auth.users fails outright with "record
-- \"new\" has no field \"raw_user_meta_data\"", not just a skipped trigger.
create table if not exists auth.users (
  id                 uuid primary key default gen_random_uuid(),
  email              text unique,
  phone              text,
  email_confirmed_at timestamptz,
  invited_at         timestamptz,
  raw_user_meta_data jsonb not null default '{}'::jsonb,
  created_at         timestamptz not null default now()
);

-- Supabase resolves these from the request JWT. Locally they read a GUC so a
-- test session can impersonate a user:  set local request.jwt.claim.sub = '...';
create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;

create or replace function auth.jwt()
returns jsonb
language sql
stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claims', true), '')::jsonb,
    '{}'::jsonb
  );
$$;

create or replace function auth.role()
returns text
language sql
stable
as $$
  select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), 'anon');
$$;

-- Minimal stand-in for Supabase Storage.
create table if not exists storage.buckets (
  id                 text primary key,
  name               text not null,
  public             boolean not null default false,
  file_size_limit    bigint,
  allowed_mime_types text[],
  created_at         timestamptz not null default now()
);

create table if not exists storage.objects (
  id         uuid primary key default gen_random_uuid(),
  bucket_id  text references storage.buckets (id),
  name       text not null,
  owner      uuid,
  metadata   jsonb,
  created_at timestamptz not null default now()
);

create or replace function storage.foldername(name text)
returns text[]
language sql
immutable
as $$
  select string_to_array(name, '/');
$$;

-- Roles Supabase creates by default; policies below reference them by name.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin noinherit bypassrls;
  end if;
end
$$;
