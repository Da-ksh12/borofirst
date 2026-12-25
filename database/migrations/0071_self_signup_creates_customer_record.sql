-- ═══════════════════════════════════════════════════════════════════════════
-- 0071 — SELF-SIGNUP CREATES THE customers ROW, NOT JUST users
-- ═══════════════════════════════════════════════════════════════════════════
-- Found live while walking the actual end-to-end journey after 0070: a real
-- self-signed-up customer could sign in and reach the onboarding wizard, but
-- submitting it failed with "new row violates row-level security policy for
-- table leads" — the exact failure mode 0048 already diagnosed and fixed for
-- "customer submitting their own enquiry", but for a case 0048 didn't know
-- could exist yet: a customer with no `customers` row at all.
--
-- auth_customer_id() (0020) resolves via `customers.user_id`, not
-- `users.principal_type` — it requires an actual customers row to exist.
-- Before self-signup, every path that could reach /onboarding/customer as
-- role "customer" already had one (created by staff at some earlier point).
-- 0070 made "customer" a role a brand-new person can hold from the moment
-- they sign themselves up, with no customers row yet — so
-- leads_before_insert() (0048) silently filled in neither company_id nor
-- customer_id (both of its customer-path branches are gated on
-- v_customer_id is not null), and the freshly-inserted, unowned-by-anyone
-- row then failed leads_read's ownership check on the implicit
-- INSERT...RETURNING re-check.
--
-- The fix is not another branch in leads_before_insert() — it's giving a
-- self-signed-up customer the same thing every other path already has: a
-- real customers row from the start, not deferred to lead conversion. That
-- deferral was correct for staff/partner-sourced leads (the enquiry may
-- never convert, and customers is where PII commitments live), but a person
-- who just created their own account IS already a real prospective
-- customer — there is no "maybe" to defer.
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
  v_company_id  uuid;
  v_role_id     uuid;
  v_user_id     uuid;
  v_customer_id uuid;
  v_full_name   text;
  v_phone       text;
  v_first_name  text;
  v_last_name   text;
  v_space_pos   int;
begin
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

  -- Same split next_business_number()/customer_code convention every other
  -- customer-creating path (convert_lead_to_application, 0063) already uses.
  -- Signup collects one full_name field, not separate first/last like
  -- customers does — split on the first space; whatever the customer enters
  -- in the wizard's own Step 1 (which does have separate fields) lands on
  -- the lead, same as any other lead, and does not need to match this.
  v_space_pos := position(' ' in v_full_name);
  if v_space_pos > 0 then
    v_first_name := left(v_full_name, v_space_pos - 1);
    v_last_name := trim(substring(v_full_name from v_space_pos + 1));
  else
    v_first_name := v_full_name;
    v_last_name := null;
  end if;

  insert into customers (company_id, customer_code, first_name, last_name, phone, email, user_id)
  values (v_company_id, next_business_number(v_company_id, 'customer'), v_first_name, v_last_name, v_phone, new.email, v_user_id)
  returning id into v_customer_id;

  return new;
end;
$$;

comment on function provision_self_signup_user is
  'Creates the public.users + user_roles + customers rows a genuine '
  'self-signup (as opposed to an admin invite, which provisions itself) '
  'needs to actually work — without the customers row specifically, '
  'auth_customer_id() never resolves and leads_before_insert() (0048) '
  'cannot fill in company_id/customer_id, so the person''s own first '
  'application submission fails RLS. See 0070''s comment for the '
  'admin-invite / test-fixture exclusion logic, unchanged here.';

commit;
