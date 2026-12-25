-- ═══════════════════════════════════════════════════════════════════════════
-- 16 — BANK INVOICING AND POLICY SLABS   (run once in Supabase → SQL Editor. Safe to run twice.)
--
--   • Bank Master → Invoicing: each bank's billing offices by state (GST state code, GSTIN, address)
--     and its invoice format (GST rate, SAC, due days, reverse charge, partner code, standing note)
--   • Product policy: FOIR and LTV as slabs (income / loan-amount range → percent → tenure),
--     the extra income a bank counts, and payout slabs (what the bank pays Borofirst, staff only)
--   • New invoices pick up the bank's billing office, format and payout slab by themselves
-- Nothing is deleted. The website already works without this file; these parts switch on once it is run.
-- ═══════════════════════════════════════════════════════════════════════════

-- 0095 — Bank Master: per-bank invoicing, and product policies with FOIR / LTV / payout slabs.
--
--   1. Invoicing tab of a bank:  how invoices to THIS bank are made — its billing offices by state
--      (GST state code, GSTIN, address), and its defaults (GST rate, SAC, due days, reverse charge,
--      business-unit name, partner code, standard note).
--   2. Product policy:  FOIR slabs (by monthly income), LTV slabs (by loan amount), each with a
--      percent and a maximum tenure; extra income the bank counts (rent, bonus ... at a percent);
--      and payout slabs (what the bank pays Borofirst, by loan amount). The payout slabs live in
--      their own table that customers and partners can't read: they show what Borofirst earns.
--   3. The payout slab fills the commission rate when an invoice to that bank is made, and the
--      FOIR / LTV / tenure slabs are used by the lender-matching function.
--
-- Nothing is deleted. Safe to run more than once.

-- ── 1. Invoicing profile of a bank ──────────────────────────────────────────

create table if not exists public.lender_invoice_settings (
  lender_id       uuid primary key references public.lenders (id) on delete cascade,
  gst_rate        numeric(5,2) check (gst_rate is null or gst_rate between 0 and 40),
  sac_code        text check (sac_code is null or sac_code ~ '^[0-9]{4,8}$'),
  due_days        smallint check (due_days is null or due_days between 0 and 365),
  reverse_charge  boolean not null default false,
  business_unit   text,
  partner_code    text,
  invoice_note    text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  updated_by      uuid references public.users (id) on delete set null
);

create table if not exists public.lender_billing_addresses (
  id          uuid primary key default gen_random_uuid(),
  lender_id   uuid not null references public.lenders (id) on delete cascade,
  state_code  text not null check (state_code ~ '^[0-9]{2}$'),
  label       text,
  gstin       text check (gstin is null or gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]{3}$'),
  address     text not null check (length(trim(address)) > 4),
  is_default  boolean not null default false,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  created_by  uuid references public.users (id) on delete set null,
  updated_by  uuid references public.users (id) on delete set null,
  deleted_at  timestamptz,
  constraint lender_billing_gstin_state check (gstin is null or left(gstin, 2) = state_code)
);

create index if not exists idx_lender_billing_lender on public.lender_billing_addresses (lender_id) where deleted_at is null;
create unique index if not exists uq_lender_billing_default on public.lender_billing_addresses (lender_id) where is_default and deleted_at is null;
create unique index if not exists uq_lender_billing_gstin on public.lender_billing_addresses (lender_id, gstin) where gstin is not null and deleted_at is null;

/** The first address of a bank is its default; making one the default un-defaults the rest. */
create or replace function public.trg_lender_billing_default()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
  if new.deleted_at is not null or not new.is_active then
    new.is_default := false;
    return new;
  end if;
  if not new.is_default and not exists (
       select 1 from lender_billing_addresses o
        where o.lender_id = new.lender_id and o.id <> new.id and o.deleted_at is null and o.is_active) then
    new.is_default := true;
  end if;
  if new.is_default then
    update lender_billing_addresses set is_default = false
     where lender_id = new.lender_id and id <> new.id and is_default;
  end if;
  return new;
end $$;

drop trigger if exists trg_lender_billing_default on public.lender_billing_addresses;
create trigger trg_lender_billing_default before insert or update on public.lender_billing_addresses
  for each row execute function public.trg_lender_billing_default();

drop trigger if exists trg_lender_billing_addresses_updated_at on public.lender_billing_addresses;
create trigger trg_lender_billing_addresses_updated_at before update on public.lender_billing_addresses
  for each row execute function app_set_updated_at();
drop trigger if exists trg_lender_invoice_settings_updated_at on public.lender_invoice_settings;
create trigger trg_lender_invoice_settings_updated_at before update on public.lender_invoice_settings
  for each row execute function app_set_updated_at();

alter table public.lender_invoice_settings enable row level security;
alter table public.lender_billing_addresses enable row level security;

revoke all on public.lender_invoice_settings, public.lender_billing_addresses from anon;
grant select, insert, update, delete on public.lender_invoice_settings, public.lender_billing_addresses to authenticated;

do $$
declare t text;
begin
  foreach t in array array['lender_invoice_settings', 'lender_billing_addresses'] loop
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select not auth_is_outsider()))', t || '_read', t);
    execute format('drop policy if exists %I on public.%I', t || '_write', t);
    execute format(
      'create policy %I on public.%I for all to authenticated '
      'using ((select is_super_admin()) or (select has_permission(''settings'',''configure'')) or (select has_permission(''banking'',''edit'')) or (select can_manage_invoices())) '
      'with check ((select is_super_admin()) or (select has_permission(''settings'',''configure'')) or (select has_permission(''banking'',''edit'')) or (select can_manage_invoices()))',
      t || '_write', t);
  end loop;
end $$;

-- ── 2. Slabs on the product policy ──────────────────────────────────────────
--   foir_slabs / ltv_slabs / payout slabs   [{ "from": 0, "to": 2500000, "percent": 60, "tenure": 240, "fixed": null }]
--   additional_income                        [{ "type": "Rental income", "percent": 50, "note": "" }]
--   FOIR slabs run on the applicant's monthly income, LTV and payout slabs on the loan amount.
--   "to" empty = and above. A slab may start where the one below it ends (that amount belongs to the higher slab).

alter table public.lender_products add column if not exists foir_slabs jsonb not null default '[]'::jsonb;
alter table public.lender_products add column if not exists ltv_slabs jsonb not null default '[]'::jsonb;
alter table public.lender_products add column if not exists additional_income jsonb not null default '[]'::jsonb;

/** The slab that covers p_basis (the highest one starting at or below it), or null. */
create or replace function public.policy_slab_pick(p_slabs jsonb, p_basis numeric)
returns jsonb language sql immutable set search_path = pg_catalog as $$
  select s from jsonb_array_elements(case when jsonb_typeof(p_slabs) = 'array' then p_slabs else '[]'::jsonb end) s
   where p_basis is not null
     and (s ->> 'from')::numeric <= p_basis
     and (s ->> 'to' is null or p_basis <= (s ->> 'to')::numeric)
   order by (s ->> 'from')::numeric desc
   limit 1
$$;

/** Explains, in plain words, what is wrong with a list of slabs. Raises nothing when it is fine. */
create or replace function public.policy_slabs_check(p_slabs jsonb, p_label text, p_kind text)
returns void language plpgsql immutable set search_path = pg_catalog as $$
declare s jsonb; v_from numeric; v_to numeric; v_pct numeric; v_fixed numeric; v_ten numeric; v_prev_to numeric; v_prev_open boolean := false; v_i int := 0;
begin
  if p_slabs is null or jsonb_typeof(p_slabs) <> 'array' then
    raise exception '% must be a list of slabs.', p_label;
  end if;
  if jsonb_array_length(p_slabs) > 40 then
    raise exception '% can have at most 40 slabs.', p_label;
  end if;
  for s in select x from jsonb_array_elements(p_slabs) x order by (x ->> 'from')::numeric loop
    v_i := v_i + 1;
    if jsonb_typeof(s) <> 'object' then raise exception '% slab % is not valid.', p_label, v_i; end if;
    v_from := (s ->> 'from')::numeric;
    v_to := (s ->> 'to')::numeric;
    v_pct := (s ->> 'percent')::numeric;
    v_fixed := (s ->> 'fixed')::numeric;
    v_ten := (s ->> 'tenure')::numeric;
    if v_from is null or v_from < 0 then raise exception '% slab %: "from" must be zero or more.', p_label, v_i; end if;
    if v_to is not null and v_to <= v_from then raise exception '% slab %: "to" must be above "from".', p_label, v_i; end if;
    if p_kind = 'payout' then
      if v_pct is null and v_fixed is null then raise exception '% slab %: give a percent or a fixed amount.', p_label, v_i; end if;
      if v_fixed is not null and v_fixed < 0 then raise exception '% slab %: the fixed amount can''t be negative.', p_label, v_i; end if;
    elsif v_pct is null then
      raise exception '% slab %: give the percent.', p_label, v_i;
    end if;
    if v_pct is not null and (v_pct < 0 or v_pct > 100) then raise exception '% slab %: percent must be between 0 and 100.', p_label, v_i; end if;
    if v_ten is not null and (v_ten < 1 or v_ten > 600 or v_ten <> trunc(v_ten)) then
      raise exception '% slab %: tenure must be whole months between 1 and 600.', p_label, v_i;
    end if;
    if v_i > 1 and (v_prev_open or v_from < v_prev_to) then
      raise exception '% slabs overlap: slab % starts at % but the slab before it runs further.', p_label, v_i, v_from;
    end if;
    v_prev_open := v_to is null;
    v_prev_to := v_to;
  end loop;
end $$;

create or replace function public.trg_lender_policy_check()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
declare e jsonb; v_types text[] := '{}'; v_t text; v_p numeric;
begin
  perform policy_slabs_check(new.foir_slabs, 'FOIR', 'foir');
  perform policy_slabs_check(new.ltv_slabs, 'LTV', 'ltv');
  if new.additional_income is null or jsonb_typeof(new.additional_income) <> 'array' then
    raise exception 'Additional income must be a list.';
  end if;
  for e in select x from jsonb_array_elements(new.additional_income) x loop
    v_t := lower(trim(coalesce(e ->> 'type', '')));
    v_p := (e ->> 'percent')::numeric;
    if v_t = '' then raise exception 'Every additional-income row needs a name, like Rental income.'; end if;
    if v_p is null or v_p < 0 or v_p > 100 then raise exception 'Additional income "%": percent counted must be between 0 and 100.', e ->> 'type'; end if;
    if v_t = any (v_types) then raise exception 'Additional income "%" is listed twice.', e ->> 'type'; end if;
    v_types := v_types || v_t;
  end loop;
  return new;
end $$;

drop trigger if exists trg_lender_policy_check on public.lender_products;
create trigger trg_lender_policy_check before insert or update on public.lender_products
  for each row execute function public.trg_lender_policy_check();

-- What the bank pays Borofirst for this policy, in slabs by loan amount. Staff only.
create table if not exists public.lender_policy_payout (
  lender_product_id uuid primary key references public.lender_products (id) on delete cascade,
  slabs             jsonb not null default '[]'::jsonb,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  updated_by        uuid references public.users (id) on delete set null
);

create or replace function public.trg_lender_policy_payout_check()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
  perform policy_slabs_check(new.slabs, 'Payout', 'payout');
  return new;
end $$;

drop trigger if exists trg_lender_policy_payout_check on public.lender_policy_payout;
create trigger trg_lender_policy_payout_check before insert or update on public.lender_policy_payout
  for each row execute function public.trg_lender_policy_payout_check();
drop trigger if exists trg_lender_policy_payout_updated_at on public.lender_policy_payout;
create trigger trg_lender_policy_payout_updated_at before update on public.lender_policy_payout
  for each row execute function app_set_updated_at();

alter table public.lender_policy_payout enable row level security;
revoke all on public.lender_policy_payout from anon;
grant select, insert, update, delete on public.lender_policy_payout to authenticated;
drop policy if exists lender_policy_payout_read on public.lender_policy_payout;
create policy lender_policy_payout_read on public.lender_policy_payout for select to authenticated
  using ((select not auth_is_outsider()));
drop policy if exists lender_policy_payout_write on public.lender_policy_payout;
create policy lender_policy_payout_write on public.lender_policy_payout for all to authenticated
  using ((select is_super_admin()) or (select has_permission('settings','configure')) or (select has_permission('banking','edit')))
  with check ((select is_super_admin()) or (select has_permission('settings','configure')) or (select has_permission('banking','edit')));

-- ── 3. Where the slabs are used ─────────────────────────────────────────────

-- 3a. Lender matching: the FOIR / LTV limit is the slab that covers this applicant (else the single
--     maximum), and the indicative tenure is capped by the slabs. Patched in place so any staff
--     check added to the function earlier stays.
do $$
declare v_oid regprocedure; def text; patched text;
begin
  v_oid := to_regprocedure('public.recommend_lenders(uuid)');
  if v_oid is null then return; end if;
  def := pg_get_functiondef(v_oid);
  patched := def;
  if position('policy_slab_pick' in patched) = 0 then
    patched := regexp_replace(patched, '\mr\.max_foir_percent\M',
      'coalesce((policy_slab_pick(r.foir_slabs, v_assess.total_monthly_income) ->> ''percent'')::numeric, r.max_foir_percent)', 'g');
    patched := regexp_replace(patched, '\mr\.max_ltv_percent\M',
      'coalesce((policy_slab_pick(r.ltv_slabs, v_app.requested_amount) ->> ''percent'')::numeric, r.max_ltv_percent)', 'g');
    patched := regexp_replace(patched, '\mr\.max_tenure_months\M',
      'least(r.max_tenure_months, (policy_slab_pick(r.foir_slabs, v_assess.total_monthly_income) ->> ''tenure'')::int, (policy_slab_pick(r.ltv_slabs, v_app.requested_amount) ->> ''tenure'')::int)', 'g');
  end if;
  -- running the matching again refreshes the indicative amount, rate and tenure too (it only refreshed the score)
  if position('indicative_tenure_months = excluded' in patched) = 0 then
    patched := regexp_replace(patched, 'rank = excluded\.rank',
      'rank = excluded.rank, indicative_amount = excluded.indicative_amount, indicative_rate = excluded.indicative_rate, indicative_tenure_months = excluded.indicative_tenure_months', 'g');
  end if;
  if patched is distinct from def then execute patched; end if;
end $$;

-- 3b. Invoices to a bank: the commission rate comes from the bank's payout slab for the product
--     and loan amount, when it has one; otherwise from the approved commission rule, as before.
create or replace function public.invoiceable_disbursements(p_lender_id uuid, p_from date, p_to date)
returns table (
  disbursement_id uuid, application_id uuid, application_number text, customer_name text,
  product_name text, disbursed_on date, amount numeric, utr_reference text,
  rate_percent numeric, fixed_amount numeric
)
language plpgsql stable security definer set search_path = pg_catalog, public as $$
begin
  if not (is_super_admin() or has_permission('financials', 'view')) then
    raise exception 'You do not have permission to see billing.' using errcode = '42501';
  end if;
  return query
  select d.id, a.id, a.application_number,
         nullif(trim(concat_ws(' ', c.first_name, c.last_name)), ''),
         p.name, d.disbursed_on, d.amount, d.utr_reference,
         case when ps.s is not null then (ps.s ->> 'percent')::numeric else r.rate_percent end,
         case when ps.s is not null then (ps.s ->> 'fixed')::numeric else r.fixed_amount end
    from disbursements d
    join applications a on a.id = d.application_id
    left join customers c on c.id = a.customer_id
    left join products p on p.id = a.product_id
    left join lateral (
      select cr.rate_percent, cr.fixed_amount
        from commission_rules cr
       where cr.rule_kind = 'lender_receivable' and cr.is_active and cr.approval_status = 'approved'
         and (cr.product_id is null or cr.product_id = a.product_id)
         and (cr.product_category_id is null or cr.product_category_id = p.category_id)
         and (cr.lender_id is null or cr.lender_id = d.lender_id)
         and cr.effective_from <= d.disbursed_on
         and (cr.effective_to is null or cr.effective_to >= d.disbursed_on)
       order by (cr.product_id is not null) desc, (cr.lender_id is not null) desc, cr.priority, cr.effective_from desc
       limit 1
    ) r on true
    left join lateral (
      select policy_slab_pick(pp.slabs, coalesce(a.approved_amount, nullif(a.disbursed_amount, 0), d.amount)) as s
        from lender_products lp
        join lender_policy_payout pp on pp.lender_product_id = lp.id
       where lp.lender_id = d.lender_id and lp.product_id = a.product_id and lp.is_active
         and lp.effective_from <= d.disbursed_on
         and (lp.effective_to is null or lp.effective_to >= d.disbursed_on)
         and jsonb_array_length(pp.slabs) > 0
       order by lp.effective_from desc
       limit 1
    ) ps on true
   where d.lender_id = p_lender_id and d.deleted_at is null
     and d.disbursed_on between p_from and p_to
     and not exists (
       select 1 from invoice_lines l join invoices i on i.id = l.invoice_id
        where l.disbursement_id = d.id and i.status <> 'cancelled' and i.deleted_at is null)
   order by d.disbursed_on, a.application_number;
end $$;

revoke execute on function public.invoiceable_disbursements(uuid, date, date) from public, anon;
grant execute on function public.invoiceable_disbursements(uuid, date, date) to authenticated, service_role;

revoke execute on function public.policy_slab_pick(jsonb, numeric) from public, anon;
grant execute on function public.policy_slab_pick(jsonb, numeric) to authenticated, service_role;

notify pgrst, 'reload schema';
