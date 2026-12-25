-- ═══════════════════════════════════════════════════════════════════════════
-- IAM TEST SUITE — Phase 05
-- Run after all migrations:
--   psql -d <db> -v ON_ERROR_STOP=1 -f database/tests/iam_test.sql
-- Any failed assertion raises and aborts.
-- ═══════════════════════════════════════════════════════════════════════════

set client_min_messages = notice;

-- Link the seeded test users to auth identities so auth.uid() can resolve them.
-- On Supabase this is done by the Auth Admin API; locally we stub it.
do $$
declare
  u record;
  v_auth uuid;
begin
  for u in select id, email from users where email like '%@borofirst.test' and auth_user_id is null
  loop
    v_auth := gen_random_uuid();
    insert into auth.users (id, email) values (v_auth, u.email) on conflict do nothing;
    update users set auth_user_id = v_auth where id = u.id;
  end loop;
  raise notice 'Linked test users to auth identities.';
end
$$;

-- Helper: impersonate a user for the current block.
create or replace function test_impersonate(p_email text)
returns void
language plpgsql
as $$
declare v_auth uuid;
begin
  select auth_user_id into v_auth from users where email = p_email;
  if v_auth is null then
    raise exception 'test user % has no auth identity', p_email;
  end if;
  perform set_config('request.jwt.claim.sub', v_auth::text, true);
end;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- TEST 1 — Login bootstrap returns a complete context
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare ctx jsonb;
begin
  perform test_impersonate('superadmin@borofirst.test');
  ctx := get_my_auth_context();

  if (ctx ->> 'authenticated')::boolean is not true then
    raise exception 'FAIL T1: super admin context not authenticated';
  end if;
  if ctx -> 'employee' ->> 'department_code' is null then
    raise exception 'FAIL T1: department not resolved in auth context';
  end if;
  if jsonb_array_length(ctx -> 'permissions') < 100 then
    raise exception 'FAIL T1: super admin has only % permissions',
      jsonb_array_length(ctx -> 'permissions');
  end if;
  if ctx ->> 'scope_level' <> 'company' then
    raise exception 'FAIL T1: super admin scope_level = %', ctx ->> 'scope_level';
  end if;

  raise notice 'PASS T1  auth context: % permissions, scope=%, dept=%',
    jsonb_array_length(ctx -> 'permissions'), ctx ->> 'scope_level',
    ctx -> 'employee' ->> 'department_code';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- TEST 2 — Permission sets differ by role (no accidental super-user)
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare n_admin int; n_rm int; n_tele int; n_cust int;
begin
  perform test_impersonate('superadmin@borofirst.test');
  n_admin := jsonb_array_length(get_my_auth_context() -> 'permissions');

  perform test_impersonate('rm1@borofirst.test');
  n_rm := jsonb_array_length(get_my_auth_context() -> 'permissions');

  perform test_impersonate('telecaller@borofirst.test');
  n_tele := jsonb_array_length(get_my_auth_context() -> 'permissions');

  perform test_impersonate('customer@borofirst.test');
  n_cust := jsonb_array_length(get_my_auth_context() -> 'permissions');

  -- Comparing telecaller's and customer's raw permission COUNT stopped being
  -- meaningful at 0058 (customer gained leads.create for self-service
  -- onboarding, tying telecaller's count) and definitively stopped at 0072
  -- (customer gained leads.edit too — walking the real onboarding wizard
  -- end-to-end as a genuine self-signed-up customer showed every step past
  -- the first is an UPDATE, not an INSERT, so leads.create alone left the
  -- wizard unable to ever complete; leads_update's own RLS still scopes it
  -- to can_access_case(), i.e. only the customer's own lead — customer now
  -- holds one MORE permission than telecaller by count, not by power). What
  -- actually matters — the internal staff hierarchy strictly decreasing, and
  -- an external party never approaching admin's authority — still holds and
  -- is what this asserts; two roles' raw counts crossing was never itself
  -- the invariant, just an artifact of counts that happened to differ before.
  if not (n_admin > n_rm and n_rm > n_tele) then
    raise exception 'FAIL T2: internal staff hierarchy not correctly ordered — admin=%, rm=%, telecaller=%',
      n_admin, n_rm, n_tele;
  end if;
  if not (n_cust < n_rm) then
    raise exception 'FAIL T2: customer (%) unexpectedly approaches RM-level authority (%)', n_cust, n_rm;
  end if;

  raise notice 'PASS T2  permission gradient: admin=% > rm=% > telecaller=%; customer=% (self-service only, RLS-scoped, well below rm)',
    n_admin, n_rm, n_tele, n_cust;
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- TEST 3 — has_permission() is accurate in both directions
-- ═══════════════════════════════════════════════════════════════════════════
do $$
begin
  perform test_impersonate('finance.mgr@borofirst.test');
  if not has_permission('payouts','approve') then
    raise exception 'FAIL T3: finance manager cannot approve payouts';
  end if;
  if has_permission('credit','approve') then
    raise exception 'FAIL T3: finance manager can approve CREDIT (privilege leak)';
  end if;

  perform test_impersonate('credit.mgr@borofirst.test');
  if not has_permission('credit','approve') then
    raise exception 'FAIL T3: credit manager cannot approve credit';
  end if;
  if has_permission('payouts','approve') then
    raise exception 'FAIL T3: credit manager can approve PAYOUTS (privilege leak)';
  end if;

  raise notice 'PASS T3  has_permission() correctly separates Finance and Credit authority';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- TEST 4 — Internal auditor is read-only
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare bad text[];
begin
  perform test_impersonate('auditor@borofirst.test');

  select array_agg(p.permission_code) into bad
  from v_user_effective_permissions p
  where p.user_id = auth_user_id()
    and p.action in ('create','edit','delete','approve','reject','configure','assign');

  if bad is not null then
    raise exception 'FAIL T4: auditor holds mutating permissions: %', bad;
  end if;
  if not has_permission('audit_logs','audit_view') then
    raise exception 'FAIL T4: auditor cannot read audit logs';
  end if;

  raise notice 'PASS T4  internal auditor is strictly read-only';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- TEST 5 — Hierarchy scope: a manager sees their downline, not their peers
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare
  v_team uuid[];
  v_rm2  uuid;
  v_rm1  uuid;
begin
  select e.id into v_rm1 from employees e join users u on u.id = e.user_id
   where u.email = 'rm1@borofirst.test';
  select e.id into v_rm2 from employees e join users u on u.id = e.user_id
   where u.email = 'rm2@borofirst.test';

  -- Indore team leader manages rm1 but NOT rm2 (who sits under Bhopal).
  perform test_impersonate('teamlead@borofirst.test');
  v_team := auth_team_scope();

  if not (v_rm1 = any (v_team)) then
    raise exception 'FAIL T5: team leader cannot see their own report (rm1)';
  end if;
  if v_rm2 = any (v_team) then
    raise exception 'FAIL T5: team leader can see rm2 from a different branch';
  end if;

  -- The RSM is above both branches and must see them both.
  perform test_impersonate('rsm@borofirst.test');
  v_team := auth_team_scope();
  if not (v_rm1 = any (v_team) and v_rm2 = any (v_team)) then
    raise exception 'FAIL T5: RSM cannot see both branch RMs';
  end if;

  raise notice 'PASS T5  hierarchy scope: TL sees rm1 only; RSM sees both branches';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- TEST 6 — Org-unit scope: branch manager is confined to their branch
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare
  v_scope uuid[];
  v_ind uuid; v_bpl uuid;
begin
  select id into v_ind from org_units where code = 'BR-IND';
  select id into v_bpl from org_units where code = 'BR-BPL';

  perform test_impersonate('branch.indore@borofirst.test');
  v_scope := auth_org_unit_scope();

  if not (v_ind = any (v_scope)) then
    raise exception 'FAIL T6: Indore manager cannot see their own branch';
  end if;
  if v_bpl = any (v_scope) then
    raise exception 'FAIL T6: Indore manager can see the Bhopal branch';
  end if;

  -- The RSM sits above the region and must see both branches.
  perform test_impersonate('rsm@borofirst.test');
  v_scope := auth_org_unit_scope();
  if not (v_ind = any (v_scope) and v_bpl = any (v_scope)) then
    raise exception 'FAIL T6: RSM org scope does not cover both branches';
  end if;

  raise notice 'PASS T6  org scope: branch isolation holds; region spans both';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- TEST 7 — Partner hierarchy: Master DSA sees sub-partner, not vice versa
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare
  v_scope uuid[];
  v_master uuid; v_sub uuid;
begin
  select id into v_master from partners where partner_code = 'PTR-MASTER-001';
  select id into v_sub    from partners where partner_code = 'PTR-SUB-001';

  perform test_impersonate('partner.master@borofirst.test');
  v_scope := auth_partner_scope();
  if not (v_master = any (v_scope) and v_sub = any (v_scope)) then
    raise exception 'FAIL T7: Master DSA cannot see its sub-partner';
  end if;

  perform test_impersonate('partner.sub@borofirst.test');
  v_scope := auth_partner_scope();
  if v_master = any (v_scope) then
    raise exception 'FAIL T7: sub-partner can see its Master DSA (upward leak)';
  end if;

  raise notice 'PASS T7  partner hierarchy is one-directional (master → sub only)';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- TEST 8 — RLS enforcement under the authenticated role
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare n int; v_auth uuid;
begin
  -- Customer sees only their own record.
  select auth_user_id into v_auth from users where email = 'customer@borofirst.test';
  perform set_config('request.jwt.claim.sub', v_auth::text, true);
  set local role authenticated;

  select count(*) into n from customers;
  if n <> 1 then
    raise exception 'FAIL T8: customer sees % customer rows (expected exactly 1)', n;
  end if;

  select count(*) into n from commission_rules;
  if n <> 0 then
    raise exception 'FAIL T8: customer sees % commission rules (expected 0)', n;
  end if;

  reset role;
  raise notice 'PASS T8  RLS: customer sees own record only, zero finance rows';
end
$$;

do $$
declare n int; v_auth uuid;
begin
  -- Partner sees their own partner row and their sub-partner.
  select auth_user_id into v_auth from users where email = 'partner.master@borofirst.test';
  perform set_config('request.jwt.claim.sub', v_auth::text, true);
  set local role authenticated;

  select count(*) into n from partners;
  if n < 2 then
    raise exception 'FAIL T8b: Master DSA sees % partner rows (expected >=2)', n;
  end if;

  reset role;
  raise notice 'PASS T8b RLS: Master DSA sees own + sub-partner (% rows)', n;
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- TEST 9 — Rate limiting
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare r record; i int;
begin
  perform reset_rate_limit('login_email', 'ratelimit@test');

  for i in 1..4 loop
    select * into r from check_rate_limit('login_email', 'ratelimit@test', 5, 15, 30);
    if not r.allowed then
      raise exception 'FAIL T9: blocked early at attempt %', i;
    end if;
  end loop;

  select * into r from check_rate_limit('login_email', 'ratelimit@test', 5, 15, 30);
  if r.allowed then
    raise exception 'FAIL T9: 5th attempt was allowed — limit not enforced';
  end if;
  if r.blocked_until is null then
    raise exception 'FAIL T9: blocked but no blocked_until set';
  end if;

  -- A successful login clears the counter.
  perform reset_rate_limit('login_email', 'ratelimit@test');
  select * into r from check_rate_limit('login_email', 'ratelimit@test', 5, 15, 30);
  if not r.allowed then
    raise exception 'FAIL T9: reset_rate_limit did not clear the block';
  end if;

  raise notice 'PASS T9  rate limiting blocks on the 5th attempt and clears on success';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- TEST 10 — Privilege changes are audited at HIGH severity
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare
  v_user uuid; v_role uuid; n_before int; n_after int; v_sev audit_severity;
begin
  select id into v_user from users where email = 'telecaller@borofirst.test';
  select id into v_role from roles where code = 'credit_manager';

  select count(*) into n_before from audit.activity_logs where action = 'role_granted';

  insert into user_roles (user_id, role_id) values (v_user, v_role)
  on conflict do nothing;

  select count(*) into n_after from audit.activity_logs where action = 'role_granted';
  if n_after <= n_before then
    raise exception 'FAIL T10: role grant was not audited';
  end if;

  select severity into v_sev from audit.activity_logs
   where action = 'role_granted' order by occurred_at desc limit 1;
  if v_sev <> 'high' then
    raise exception 'FAIL T10: role grant logged at severity % (expected high)', v_sev;
  end if;

  -- Revocation is audited too.
  delete from user_roles where user_id = v_user and role_id = v_role;
  if not exists (select 1 from audit.activity_logs where action = 'role_revoked') then
    raise exception 'FAIL T10: role revocation was not audited';
  end if;

  raise notice 'PASS T10 role grant and revocation audited at HIGH severity';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- TEST 11 — Login attempts update lockout state
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare
  v_user uuid; v_fails int; v_locked timestamptz; i int;
begin
  select id into v_user from users where email = 'rm2@borofirst.test';

  for i in 1..5 loop
    perform log_login_attempt(v_user, 'rm2@borofirst.test', false, 'password',
                              'invalid_credentials', '203.0.113.10'::inet);
  end loop;

  select failed_login_count, locked_until into v_fails, v_locked
    from users where id = v_user;

  if v_fails < 5 then
    raise exception 'FAIL T11: failed_login_count = % (expected >=5)', v_fails;
  end if;
  if v_locked is null or v_locked <= now() then
    raise exception 'FAIL T11: account not locked after 5 failures';
  end if;

  -- Suspicious flag should be set once the same IP fails repeatedly.
  if not exists (
    select 1 from audit.login_history
    where ip_address = '203.0.113.10'::inet and is_suspicious
  ) then
    raise exception 'FAIL T11: repeated failures from one IP not flagged suspicious';
  end if;

  -- A success clears it.
  perform log_login_attempt(v_user, 'rm2@borofirst.test', true, 'password',
                            null, '203.0.113.10'::inet);
  select failed_login_count, locked_until into v_fails, v_locked
    from users where id = v_user;
  if v_fails <> 0 or v_locked is not null then
    raise exception 'FAIL T11: successful login did not clear lockout';
  end if;

  raise notice 'PASS T11 lockout after 5 failures, suspicious-IP flag, cleared on success';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- TEST 12 — Session idle timeout and revocation
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare
  v_user uuid; v_session uuid; v_ok boolean; v_revoked int;
begin
  select id into v_user from users where email = 'rm1@borofirst.test';

  insert into user_sessions (user_id, expires_at, idle_timeout_minutes)
  values (v_user, now() + interval '8 hours', 30)
  returning id into v_session;

  if not touch_session(v_session) then
    raise exception 'FAIL T12: fresh session rejected';
  end if;

  -- Age it past the idle timeout.
  update user_sessions set last_activity_at = now() - interval '45 minutes'
   where id = v_session;

  if touch_session(v_session) then
    raise exception 'FAIL T12: idle session was accepted';
  end if;
  if (select end_reason from user_sessions where id = v_session) <> 'idle_timeout' then
    raise exception 'FAIL T12: idle session not marked idle_timeout';
  end if;

  -- Revocation ends all live sessions.
  insert into user_sessions (user_id, expires_at) values (v_user, now() + interval '8 hours');
  insert into user_sessions (user_id, expires_at) values (v_user, now() + interval '8 hours');
  v_revoked := revoke_user_sessions(v_user, 'password_change');
  if v_revoked < 2 then
    raise exception 'FAIL T12: revoke_user_sessions ended only % session(s)', v_revoked;
  end if;

  raise notice 'PASS T12 session idle timeout enforced; % sessions revoked on demand', v_revoked;
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- TEST 13 — Authorisation denials are recorded
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare n_before int; n_after int;
begin
  select count(*) into n_before from audit.authorization_denials;

  perform test_impersonate('telecaller@borofirst.test');
  perform log_authorization_denial(
    'route', 'missing_permission', '/payouts', 'payouts.view', null, null, null,
    '198.51.100.5'::inet, 'test-agent');

  select count(*) into n_after from audit.authorization_denials;
  if n_after <= n_before then
    raise exception 'FAIL T13: denial not recorded';
  end if;

  if not exists (
    select 1 from audit.authorization_denials
    where attempted_path = '/payouts' and required_permission = 'payouts.view'
      and user_email = 'telecaller@borofirst.test'
  ) then
    raise exception 'FAIL T13: denial recorded without user attribution';
  end if;

  raise notice 'PASS T13 authorisation denial logged with user, path and permission';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- TEST 14 — Every role has at least one permission (no dead roles)
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare orphans text[];
begin
  select array_agg(r.code) into orphans
  from roles r
  where r.is_active
    and r.deleted_at is null
    and not exists (select 1 from role_permissions rp where rp.role_id = r.id);

  if orphans is not null then
    raise exception 'FAIL T14: active roles with no permissions: %', orphans;
  end if;

  raise notice 'PASS T14 every active role has at least one permission';
end
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- TEST 15 — Every user has at least one role
-- ═══════════════════════════════════════════════════════════════════════════
do $$
declare orphans text[];
begin
  select array_agg(u.email) into orphans
  from users u
  where u.deleted_at is null
    and u.status = 'active'
    and not exists (select 1 from user_roles ur where ur.user_id = u.id);

  if orphans is not null then
    raise exception 'FAIL T15: active users with no role: %', orphans;
  end if;

  raise notice 'PASS T15 every active user holds at least one role';
end
$$;

\echo ''
\echo '════════════════════════════════════════════════'
\echo ' IAM TEST SUITE COMPLETE — all assertions passed'
\echo '════════════════════════════════════════════════'
