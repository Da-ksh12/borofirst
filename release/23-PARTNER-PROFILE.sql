-- ═══════════════════════════════════════════════════════════════════════════
-- 23 — PARTNER PROFILE   (run once in Supabase → SQL Editor. Safe to run twice.)
--
--   • Create Partner is now a full page that follows the partner application form. This adds a place to keep the
--     whole filled form on the partner and a function that fills the partner's columns and primary bank account.
-- Nothing is deleted or changed. (Already run on the live database on 23 Dec 2026.)
-- ═══════════════════════════════════════════════════════════════════════════

-- ═══════════════════════════════════════════════════════════════════════════
-- 0101 — PARTNER PROFILE (the full partner form, filled in by staff)
-- ═══════════════════════════════════════════════════════════════════════════
-- Creating a partner is now a full page that follows the partner application form (personal details,
-- occupation and experience, territory, references, bank details, commission preference, declaration).
-- The account itself is made by the admin-create-partner function; this saves the rest:
--   • partners.application_form keeps the whole form as filled in (the bank account number is kept masked there);
--   • the columns that exist (alternate mobile, PAN, address, state, city, PIN, business name) are filled in;
--   • the bank account becomes the partner's primary payout account (partner_bank_accounts, Finance-only to read).
-- SECURITY DEFINER because partner_bank_accounts is restricted; it re-checks partners.create / edit.

alter table partners add column if not exists application_form jsonb;
comment on column partners.application_form is
  'The partner application form as filled in by staff when the partner was created (flat key -> value). '
  'The bank account number is stored masked here; the real one is in partner_bank_accounts.';

create or replace function save_partner_profile(p_partner_id uuid, p_form jsonb)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_form  jsonb := coalesce(p_form, '{}'::jsonb) - 'password';
  v_actor uuid := auth_user_id();
  v_state uuid;
  v_city  uuid;
  v_pan   text := nullif(upper(trim(coalesce(v_form->>'pan', ''))), '');
  v_alt   text := regexp_replace(coalesce(v_form->>'alternate_phone', ''), '[^0-9]', '', 'g');
  v_acct  text := regexp_replace(coalesce(v_form->>'account_number', ''), '\s', '', 'g');
  v_ifsc  text := nullif(upper(trim(coalesce(v_form->>'ifsc', ''))), '');
  v_type  text;
begin
  if not ((select is_super_admin()) or (select has_permission('partners', 'create')) or (select has_permission('partners', 'edit'))) then
    raise exception 'Missing partners.create permission' using errcode = '42501';
  end if;
  if not exists (select 1 from partners where id = p_partner_id and deleted_at is null) then
    raise exception 'Partner not found' using errcode = 'P0002';
  end if;

  v_state := (select s.id from states s where lower(s.name) = lower(coalesce(v_form->>'state', '')) limit 1);
  v_city  := (select c.id from cities c join districts d on d.id = c.district_id
               where lower(c.name) = lower(coalesce(v_form->>'city', '')) and (v_state is null or d.state_id = v_state) limit 1);

  -- keep the form, with the account number masked
  if v_acct <> '' then
    v_form := v_form || jsonb_build_object('account_number', repeat('•', greatest(length(v_acct) - 4, 0)) || right(v_acct, 4));
  end if;

  begin
    update partners
       set alternate_phone = coalesce(case when v_alt ~ '^[6-9][0-9]{9}$' then v_alt end, alternate_phone),
           pan = coalesce(case when v_pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$' then v_pan end, pan),
           address_line1 = coalesce(nullif(trim(v_form->>'address_line'), ''), address_line1),
           state_id = coalesce(v_state, state_id),
           city_id = coalesce(v_city, city_id),
           pincode = coalesce(case when coalesce(v_form->>'pin_code', '') ~ '^[1-9][0-9]{5}$' then v_form->>'pin_code' end, pincode),
           business_name = coalesce(nullif(trim(v_form->>'business_name'), ''), business_name),
           application_form = v_form,
           updated_by = v_actor
     where id = p_partner_id;
  exception when unique_violation then
    raise exception 'Another partner already has this PAN number' using errcode = '23505';
  end;

  -- payout account
  if v_acct <> '' and v_ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'
     and nullif(trim(coalesce(v_form->>'account_holder', '')), '') is not null
     and nullif(trim(coalesce(v_form->>'bank_name', '')), '') is not null then
    v_type := case lower(coalesce(v_form->>'account_type', '')) when 'savings' then 'savings' when 'current' then 'current' else null end;
    update partner_bank_accounts
       set account_holder_name = trim(v_form->>'account_holder'), bank_name = trim(v_form->>'bank_name'),
           branch_name = nullif(trim(coalesce(v_form->>'bank_branch', '')), ''), account_number = v_acct,
           ifsc_code = v_ifsc, account_type = v_type, upi_id = nullif(trim(coalesce(v_form->>'upi_id', '')), ''),
           updated_at = now(), updated_by = v_actor
     where partner_id = p_partner_id and is_primary and deleted_at is null;
    if not found then
      insert into partner_bank_accounts (partner_id, account_holder_name, bank_name, branch_name, account_number, ifsc_code, account_type, upi_id, is_primary, created_by)
      values (p_partner_id, trim(v_form->>'account_holder'), trim(v_form->>'bank_name'), nullif(trim(coalesce(v_form->>'bank_branch', '')), ''),
              v_acct, v_ifsc, v_type, nullif(trim(coalesce(v_form->>'upi_id', '')), ''), true, v_actor);
    end if;
  end if;
end;
$$;

comment on function save_partner_profile is
  'Stores the partner form on the partner and fills the columns / primary bank account it covers. '
  'SECURITY DEFINER; re-checks partners.create / partners.edit.';

grant execute on function save_partner_profile(uuid, jsonb) to authenticated;
