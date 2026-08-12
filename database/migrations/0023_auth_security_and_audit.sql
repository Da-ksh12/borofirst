-- ═══════════════════════════════════════════════════════════════════════════
-- 0023 — AUTH SECURITY, SESSION MANAGEMENT & IAM AUDIT
-- Phase 05 · Steps 12, 13
-- ═══════════════════════════════════════════════════════════════════════════
-- Supabase Auth owns credentials, JWT issuance and refresh. This migration adds
-- what Supabase does NOT provide and the documentation requires:
--   · Application-level session records with idle timeout (Phase 19 §1)
--   · Rate limiting on authentication attempts (Phase 19 §11)
--   · Password history and policy enforcement (Phase 19 §1)
--   · Authorisation-denial logging (Phase 19 §5 "Unauthorized Access")
--   · Automatic audit of every role / permission / department change
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══════════════════════════════════════════════════════════════════════════
-- 1. APPLICATION SESSIONS
-- ═══════════════════════════════════════════════════════════════════════════
-- Supabase's JWT has a fixed expiry and no concept of idle timeout or forced
-- revocation. This table gives the application both, plus the "active sessions"
-- view Phase 20 requires on the admin dashboard.

create table user_sessions (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references users (id) on delete cascade,

  -- Correlates with the Supabase refresh-token session where available.
  supabase_session_id text,
  device_id         text,

  ip_address        inet,
  user_agent        text,
  location_label    text,

  started_at        timestamptz not null default now(),
  last_activity_at  timestamptz not null default now(),
  -- Absolute expiry. "Remember me" extends this, never the idle timeout.
  expires_at        timestamptz not null,
  idle_timeout_minutes integer not null default 30 check (idle_timeout_minutes > 0),
  is_remembered     boolean not null default false,

  -- manual | idle_timeout | absolute_expiry | forced | password_change
  -- | concurrent_limit
  ended_at          timestamptz,
  end_reason        text,

  mfa_verified      boolean not null default false,

  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),

  constraint user_sessions_end_reason check (end_reason is null or end_reason in
    ('manual','idle_timeout','absolute_expiry','forced','password_change','concurrent_limit')),
  constraint user_sessions_expiry check (expires_at > started_at)
);

create index idx_user_sessions_user on user_sessions (user_id, started_at desc);
create index idx_user_sessions_active on user_sessions (user_id) where ended_at is null;
create index idx_user_sessions_expiry on user_sessions (expires_at) where ended_at is null;

comment on column user_sessions.idle_timeout_minutes is
  'Ref: Phase 19 §Session timeout. "Remember me" extends expires_at only — an '
  'idle session still terminates, so an unattended machine is not a way in.';

-- ═══════════════════════════════════════════════════════════════════════════
-- 2. RATE LIMITING   (Ref: Phase 19 §11; Step 13)
-- ═══════════════════════════════════════════════════════════════════════════
-- Keyed on an arbitrary bucket so the same mechanism covers login-by-email,
-- login-by-IP, password reset and OTP requests.

create table auth_rate_limits (
  id            uuid primary key default gen_random_uuid(),
  -- login_email | login_ip | password_reset | otp_request | api_key
  bucket        text not null,
  -- The email, IP or user id being limited.
  subject       text not null,

  attempt_count integer not null default 1 check (attempt_count >= 0),
  window_started_at timestamptz not null default now(),
  last_attempt_at   timestamptz not null default now(),

  -- Set when the limit trips; requests are refused until this passes.
  blocked_until timestamptz,

  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),

  constraint auth_rate_limits_bucket check (bucket in
    ('login_email','login_ip','password_reset','otp_request','api_key'))
);

create unique index uq_auth_rate_limits on auth_rate_limits (bucket, subject);
create index idx_auth_rate_limits_blocked on auth_rate_limits (blocked_until)
  where blocked_until is not null;

-- Atomically records an attempt and reports whether the caller is now blocked.
-- SECURITY DEFINER: the anon role must be able to call this during login,
-- before any identity exists.
create or replace function check_rate_limit(
  p_bucket        text,
  p_subject       text,
  p_max_attempts  integer default 5,
  p_window_minutes integer default 15,
  p_block_minutes integer default 30
)
returns table (allowed boolean, attempts_remaining integer, blocked_until timestamptz)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_row auth_rate_limits%rowtype;
begin
  select * into v_row
  from auth_rate_limits
  where bucket = p_bucket and subject = p_subject
  for update;

  -- Currently blocked.
  if found and v_row.blocked_until is not null and v_row.blocked_until > now() then
    return query select false, 0, v_row.blocked_until;
    return;
  end if;

  -- No record, or the window has rolled over: start fresh.
  if not found
     or v_row.window_started_at < now() - make_interval(mins => p_window_minutes)
     or (v_row.blocked_until is not null and v_row.blocked_until <= now())
  then
    insert into auth_rate_limits (bucket, subject, attempt_count, window_started_at,
                                  last_attempt_at, blocked_until)
    values (p_bucket, p_subject, 1, now(), now(), null)
    on conflict (bucket, subject) do update
      set attempt_count = 1,
          window_started_at = now(),
          last_attempt_at = now(),
          blocked_until = null;
    return query select true, p_max_attempts - 1, null::timestamptz;
    return;
  end if;

  -- Within the window: increment and decide.
  update auth_rate_limits
     set attempt_count = attempt_count + 1,
         last_attempt_at = now(),
         blocked_until = case
           when attempt_count + 1 >= p_max_attempts
           then now() + make_interval(mins => p_block_minutes)
           else null end
   where bucket = p_bucket and subject = p_subject
  returning * into v_row;

  return query select
    (v_row.blocked_until is null),
    greatest(0, p_max_attempts - v_row.attempt_count),
    v_row.blocked_until;
end;
$$;

-- Cleared on a successful authentication.
create or replace function reset_rate_limit(p_bucket text, p_subject text)
returns void
language sql
security definer
set search_path = pg_catalog, public
as $$
  delete from auth_rate_limits where bucket = p_bucket and subject = p_subject;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 3. PASSWORD POLICY & HISTORY   (Ref: Phase 19 §1 Password Policy)
-- ═══════════════════════════════════════════════════════════════════════════
-- Supabase enforces a minimum length only. The documented policy requires
-- complexity, expiry and history, so those live here.

create table password_policies (
  id                      uuid primary key default gen_random_uuid(),
  company_id              uuid not null references companies (id) on delete cascade,
  min_length              smallint not null default 12 check (min_length >= 8),
  require_uppercase       boolean not null default true,
  require_lowercase       boolean not null default true,
  require_number          boolean not null default true,
  require_special         boolean not null default true,
  expiry_days             integer check (expiry_days is null or expiry_days > 0),
  history_count           smallint not null default 5 check (history_count >= 0),
  max_failed_attempts     smallint not null default 5,
  lockout_minutes         integer not null default 30,
  -- Ref: Phase 19 §1 — MFA mandatory for privileged roles.
  mfa_required_role_codes text[] not null default array[
    'super_admin','system_admin','md','ceo','cfo','cto',
    'finance_manager','payout_manager','accounts_manager','banking_manager'
  ],
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  updated_by              uuid references users (id) on delete set null
);

create unique index uq_password_policies_company on password_policies (company_id);

-- Only hashes are retained, never a recoverable password.
create table password_history (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references users (id) on delete cascade,
  password_hash text not null,
  changed_at    timestamptz not null default now(),
  changed_by    uuid references users (id) on delete set null,
  -- self_service | admin_reset | forced_expiry | first_login
  change_reason text not null default 'self_service',

  constraint password_history_reason check (change_reason in
    ('self_service','admin_reset','forced_expiry','first_login'))
);

create index idx_password_history_user on password_history (user_id, changed_at desc);

comment on table password_history is
  'Ref: Phase 19 §1 "Password history". Stores hashes only. Supabase Auth holds '
  'the live credential; this table exists solely to reject reuse of the last N.';

-- ═══════════════════════════════════════════════════════════════════════════
-- 4. AUTHORISATION DENIAL LOG   (Ref: Phase 19 §5 "Unauthorized Access")
-- ═══════════════════════════════════════════════════════════════════════════
-- Distinct from login_history: this records an AUTHENTICATED user attempting
-- something they are not permitted to do — the more interesting signal.

create table audit.authorization_denials (
  id                bigserial primary key,
  user_id           uuid,
  user_email        text,

  -- route | api | edge_function | rls | server_action | workflow | engine
  -- ('workflow'/'engine' cover denials raised inside the business engine —
  --  a refused workflow transition or status change. Added in Phase 06.)
  surface           text not null,
  attempted_path    text,
  http_method       text,

  required_permission text,
  required_role       text,
  user_permissions_snapshot text[],

  -- missing_permission | missing_role | wrong_department | out_of_scope
  -- | not_owner | inactive_user | session_expired | rate_limited
  denial_reason     text not null,

  entity_type       text,
  entity_id         uuid,

  ip_address        inet,
  user_agent        text,
  session_id        text,

  occurred_at       timestamptz not null default now(),

  constraint authorization_denials_surface check (surface in
    ('route','api','edge_function','rls','server_action','workflow','engine')),
  constraint authorization_denials_reason check (denial_reason in
    ('missing_permission','missing_role','wrong_department','out_of_scope',
     'not_owner','inactive_user','session_expired','rate_limited','unknown'))
);

create index idx_auth_denials_user on audit.authorization_denials (user_id, occurred_at desc);
create index idx_auth_denials_time on audit.authorization_denials (occurred_at desc);
create index idx_auth_denials_reason on audit.authorization_denials (denial_reason, occurred_at desc);

comment on table audit.authorization_denials is
  'A spike here for one user is the strongest available signal of credential '
  'compromise or privilege probing. Retained under the audit retention policy.';

-- ═══════════════════════════════════════════════════════════════════════════
-- 5. IAM EVENT LOGGING FUNCTIONS
-- ═══════════════════════════════════════════════════════════════════════════
-- Called by the application (or Edge Functions) at the corresponding moment.
-- SECURITY DEFINER because clients hold no INSERT right on the audit schema.

create or replace function log_login_attempt(
  p_user_id       uuid,
  p_email         text,
  p_succeeded     boolean,
  p_auth_method   text default 'password',
  p_failure_reason text default null,
  p_ip            inet default null,
  p_user_agent    text default null,
  p_device_id     text default null,
  p_mfa_used      boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, audit
as $$
declare
  v_id uuid;
  v_recent_failures integer;
  v_suspicious boolean := false;
begin
  -- Flag as suspicious when this IP has failed repeatedly within the hour.
  -- The count is of PRIOR failures, so `>= 4` makes the 5th failure itself the
  -- first one flagged — matching the documented 5-attempt lockout threshold.
  if not p_succeeded and p_ip is not null then
    select count(*) into v_recent_failures
    from audit.login_history
    where ip_address = p_ip
      and not succeeded
      and occurred_at > now() - interval '1 hour';
    v_suspicious := v_recent_failures >= 4;
  end if;

  insert into audit.login_history (
    user_id, email_attempted, auth_method, succeeded, failure_reason,
    mfa_used, ip_address, user_agent, device_id, is_suspicious
  ) values (
    p_user_id, p_email, p_auth_method, p_succeeded, p_failure_reason,
    p_mfa_used, p_ip, p_user_agent, p_device_id, v_suspicious
  ) returning id into v_id;

  -- Maintain the lockout counter on the user record.
  if p_user_id is not null then
    if p_succeeded then
      update users
         set failed_login_count = 0,
             locked_until = null,
             last_login_at = now(),
             last_login_ip = p_ip
       where id = p_user_id;
      perform reset_rate_limit('login_email', lower(p_email));
    else
      update users
         set failed_login_count = failed_login_count + 1,
             locked_until = case
               when failed_login_count + 1 >= 5 then now() + interval '30 minutes'
               else locked_until end
       where id = p_user_id;
    end if;
  end if;

  return v_id;
end;
$$;

create or replace function log_authorization_denial(
  p_surface             text,
  p_denial_reason       text,
  p_attempted_path      text default null,
  p_required_permission text default null,
  p_required_role       text default null,
  p_entity_type         text default null,
  p_entity_id           uuid default null,
  p_ip                  inet default null,
  p_user_agent          text default null
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, audit
as $$
declare
  v_user_id uuid := auth_user_id();
  v_email   text;
begin
  select email into v_email from users where id = v_user_id;

  insert into audit.authorization_denials (
    user_id, user_email, surface, attempted_path,
    required_permission, required_role, denial_reason,
    entity_type, entity_id, ip_address, user_agent
  ) values (
    v_user_id, v_email, p_surface, p_attempted_path,
    p_required_permission, p_required_role, p_denial_reason,
    p_entity_type, p_entity_id, p_ip, p_user_agent
  );
end;
$$;

create or replace function log_activity(
  p_action      text,
  p_entity_type text,
  p_entity_id   uuid default null,
  p_entity_label text default null,
  p_description text default null,
  p_metadata    jsonb default null,
  p_severity    audit_severity default 'low'
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, audit
as $$
declare
  v_user_id uuid := auth_user_id();
  v_name    text;
  v_dept    uuid;
  v_org     uuid;
begin
  select u.full_name, e.department_id, e.org_unit_id
    into v_name, v_dept, v_org
  from users u
  left join employees e on e.user_id = u.id
  where u.id = v_user_id;

  insert into audit.activity_logs (
    actor_user_id, actor_name, department_id, org_unit_id,
    action, entity_type, entity_id, entity_label,
    description, metadata, severity
  ) values (
    v_user_id, v_name, v_dept, v_org,
    p_action, p_entity_type, p_entity_id, p_entity_label,
    p_description, p_metadata, p_severity
  );
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 6. AUTOMATIC IAM CHANGE AUDIT
-- ═══════════════════════════════════════════════════════════════════════════
-- Role, permission and department changes are privilege events. They are logged
-- automatically at HIGH severity so no code path can grant privilege silently.

create or replace function audit_iam_change()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, audit
as $$
declare
  v_actor  uuid := nullif(current_setting('app.current_user_id', true), '')::uuid;
  v_action text;
  v_label  text;
  v_target uuid;
begin
  if tg_table_name = 'user_roles' then
    v_action := case tg_op when 'INSERT' then 'role_granted'
                           when 'DELETE' then 'role_revoked'
                           else 'role_modified' end;
    v_target := coalesce(new.user_id, old.user_id);
    select 'role=' || r.code into v_label
    from roles r where r.id = coalesce(new.role_id, old.role_id);

  elsif tg_table_name = 'role_permissions' then
    v_action := case tg_op when 'INSERT' then 'permission_granted'
                           else 'permission_revoked' end;
    v_target := coalesce(new.role_id, old.role_id);
    select 'permission=' || p.code into v_label
    from permissions p where p.id = coalesce(new.permission_id, old.permission_id);

  elsif tg_table_name = 'employees' then
    if tg_op = 'UPDATE'
       and new.department_id is not distinct from old.department_id
       and new.reporting_manager_id is not distinct from old.reporting_manager_id
       and new.org_unit_id is not distinct from old.org_unit_id then
      return coalesce(new, old);          -- nothing privilege-relevant changed
    end if;
    v_action := 'employee_assignment_changed';
    v_target := coalesce(new.id, old.id);
    v_label  := 'employee';
  else
    return coalesce(new, old);
  end if;

  insert into audit.activity_logs (
    actor_user_id, action, entity_type, entity_id, entity_label,
    description, metadata, severity
  ) values (
    v_actor, v_action, tg_table_name, v_target, v_label,
    format('%s on %s', v_action, tg_table_name),
    jsonb_build_object(
      'operation', tg_op,
      'old', case when tg_op <> 'INSERT' then to_jsonb(old) end,
      'new', case when tg_op <> 'DELETE' then to_jsonb(new) end),
    'high'
  );

  return coalesce(new, old);
end;
$$;

create trigger trg_user_roles_iam_audit
  after insert or update or delete on user_roles
  for each row execute function audit_iam_change();

create trigger trg_role_permissions_iam_audit
  after insert or update or delete on role_permissions
  for each row execute function audit_iam_change();

create trigger trg_employees_iam_audit
  after update of department_id, reporting_manager_id, org_unit_id on employees
  for each row execute function audit_iam_change();

-- ═══════════════════════════════════════════════════════════════════════════
-- 7. SESSION MAINTENANCE
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function touch_session(p_session_id uuid)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_row user_sessions%rowtype;
begin
  select * into v_row from user_sessions where id = p_session_id for update;
  if not found or v_row.ended_at is not null then
    return false;
  end if;

  -- Absolute expiry.
  if v_row.expires_at <= now() then
    update user_sessions
       set ended_at = now(), end_reason = 'absolute_expiry'
     where id = p_session_id;
    return false;
  end if;

  -- Idle timeout.
  if v_row.last_activity_at < now() - make_interval(mins => v_row.idle_timeout_minutes) then
    update user_sessions
       set ended_at = now(), end_reason = 'idle_timeout'
     where id = p_session_id;
    return false;
  end if;

  update user_sessions set last_activity_at = now() where id = p_session_id;
  return true;
end;
$$;

-- Terminate every live session for a user. Called on password change, forced
-- logout, or account suspension.
create or replace function revoke_user_sessions(p_user_id uuid, p_reason text default 'forced')
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_count integer;
begin
  update user_sessions
     set ended_at = now(), end_reason = p_reason
   where user_id = p_user_id and ended_at is null;
  get diagnostics v_count = row_count;

  insert into audit.activity_logs (actor_user_id, action, entity_type, entity_id,
                                   description, severity)
  values (p_user_id, 'sessions_revoked', 'users', p_user_id,
          format('%s session(s) revoked: %s', v_count, p_reason), 'high');

  return v_count;
end;
$$;

-- Swept by a scheduled job; also safe to call ad hoc.
create or replace function expire_stale_sessions()
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_count integer;
begin
  update user_sessions
     set ended_at = now(),
         end_reason = case when expires_at <= now() then 'absolute_expiry'
                           else 'idle_timeout' end
   where ended_at is null
     and (expires_at <= now()
          or last_activity_at < now() - make_interval(mins => idle_timeout_minutes));
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- 8. EFFECTIVE PERMISSIONS VIEW   (drives login bootstrap and menu rendering)
-- ═══════════════════════════════════════════════════════════════════════════

create or replace view v_user_effective_permissions as
select
  u.id                as user_id,
  u.auth_user_id,
  p.code              as permission_code,
  p.resource,
  p.action,
  p.module,
  r.code              as via_role,
  r.scope_level
from users u
join user_roles ur       on ur.user_id = u.id
join roles r             on r.id = ur.role_id
join role_permissions rp on rp.role_id = r.id
join permissions p       on p.id = rp.permission_id
where u.deleted_at is null
  and u.status = 'active'
  and r.is_active and r.deleted_at is null
  and p.is_active
  and ur.valid_from <= now()
  and (ur.valid_until is null or ur.valid_until > now());

comment on view v_user_effective_permissions is
  'Flattened role→permission grants for active users. Read once at login to '
  'build the client permission set and navigation. Not a security boundary — '
  'RLS remains the enforcement point.';

-- Single-call login bootstrap: identity, org context, roles, permissions.
create or replace function get_my_auth_context()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_user_id uuid := auth_user_id();
  v_result  jsonb;
begin
  if v_user_id is null then
    return jsonb_build_object('authenticated', false);
  end if;

  select jsonb_build_object(
    'authenticated', true,
    'user', jsonb_build_object(
      'id', u.id,
      'full_name', u.full_name,
      'email', u.email,
      'phone', u.phone,
      'avatar_path', u.avatar_path,
      'status', u.status,
      'principal_type', u.principal_type,
      'mfa_enabled', u.mfa_enabled,
      'must_change_password', u.must_change_password,
      'last_login_at', u.last_login_at
    ),
    'employee', case when e.id is null then null else jsonb_build_object(
      'id', e.id,
      'employee_code', e.employee_code,
      'department_id', e.department_id,
      'department_name', d.name,
      'department_code', d.code,
      'designation_id', e.designation_id,
      'designation_name', dg.name,
      'org_unit_id', e.org_unit_id,
      'org_unit_name', ou.name,
      'reporting_manager_id', e.reporting_manager_id
    ) end,
    'partner_id',  (select p.id from partners  p where p.user_id = u.id and p.deleted_at is null),
    'customer_id', (select c.id from customers c where c.user_id = u.id and c.deleted_at is null),
    'roles', coalesce((
      select jsonb_agg(distinct jsonb_build_object(
        'code', r.code, 'name', r.name, 'scope_level', r.scope_level))
      from user_roles ur
      join roles r on r.id = ur.role_id
      where ur.user_id = u.id
        and r.is_active and r.deleted_at is null
        and ur.valid_from <= now()
        and (ur.valid_until is null or ur.valid_until > now())
    ), '[]'::jsonb),
    'permissions', coalesce((
      select jsonb_agg(distinct vp.permission_code)
      from v_user_effective_permissions vp
      where vp.user_id = u.id
    ), '[]'::jsonb),
    'scope_level', auth_scope_level()
  )
  into v_result
  from users u
  left join employees   e  on e.user_id = u.id and e.deleted_at is null
  left join departments d  on d.id = e.department_id
  left join designations dg on dg.id = e.designation_id
  left join org_units   ou on ou.id = e.org_unit_id
  where u.id = v_user_id;

  return coalesce(v_result, jsonb_build_object('authenticated', false));
end;
$$;

comment on function get_my_auth_context is
  'Login bootstrap (Phase 05 Step 11). One round trip returns identity, '
  'department, roles, permissions and scope — instead of six queries.';

-- ═══════════════════════════════════════════════════════════════════════════
-- 9. RLS ON THE NEW TABLES
-- ═══════════════════════════════════════════════════════════════════════════

alter table user_sessions      enable row level security;
alter table user_sessions      force row level security;
alter table auth_rate_limits   enable row level security;
alter table auth_rate_limits   force row level security;
alter table password_policies  enable row level security;
alter table password_policies  force row level security;
alter table password_history   enable row level security;
alter table password_history   force row level security;
alter table audit.authorization_denials enable row level security;
alter table audit.authorization_denials force row level security;

create policy user_sessions_own on public.user_sessions
  for select to authenticated
  using (user_id = (select auth_user_id()) or (select has_permission('users','view')));

create policy user_sessions_own_end on public.user_sessions
  for update to authenticated
  using (user_id = (select auth_user_id()) or (select has_permission('users','edit')))
  with check (user_id = (select auth_user_id()) or (select has_permission('users','edit')));

-- Rate limits are written only by SECURITY DEFINER functions; nobody reads them
-- directly (reading would reveal which accounts exist).
create policy auth_rate_limits_admin on public.auth_rate_limits
  for select to authenticated
  using ((select is_super_admin()));

create policy password_policies_read on public.password_policies
  for select to authenticated using (true);

create policy password_policies_write on public.password_policies
  for all to authenticated
  using ((select is_super_admin()) or (select has_permission('settings','configure')))
  with check ((select is_super_admin()) or (select has_permission('settings','configure')));

-- Password history is never readable by clients — only compared inside
-- SECURITY DEFINER functions. No SELECT policy is created deliberately.

create policy authorization_denials_read on audit.authorization_denials
  for select to authenticated
  using ((select has_permission('audit_logs','audit_view')) or (select is_super_admin()));

-- ═══════════════════════════════════════════════════════════════════════════
-- 10. GRANTS
-- ═══════════════════════════════════════════════════════════════════════════

grant select on v_user_effective_permissions to authenticated;
grant execute on function get_my_auth_context() to authenticated;
grant execute on function touch_session(uuid) to authenticated;
grant execute on function log_authorization_denial(text,text,text,text,text,text,uuid,inet,text) to authenticated;
grant execute on function log_activity(text,text,uuid,text,text,jsonb,audit_severity) to authenticated;

-- Rate limiting must be callable BEFORE authentication.
grant execute on function check_rate_limit(text,text,integer,integer,integer) to anon, authenticated;
grant execute on function reset_rate_limit(text,text) to anon, authenticated;
grant execute on function log_login_attempt(uuid,text,boolean,text,text,inet,text,text,boolean) to anon, authenticated;

-- Privileged: service_role only (Edge Functions).
revoke execute on function revoke_user_sessions(uuid,text) from public, anon, authenticated;
revoke execute on function expire_stale_sessions() from public, anon, authenticated;

-- ═══════════════════════════════════════════════════════════════════════════
-- 11. DEFAULT PASSWORD POLICY
-- ═══════════════════════════════════════════════════════════════════════════

insert into password_policies (company_id)
select id from companies
on conflict (company_id) do nothing;

-- ═══════════════════════════════════════════════════════════════════════════
-- 12. SCHEDULED JOB REGISTRATION
-- ═══════════════════════════════════════════════════════════════════════════

insert into scheduled_jobs (code, name, description, cron_expression, handler, is_enabled)
values
  ('expire_stale_sessions', 'Expire stale sessions',
   'Ends sessions past absolute expiry or idle timeout.',
   '*/15 * * * *', 'sql:expire_stale_sessions', true),
  ('purge_rate_limits', 'Purge expired rate-limit records',
   'Removes rate-limit rows whose block window has passed.',
   '0 * * * *', 'sql:purge_rate_limits', true)
on conflict (code) do nothing;

create or replace function purge_rate_limits()
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_count integer;
begin
  delete from auth_rate_limits
   where (blocked_until is null or blocked_until < now() - interval '1 day')
     and last_attempt_at < now() - interval '1 day';
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke execute on function purge_rate_limits() from public, anon, authenticated;
