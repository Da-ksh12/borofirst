-- Admin tools (migration 0094): lead stage, GST on the partner fee, login ID / password, partner documents.
-- Everything is rolled back.   psql -d bf_qa -f database/tests/admin_tools_test.sql
begin;

-- The local copy of the sign-in tables is smaller than Supabase's; add what the function touches.
alter table auth.users add column if not exists encrypted_password text;
alter table auth.users add column if not exists updated_at timestamptz;
create table if not exists auth.identities (user_id uuid, provider text, identity_data jsonb, updated_at timestamptz);
create table if not exists auth.sessions (id uuid default gen_random_uuid(), user_id uuid);

create or replace function pg_temp.check(p_what text, p_got text, p_want text) returns void language plpgsql as $$
begin
  raise notice '% | % -> % (expected %)%', case when p_got = p_want then 'PASS' else 'FAIL' end, p_what, p_got, p_want,
    case when p_got = p_want then '' else ' [last error: ' || coalesce(current_setting('wt.err', true), '-') || ']' end;
end $$;

create or replace function pg_temp.mk(p_tag text, p_perms text[], p_principal text default 'employee', p_role_code text default null)
returns uuid language plpgsql as $$
declare v_co uuid; v_role uuid; v_user uuid; v_auth uuid := gen_random_uuid();
begin
  select id into v_co from companies where deleted_at is null order by created_at limit 1;
  if p_role_code is not null then select id into v_role from roles where code = p_role_code and deleted_at is null limit 1; end if;
  if v_role is null then
    execute format('insert into roles (company_id, code, name, principal_type, scope_level) values (%L, %L, %L, %L, ''company'') returning id',
                   v_co, coalesce(p_role_code, 'at_' || p_tag), 'AT ' || p_tag, p_principal) into v_role;
    insert into role_permissions (role_id, permission_id) select v_role, id from permissions where code = any (p_perms);
  end if;
  insert into auth.users (id, email, encrypted_password) values (v_auth, p_tag || '@at.test', 'old');
  insert into auth.identities (user_id, provider, identity_data) values (v_auth, 'email', jsonb_build_object('email', p_tag || '@at.test'));
  execute format('insert into users (auth_user_id, full_name, principal_type, status, email) values (%L, %L, %L, ''active'', %L) returning id',
                 v_auth, 'AT ' || p_tag, p_principal, p_tag || '@at.test') into v_user;
  if p_principal = 'employee' then
    insert into employees (company_id, user_id, employee_code, department_id, org_unit_id, designation_id, joined_on)
    values (v_co, v_user, 'AT-' || p_tag, (select id from departments order by created_at limit 1), (select id from org_units where name = 'Indore Branch'),
            (select id from designations order by created_at limit 1), current_date);
  end if;
  insert into user_roles (user_id, role_id) values (v_user, v_role);
  return v_auth;
end $$;

create or replace function pg_temp.uid(p_auth uuid) returns uuid language sql as $$ select id from users where auth_user_id = p_auth $$;

create or replace function pg_temp.try(p_auth uuid, p_sql text) returns text language plpgsql as $$
declare r text;
begin
  perform set_config('request.jwt.claim.sub', p_auth::text, true);
  begin execute p_sql; r := 'ok';
  exception when others then r := 'blocked'; perform set_config('wt.err', sqlerrm, false); end;
  perform set_config('request.jwt.claim.sub', '', true);
  return r;
end $$;

do $$
declare
  v_co uuid; v_src uuid; v_emp uuid; v_unit uuid; v_lead uuid; v_lead2 uuid;
  admin uuid; nobody uuid; partnerer uuid; victim uuid; vpartner uuid; sa uuid;
  v_app uuid; v_doc uuid; v_old_email text;
begin
  select id into v_co from companies where deleted_at is null order by created_at limit 1;
  select id into v_src from lead_sources limit 1;
  select id into v_unit from org_units where name = 'Indore Branch';

  -- ── 1. a lead with an owner is Assigned ───────────────────────────────────
  admin := pg_temp.mk('adm', array['users.edit', 'partners.edit', 'onboarding.edit', 'leads.assign', 'leads.create', 'leads.edit']);
  perform set_config('request.jwt.claim.sub', admin::text, true);
  select id into v_emp from employees where user_id = pg_temp.uid(admin);
  insert into leads (company_id, lead_number, first_name, phone, lead_source_id, assigned_to_id, assigned_at, org_unit_id)
  values (v_co, 'L-AT-1', 'Owner', '9000000011', v_src, v_emp, now(), v_unit) returning id into v_lead;
  perform pg_temp.check('a lead created with an owner starts as assigned', (select status::text from leads where id = v_lead), 'assigned');
  insert into leads (company_id, lead_number, first_name, phone, lead_source_id, org_unit_id)
  values (v_co, 'L-AT-2', 'Nobody', '9000000012', v_src, v_unit) returning id into v_lead2;
  perform pg_temp.check('a lead without an owner stays new', (select status::text from leads where id = v_lead2), 'new');
  update leads set assigned_to_id = v_emp, assigned_at = now() where id = v_lead2;
  perform pg_temp.check('giving it an owner moves it to assigned', (select status::text from leads where id = v_lead2), 'assigned');
  update leads set status = 'contacted' where id = v_lead2;
  perform pg_temp.check('later stages are left alone', (select status::text from leads where id = v_lead2), 'contacted');

  perform set_config('request.jwt.claim.sub', '', true);

  -- ── 2. GST on the partner fee ─────────────────────────────────────────────
  select id into v_app from onboarding_applications order by created_at limit 1;
  if v_app is not null then
    update onboarding_applications set fee_applicable = true, fee_amount = null, fee_base = null where id = v_app;
    insert into onboarding_fee_config (partner_type, is_applicable, amount, refund_policy, gst_applicable, gst_rate, gst_inclusive)
    select partner_type, true, 1000, 'x', true, 18, false from onboarding_applications where id = v_app
    on conflict (partner_type) do update set gst_applicable = true, gst_rate = 18, gst_inclusive = false;
    update onboarding_applications set fee_amount = 1000 where id = v_app;
    perform pg_temp.check('fee 1000 + 18% GST: base', (select fee_base::text from onboarding_applications where id = v_app), '1000.00');
    perform pg_temp.check('fee 1000 + 18% GST: GST', (select fee_gst_amount::text from onboarding_applications where id = v_app), '180.00');
    perform pg_temp.check('fee 1000 + 18% GST: total', (select fee_total::text from onboarding_applications where id = v_app), '1180.00');
    update onboarding_fee_config set gst_inclusive = true where partner_type = (select partner_type from onboarding_applications where id = v_app);
    update onboarding_applications set fee_amount = 1180 where id = v_app;
    perform pg_temp.check('fee 1180 including 18% GST: base', (select fee_base::text from onboarding_applications where id = v_app), '1000.00');
    perform pg_temp.check('fee 1180 including 18% GST: GST', (select fee_gst_amount::text from onboarding_applications where id = v_app), '180.00');
    update onboarding_fee_config set gst_applicable = false where partner_type = (select partner_type from onboarding_applications where id = v_app);
    update onboarding_applications set fee_amount = 500 where id = v_app;
    perform pg_temp.check('GST switched off: total is the fee', (select fee_total::text from onboarding_applications where id = v_app), '500.00');
    perform pg_temp.check('GST switched off: no GST', (select fee_gst_amount::text from onboarding_applications where id = v_app), '0.00');
  end if;
  perform pg_temp.check('the fee set-up function takes the GST choices',
    (select count(*)::text from pg_proc where proname = 'onboarding_set_fee_config' and pronargs = 8), '1');
  perform pg_temp.check('...and the old 4-argument form is gone',
    (select count(*)::text from pg_proc where proname = 'onboarding_set_fee_config' and pronargs = 4), '0');

  -- ── 3. login ID and password ──────────────────────────────────────────────
  nobody := pg_temp.mk('nobody', array['dashboard.view']);
  victim := pg_temp.mk('victim', array['dashboard.view']);
  partnerer := pg_temp.mk('pfix', array['partners.edit'], 'employee');
  vpartner := pg_temp.mk('vpart', array['leads.view'], 'partner', 'partner');
  sa := pg_temp.mk('sup', array['dashboard.view'], 'employee', 'super_admin');
  insert into auth.sessions (user_id) values (victim), (victim);

  perform pg_temp.check('a person without users.edit cannot change a login',
    pg_temp.try(nobody, format($q$select admin_set_user_credentials(%L, 'new@at.test', 'Newpass123')$q$, pg_temp.uid(victim))), 'blocked');
  perform pg_temp.check('users.edit changes a staff login ID and password',
    pg_temp.try(admin, format($q$select admin_set_user_credentials(%L, 'Renamed@AT.test', 'Newpass123')$q$, pg_temp.uid(victim))), 'ok');
  perform pg_temp.check('...the sign-in e-mail changed (lower-cased)', (select email from auth.users where id = victim), 'renamed@at.test');
  perform pg_temp.check('...the profile e-mail changed too', (select email from users where auth_user_id = victim), 'renamed@at.test');
  perform pg_temp.check('...the sign-in identity changed', (select identity_data ->> 'email' from auth.identities where user_id = victim), 'renamed@at.test');
  perform pg_temp.check('...the password is stored hashed, not as typed', (select (encrypted_password like '$2%')::text from auth.users where id = victim), 'true');
  perform pg_temp.check('...the person must choose their own password next time', (select must_change_password::text from users where auth_user_id = victim), 'true');
  perform pg_temp.check('...old sessions are ended', (select count(*)::text from auth.sessions where user_id = victim), '0');
  perform pg_temp.check('a login ID already in use is refused',
    pg_temp.try(admin, format($q$select admin_set_user_credentials(%L, 'nobody@at.test', null)$q$, pg_temp.uid(victim))), 'blocked');
  perform pg_temp.check('a bad e-mail is refused',
    pg_temp.try(admin, format($q$select admin_set_user_credentials(%L, 'not-an-email', null)$q$, pg_temp.uid(victim))), 'blocked');
  perform pg_temp.check('a short password is refused',
    pg_temp.try(admin, format($q$select admin_set_user_credentials(%L, null, 'abc')$q$, pg_temp.uid(victim))), 'blocked');
  perform pg_temp.check('nothing to change is refused',
    pg_temp.try(admin, format($q$select admin_set_user_credentials(%L, null, null)$q$, pg_temp.uid(victim))), 'blocked');
  perform pg_temp.check('an administrator cannot change a Super Admin login',
    pg_temp.try(admin, format($q$select admin_set_user_credentials(%L, null, 'Hijack12345')$q$, pg_temp.uid(sa))), 'blocked');
  perform pg_temp.check('partners.edit may change a partner login',
    pg_temp.try(partnerer, format($q$select admin_set_user_credentials(%L, null, 'Partnerpass1')$q$, pg_temp.uid(vpartner))), 'ok');
  perform pg_temp.check('partners.edit may not change a staff login',
    pg_temp.try(partnerer, format($q$select admin_set_user_credentials(%L, null, 'Staffpass12')$q$, pg_temp.uid(victim))), 'blocked');

  -- ── 4. partner documents ──────────────────────────────────────────────────
  if v_app is not null then
    perform pg_temp.check('an administrator adds a document to the application',
      pg_temp.try(admin, format($q$select admin_partner_doc_add(%L, 'pan_card', 'pan.pdf', %L, 1000, 'application/pdf')$q$, v_app, admin::text || '/x/pan.pdf')), 'ok');
    perform pg_temp.check('...it is on file and verified',
      (select status from onboarding_documents where application_id = v_app and doc_type = 'pan_card'), 'verified');
    perform pg_temp.try(admin, format($q$select admin_partner_doc_add(%L, 'pan_card', 'pan2.pdf', %L, 2000, 'application/pdf')$q$, v_app, admin::text || '/x/pan2.pdf'));
    perform pg_temp.check('...adding the same type again replaces it',
      (select count(*)::text || ':' || max(file_name) from onboarding_documents where application_id = v_app and doc_type = 'pan_card'), '1:pan2.pdf');
    perform pg_temp.check('a path that is not the person''s own folder is refused',
      pg_temp.try(admin, format($q$select admin_partner_doc_add(%L, 'pan_card', 'p.pdf', 'someone-else/x/p.pdf', 1, 'application/pdf')$q$, v_app)), 'blocked');
    perform pg_temp.check('a person without the right cannot change documents',
      pg_temp.try(nobody, format($q$select admin_partner_doc_add(%L, 'pan_card', 'p.pdf', %L, 1, 'application/pdf')$q$, v_app, nobody::text || '/x/p.pdf')), 'blocked');
    select id into v_doc from onboarding_documents where application_id = v_app and doc_type = 'pan_card';
    perform pg_temp.check('an administrator deletes a document', pg_temp.try(admin, format($q$select admin_partner_doc_delete(%L)$q$, v_doc)), 'ok');
    perform pg_temp.check('...it is gone', (select count(*)::text from onboarding_documents where id = v_doc), '0');
    perform pg_temp.check('a person without the right cannot delete a document',
      pg_temp.try(nobody, format($q$select admin_partner_doc_delete(%L)$q$, gen_random_uuid())), 'blocked');
  end if;
end $$;

rollback;
