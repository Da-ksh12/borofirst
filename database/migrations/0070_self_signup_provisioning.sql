-- ═══════════════════════════════════════════════════════════════════════════
-- 0070 — PROVISION A public.users ROW FOR GENUINE SELF-SIGNUP
-- ═══════════════════════════════════════════════════════════════════════════
-- Found during the final pre-UAT hardening pass: "Apply Now", the primary
-- call-to-action across the entire marketing site, led an anonymous visitor
-- to a sign-in wall. Root cause was architectural, not a routing bug —
-- `leads_insert` (0021) requires `to authenticated`, self-signup was off
-- (`enable_signup = false`), and — per 0058's own comment — there was no
-- other lead-creation path for a self-service customer: "no public/anon RPC,
-- no Edge Function". A brand-new prospect had no way to ever become a
-- `public.users` row at all.
--
-- Turning on self-signup alone is not enough: every existing account-
-- provisioning path (admin-create-user, admin-create-partner) creates the
-- `auth.users` identity AND the matching `public.users`/`user_roles` rows
-- together, explicitly, in application code — there has never been a trigger
-- that does this automatically, because there has never been a path where
-- `auth.users` gained a row without that same code creating `public.users`
-- moments later. `supabase.auth.signUp()` called directly from the browser
-- breaks that assumption: it inserts into `auth.users` with nothing else
-- involved, so without this trigger the person would have a working Auth
-- identity and be permanently invisible to the rest of the schema —
-- get_my_auth_context() would return unauthenticated forever, the same
-- failure mode 0062 fixed for invited users who never got activated.
--
-- Must not fire for admin-invited accounts (provision themselves via their
-- own Edge Function moments later — this trigger would otherwise race that
-- insert and create a duplicate, wrongly-classified profile for someone an
-- admin is deliberately creating as staff or a partner), and — found while
-- testing this migration locally — must not fire for the seven SQL test
-- suites either, every one of which inserts fixture rows straight into
-- `auth.users` with neither `invited_at` nor any metadata at all. Keying
-- only off "no invited_at" broke every one of them the moment this trigger
-- was added: `raise exception` on a missing `full_name` doesn't just refuse
-- a bad self-signup, it aborts whatever transaction the insert was part of,
-- which for a fixture is the whole test.
--
-- The fix is to require a POSITIVE signal instead of ruling out a negative
-- one: only `full_name` present in `raw_user_meta_data` — which nothing but
-- this migration's own signup form (`src/pages/apply/page.tsx`) sets — makes
-- this trigger act at all. Everything else, admin invites, test fixtures,
-- any future path nobody has thought of yet, is silently left alone. A
-- provisioning failure for a real signup attempt (e.g. no "customer" role
-- configured) still raises and rolls back that one transaction so signUp()
-- surfaces a real error instead of a silently broken account — it just no
-- longer treats "no metadata" itself as an error condition.
-- ═══════════════════════════════════════════════════════════════════════════

\set ON_ERROR_STOP on
begin;

create or replace function provision_self_signup_user()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_company_id uuid;
  v_role_id    uuid;
  v_user_id    uuid;
  v_full_name  text;
  v_phone      text;
begin
  -- Positive signal, not a negative one: only act when this insert carries
  -- the one thing that means "came through the self-signup form" and
  -- nothing else does. Admin invites, test fixtures and anything else that
  -- inserts into auth.users are left completely untouched.
  v_full_name := nullif(trim(new.raw_user_meta_data->>'full_name'), '');
  if v_full_name is null then
    return new;
  end if;

  if new.invited_at is not null then
    return new;
  end if;

  if exists (select 1 from users where auth_user_id = new.id) then
    return new;
  end if;

  select id into v_company_id from companies order by created_at limit 1;
  if v_company_id is null then
    raise exception 'No company configured — cannot provision a self-signed-up user' using errcode = '22023';
  end if;

  select id into v_role_id from roles where company_id = v_company_id and code = 'customer';
  if v_role_id is null then
    raise exception 'No "customer" role configured for this company' using errcode = '22023';
  end if;

  v_phone := nullif(trim(new.raw_user_meta_data->>'phone'), '');

  insert into users (auth_user_id, principal_type, full_name, email, phone, status)
  values (new.id, 'customer', v_full_name, new.email, v_phone, 'pending_activation')
  returning id into v_user_id;

  insert into user_roles (user_id, role_id) values (v_user_id, v_role_id);

  return new;
end;
$$;

comment on function provision_self_signup_user is
  'Creates the public.users + user_roles rows a genuine self-signup (as '
  'opposed to an admin invite, which provisions itself) needs to become a '
  'real customer principal — without this, get_my_auth_context() would '
  'never resolve for them, the same silent-forever failure 0062 fixed for '
  'unactivated invitees.';

drop trigger if exists trg_provision_self_signup_user on auth.users;
create trigger trg_provision_self_signup_user
  after insert on auth.users
  for each row execute function provision_self_signup_user();

commit;
