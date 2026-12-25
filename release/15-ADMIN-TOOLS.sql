-- ═══════════════════════════════════════════════════════════════════════════
-- 15 — ADMIN TOOLS   (run once in Supabase → SQL Editor. Safe to run twice.)
--
--   • a lead that has an owner shows as "Assigned" (and old ones are fixed)
--   • GST on the partner application fee (rate, with / without GST, SAC code) and the fee invoice
--   • an administrator can change a person's login ID and set a new password
--   • an administrator can add, replace or delete a document on a partner's application
-- Nothing is deleted. The website already works without this file; these parts switch on once it is run.
-- ═══════════════════════════════════════════════════════════════════════════

-- 0094 — Admin tools: lead stage, GST on the partner fee, login ID / password changes,
--        and editing a partner's documents.
-- Safe to run more than once.

-- ── 1. A lead that has an owner is "Assigned", not "New" ─────────────────────
create or replace function public.trg_lead_assigned_stage() returns trigger language plpgsql as $$
begin
  if new.assigned_to_id is not null and new.status = 'new' then
    new.status := 'assigned';
  end if;
  return new;
end $$;

drop trigger if exists wp_trg_lead_assigned_stage on public.leads;
create trigger wp_trg_lead_assigned_stage
  before insert or update of assigned_to_id, status on public.leads
  for each row execute function public.trg_lead_assigned_stage();

-- leads that were given an owner earlier but never moved on
update public.leads set status = 'assigned'
 where status = 'new' and assigned_to_id is not null and deleted_at is null;

-- ── 2. GST on the partner application fee ────────────────────────────────────
alter table public.onboarding_fee_config
  add column if not exists gst_applicable boolean not null default false,
  add column if not exists gst_rate       numeric(5,2) not null default 18 check (gst_rate between 0 and 40),
  add column if not exists gst_inclusive  boolean not null default false,
  add column if not exists sac_code       text not null default '9971';

alter table public.onboarding_applications
  add column if not exists fee_base          numeric(12,2),
  add column if not exists fee_gst_rate      numeric(5,2),
  add column if not exists fee_gst_amount    numeric(12,2),
  add column if not exists fee_total         numeric(12,2),
  add column if not exists fee_gst_inclusive boolean;

-- Work out the fee, the GST on it and the total whenever a fee is set on an application.
create or replace function public.trg_onb_fee_gst() returns trigger language plpgsql as $$
declare c public.onboarding_fee_config%rowtype; r numeric; base numeric; gst numeric; total numeric;
begin
  if not coalesce(new.fee_applicable, false) or new.fee_amount is null then return new; end if;
  if tg_op = 'UPDATE' and new.fee_amount is not distinct from old.fee_amount and new.fee_base is not null then return new; end if;
  select * into c from public.onboarding_fee_config where partner_type = new.partner_type;
  if found and c.gst_applicable then
    r := c.gst_rate;
    if c.gst_inclusive then
      total := new.fee_amount;
      base := round(total / (1 + r / 100), 2);
      gst := total - base;
    else
      base := new.fee_amount;
      gst := round(base * r / 100, 2);
      total := base + gst;
    end if;
    new.fee_gst_inclusive := c.gst_inclusive;
  else
    r := 0; base := new.fee_amount; gst := 0; total := new.fee_amount;
    new.fee_gst_inclusive := false;
  end if;
  new.fee_base := base; new.fee_gst_rate := r; new.fee_gst_amount := gst; new.fee_total := total;
  return new;
end $$;

drop trigger if exists wp_trg_onb_fee_gst on public.onboarding_applications;
create trigger wp_trg_onb_fee_gst
  before insert or update on public.onboarding_applications
  for each row execute function public.trg_onb_fee_gst();

-- Applications that already carry a fee (no GST was set, so the total is the fee).
update public.onboarding_applications
   set fee_base = fee_amount, fee_gst_rate = 0, fee_gst_amount = 0, fee_total = fee_amount, fee_gst_inclusive = false
 where fee_applicable and fee_amount is not null and fee_base is null;

-- The fee set-up function now also takes the GST choices (the old 4-argument form is replaced).
drop function if exists public.onboarding_set_fee_config(text, boolean, numeric, text);
create or replace function public.onboarding_set_fee_config(
  p_type text, p_applicable boolean, p_amount numeric, p_policy text,
  p_gst_applicable boolean default false, p_gst_rate numeric default 18,
  p_gst_inclusive boolean default false, p_sac text default '9971'
) returns void
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v_user uuid := onb_require_actor();
begin
  if not (is_super_admin() or has_permission('onboarding', 'configure')) then
    raise exception 'Not permitted' using errcode = '42501';
  end if;
  if p_applicable and (p_amount is null or p_amount <= 0) then
    raise exception 'Set the approved fee amount before enabling the fee' using errcode = '22023';
  end if;
  if p_applicable and coalesce(trim(p_policy), '') = '' then
    raise exception 'Record the approved refund / waiver policy before enabling the fee'
      using errcode = '22023';
  end if;
  if coalesce(p_gst_applicable, false) and (p_gst_rate is null or p_gst_rate < 0 or p_gst_rate > 40) then
    raise exception 'GST rate must be between 0 and 40' using errcode = '22023';
  end if;
  insert into onboarding_fee_config
    (partner_type, is_applicable, amount, refund_policy, gst_applicable, gst_rate, gst_inclusive, sac_code, updated_by)
  values
    (p_type, p_applicable, p_amount, p_policy, coalesce(p_gst_applicable, false), coalesce(p_gst_rate, 18),
     coalesce(p_gst_inclusive, false), coalesce(nullif(trim(p_sac), ''), '9971'), v_user)
  on conflict (partner_type) do update
    set is_applicable = excluded.is_applicable, amount = excluded.amount,
        refund_policy = excluded.refund_policy, gst_applicable = excluded.gst_applicable,
        gst_rate = excluded.gst_rate, gst_inclusive = excluded.gst_inclusive, sac_code = excluded.sac_code,
        updated_by = v_user, updated_at = now();
end;
$$;
revoke execute on function public.onboarding_set_fee_config(text, boolean, numeric, text, boolean, numeric, boolean, text) from public, anon;
grant execute on function public.onboarding_set_fee_config(text, boolean, numeric, text, boolean, numeric, boolean, text) to authenticated, service_role;

-- ── 3. Change someone's login ID (e-mail) and password ───────────────────────
create or replace function public.admin_set_user_credentials(
  p_user_id uuid, p_email text default null, p_password text default null, p_force_change boolean default true
) returns void
language plpgsql security definer
set search_path = pg_catalog, public, auth, extensions
as $$
declare
  v_t public.users%rowtype;
  v_new text;
  v_old text;
begin
  if auth.uid() is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  select * into v_t from public.users where id = p_user_id and deleted_at is null;
  if not found then
    raise exception 'That user does not exist' using errcode = 'P0002';
  end if;
  if not (
       is_super_admin()
    or (v_t.principal_type = 'employee' and has_permission('users', 'edit'))
    or (v_t.principal_type = 'partner'  and (has_permission('partners', 'edit') or has_permission('users', 'edit')))
    or (v_t.principal_type = 'customer' and (has_permission('customers', 'edit') or has_permission('users', 'edit')))
  ) then
    raise exception 'You do not have permission to change this login' using errcode = '42501';
  end if;
  if not is_super_admin() and exists (
       select 1 from user_roles ur join roles r on r.id = ur.role_id
        where ur.user_id = p_user_id and (r.code = 'super_admin' or r.is_system)) then
    raise exception 'Only a Super Admin can change this login' using errcode = '42501';
  end if;
  if v_t.auth_user_id is null then
    raise exception 'This person has no sign-in yet. Resend the invite instead.' using errcode = '22023';
  end if;
  if p_email is null and p_password is null then
    raise exception 'Give a new login ID or a new password' using errcode = '22023';
  end if;

  v_old := v_t.email;
  if p_email is not null then
    v_new := lower(btrim(p_email));
    if v_new !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
      raise exception 'That login ID does not look like an e-mail address' using errcode = '22023';
    end if;
    if v_new is distinct from lower(coalesce(v_old, '')) then
      if exists (select 1 from public.users where lower(email) = v_new and id <> p_user_id)
         or exists (select 1 from auth.users where lower(email) = v_new and id <> v_t.auth_user_id) then
        raise exception 'Someone else already uses that login ID' using errcode = '23505';
      end if;
      update auth.users set email = v_new, email_confirmed_at = coalesce(email_confirmed_at, now()), updated_at = now()
       where id = v_t.auth_user_id;
      begin
        update auth.identities
           set identity_data = jsonb_set(coalesce(identity_data, '{}'::jsonb), '{email}', to_jsonb(v_new)), updated_at = now()
         where user_id = v_t.auth_user_id and provider = 'email';
      exception when undefined_table or undefined_column then null; end;
      update public.users set email = v_new where id = p_user_id;
      update public.partners set email = v_new where user_id = p_user_id and lower(coalesce(email, '')) = lower(coalesce(v_old, ''));
    end if;
  end if;

  if p_password is not null then
    if length(p_password) < 8 then
      raise exception 'The password needs at least 8 characters' using errcode = '22023';
    end if;
    update auth.users set encrypted_password = crypt(p_password, gen_salt('bf')), updated_at = now()
     where id = v_t.auth_user_id;
    update public.users
       set must_change_password = coalesce(p_force_change, true), password_changed_at = now()
     where id = p_user_id;
    -- anyone signed in with the old password is signed out
    begin
      delete from auth.sessions where user_id = v_t.auth_user_id;
    exception when undefined_table then null; end;
  end if;

  -- the change is recorded by the audit trail on the users table (updated_at, password_changed_at)
  update public.users set updated_at = now() where id = p_user_id;
end;
$$;
revoke execute on function public.admin_set_user_credentials(uuid, text, text, boolean) from public, anon;
grant execute on function public.admin_set_user_credentials(uuid, text, text, boolean) to authenticated, service_role;

-- ── 4. Add, replace or delete a document on a partner's application ───────────
create or replace function public.admin_partner_doc_add(
  p_app uuid, p_doc_type text, p_file_name text, p_object_path text, p_size bigint, p_mime text
) returns uuid
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v_app onboarding_applications; v_doc uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if not (is_super_admin() or has_permission('partners', 'edit') or has_permission('onboarding', 'edit')
          or has_permission('onboarding', 'assign')) then
    raise exception 'You do not have permission to change partner documents' using errcode = '42501';
  end if;
  select * into v_app from onboarding_applications where id = p_app;
  if not found then raise exception 'That application does not exist' using errcode = 'P0002'; end if;
  if split_part(p_object_path, '/', 1) <> auth.uid()::text then
    raise exception 'Invalid storage path' using errcode = '42501';
  end if;
  delete from onboarding_documents where application_id = p_app and doc_type = p_doc_type;
  insert into onboarding_documents (application_id, doc_type, file_name, object_path, size_bytes, mime_type,
                                    uploaded_by, status, verified_by, verified_at, remarks)
  values (p_app, p_doc_type, p_file_name, p_object_path, p_size, p_mime, auth_user_id(),
          'verified', auth_user_id(), now(), 'Added by an administrator')
  returning id into v_doc;
  perform onb_log(p_app, 'document_changed_by_admin', v_app.stage, v_app.stage, p_doc_type);
  return v_doc;
end;
$$;

create or replace function public.admin_partner_doc_delete(p_doc uuid) returns void
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare v_d onboarding_documents; v_app onboarding_applications;
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if not (is_super_admin() or has_permission('partners', 'edit') or has_permission('onboarding', 'edit')
          or has_permission('onboarding', 'assign')) then
    raise exception 'You do not have permission to change partner documents' using errcode = '42501';
  end if;
  select * into v_d from onboarding_documents where id = p_doc;
  if not found then return; end if;
  select * into v_app from onboarding_applications where id = v_d.application_id;
  delete from onboarding_documents where id = p_doc;
  perform onb_log(v_d.application_id, 'document_removed_by_admin', v_app.stage, v_app.stage, v_d.doc_type);
end;
$$;

revoke execute on function public.admin_partner_doc_add(uuid, text, text, text, bigint, text) from public, anon;
revoke execute on function public.admin_partner_doc_delete(uuid) from public, anon;
grant execute on function public.admin_partner_doc_add(uuid, text, text, text, bigint, text) to authenticated, service_role;
grant execute on function public.admin_partner_doc_delete(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
