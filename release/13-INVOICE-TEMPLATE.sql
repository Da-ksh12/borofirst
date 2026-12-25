-- RELEASE 13 — Invoices: the client's tax-invoice template + the numbering BFS/2627/0001.
-- 1) Reference fields (payout cycle, settlement ref, batch ref, DSA partner code, reverse charge) and per-line
--    customer/loan reference, gross and discount (from Borofirst invoice.pdf).
-- 2) Invoice numbers BFS/2627/0001: series (set in Invoices > Billing details) / financial year (April to March,
--    changes by itself on 1 April) / count (starts again at 0001 each financial year). Old numbers keep working.
-- Safe to run again. Until it is run, the website still works: invoices keep the old numbering and the extras stay off.

-- 0090 — Invoices follow the client's "Tax Invoice" template (Borofirst invoice.pdf):
-- the reference block (lender / business unit, payout cycle, settlement ref, batch ref,
-- DSA partner code, reverse charge) and, per line, the customer / loan reference,
-- gross amount and discount / adjustment. Safe to run more than once.

alter table invoices add column if not exists business_unit text;
alter table invoices add column if not exists payout_cycle text;
alter table invoices add column if not exists settlement_ref text;
alter table invoices add column if not exists batch_ref text;
alter table invoices add column if not exists partner_code text;
alter table invoices add column if not exists reverse_charge boolean not null default false;

alter table invoice_lines add column if not exists loan_reference text;
alter table invoice_lines add column if not exists gross_amount numeric(18,2);
alter table invoice_lines add column if not exists adjustment numeric(18,2) not null default 0;

-- Old invoices: the gross is the amount, nothing was discounted.
update invoice_lines set gross_amount = amount where gross_amount is null;

-- One create_invoice only: the new one takes the references as an extra, optional argument.
drop function if exists public.create_invoice(uuid, date, date, date, date, text, boolean, numeric, text, text, jsonb, text, text);

create or replace function public.create_invoice(
  p_lender_id uuid, p_invoice_date date, p_due_date date, p_period_from date, p_period_to date,
  p_place_of_supply text, p_interstate boolean, p_gst_rate numeric, p_sac text, p_notes text, p_lines jsonb,
  p_bill_gstin text default null, p_bill_address text default null, p_refs jsonb default null
) returns uuid language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_company uuid; v_id uuid; v_line jsonb; v_taxable numeric := 0; v_amount numeric; v_gross numeric; v_adj numeric;
  v_cgst numeric := 0; v_sgst numeric := 0; v_igst numeric := 0; v_dis uuid; v_app uuid;
begin
  if not can_manage_invoices() then
    raise exception 'You do not have permission to create invoices.' using errcode = '42501';
  end if;
  if p_lines is null or jsonb_array_length(p_lines) = 0 then
    raise exception 'Add at least one line to the invoice.';
  end if;
  if p_gst_rate is null or p_gst_rate < 0 or p_gst_rate > 40 then
    raise exception 'GST rate must be between 0 and 40.';
  end if;
  select id into v_company from companies where deleted_at is null order by created_at limit 1;

  if nullif(trim(p_bill_gstin), '') is not null
     and upper(trim(p_bill_gstin)) !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]{3}$' then
    raise exception 'The bank''s GSTIN does not look right. It has 15 characters, like 23ABCDE1234F1Z5.';
  end if;

  insert into invoices (company_id, invoice_number, lender_id, invoice_date, due_date, period_from, period_to,
                        place_of_supply, notes, status, created_by, bill_to_gstin, bill_to_address,
                        business_unit, payout_cycle, settlement_ref, batch_ref, partner_code, reverse_charge)
  values (v_company, 'DRAFT-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)), p_lender_id,
          p_invoice_date, p_due_date, p_period_from, p_period_to, p_place_of_supply, nullif(trim(p_notes), ''),
          'draft', auth_user_id(), nullif(upper(trim(p_bill_gstin)), ''), nullif(trim(p_bill_address), ''),
          nullif(trim(p_refs ->> 'business_unit'), ''), nullif(trim(p_refs ->> 'payout_cycle'), ''),
          nullif(trim(p_refs ->> 'settlement_ref'), ''), nullif(trim(p_refs ->> 'batch_ref'), ''),
          nullif(trim(p_refs ->> 'partner_code'), ''), coalesce((p_refs ->> 'reverse_charge')::boolean, false))
  returning id into v_id;

  for v_line in select * from jsonb_array_elements(p_lines) loop
    v_amount := round((v_line ->> 'amount')::numeric, 2);
    if v_amount is null or v_amount <= 0 then
      raise exception 'Every line needs an amount above zero.';
    end if;
    if coalesce(trim(v_line ->> 'description'), '') = '' then
      raise exception 'Every line needs a description.';
    end if;
    v_adj := round(coalesce(nullif(v_line ->> 'adjustment', '')::numeric, 0), 2);
    v_gross := round(coalesce(nullif(v_line ->> 'gross_amount', '')::numeric, v_amount + v_adj), 2);
    if v_adj < 0 or v_gross - v_adj <> v_amount then
      raise exception 'On every line, taxable value must equal the amount minus the discount.';
    end if;
    v_dis := nullif(v_line ->> 'disbursement_id', '')::uuid;
    v_app := nullif(v_line ->> 'application_id', '')::uuid;
    if v_dis is not null and exists (
         select 1 from invoice_lines l join invoices i on i.id = l.invoice_id
          where l.disbursement_id = v_dis and i.status <> 'cancelled' and i.deleted_at is null) then
      raise exception 'One of these disbursements is already on another invoice. Refresh and try again.';
    end if;
    insert into invoice_lines (invoice_id, application_id, disbursement_id, description, amount, hsn_sac_code,
                               loan_reference, gross_amount, adjustment)
    values (v_id, v_app, v_dis, trim(v_line ->> 'description'), v_amount, nullif(trim(p_sac), ''),
            nullif(trim(v_line ->> 'loan_reference'), ''), v_gross, v_adj);
    v_taxable := v_taxable + v_amount;
  end loop;

  if p_interstate then
    v_igst := round(v_taxable * p_gst_rate / 100, 2);
  else
    v_cgst := round(v_taxable * p_gst_rate / 200, 2);
    v_sgst := v_cgst;
  end if;

  update invoices set taxable_amount = v_taxable, cgst_amount = v_cgst, sgst_amount = v_sgst,
         igst_amount = v_igst, total_amount = v_taxable + v_cgst + v_sgst + v_igst
   where id = v_id;
  return v_id;
end $$;

revoke execute on function public.create_invoice(uuid, date, date, date, date, text, boolean, numeric, text, text, jsonb, text, text, jsonb) from public, anon;
grant execute on function public.create_invoice(uuid, date, date, date, date, text, boolean, numeric, text, text, jsonb, text, text, jsonb) to authenticated, service_role;

-- 0091 — Invoice numbers like BFS/2627/0001.
--   BFS   the series: set in Invoices → Billing details
--   2627  the financial year of the invoice date (April to March); becomes 2728 on 1 April 2027 by itself
--   0001  counts up within that financial year and starts again at 0001 in the next one
-- Invoices already numbered (BF/INV/00001 …) keep their numbers. Safe to run more than once.

create or replace function public.invoice_financial_year(p_date date)
returns text language sql immutable set search_path = pg_catalog as $$
  select case when extract(month from p_date) >= 4
           then to_char(p_date, 'YY') || to_char((p_date + interval '1 year')::date, 'YY')
           else to_char((p_date - interval '1 year')::date, 'YY') || to_char(p_date, 'YY') end
$$;

-- The series itself sits on the one invoice row of number_series that has no financial year.
update number_series set prefix = 'BFS', padding = 4
 where series_type = 'invoice' and financial_year is null and org_unit_id is null and prefix in ('BF/INV/', 'BF/DSA/');

insert into number_series (company_id, series_type, prefix, padding)
select c.id, 'invoice', 'BFS', 4 from companies c
 where c.id = (select id from companies where deleted_at is null order by created_at limit 1)
   and not exists (select 1 from number_series n where n.company_id = c.id and n.series_type = 'invoice' and n.financial_year is null and n.org_unit_id is null);

/** The next number for an invoice dated p_date; used when an invoice is approved. */
create or replace function public.next_invoice_number(p_company uuid, p_date date)
returns text language plpgsql security definer set search_path = pg_catalog, public as $$
declare v_fy text; v_prefix text; v_pad int; v_n bigint;
begin
  v_fy := invoice_financial_year(coalesce(p_date, current_date));
  select regexp_replace(prefix, '/+$', ''), padding into v_prefix, v_pad
    from number_series
   where company_id = p_company and series_type = 'invoice' and financial_year is null and org_unit_id is null and is_active;
  v_prefix := coalesce(nullif(v_prefix, ''), 'BFS');
  v_pad := coalesce(v_pad, 4);
  -- This financial year's counter, created the first time it is needed.
  insert into number_series (company_id, series_type, prefix, padding, financial_year)
  values (p_company, 'invoice', v_prefix, v_pad, v_fy)
  on conflict do nothing;
  update number_series set current_value = current_value + 1
   where company_id = p_company and series_type = 'invoice' and financial_year = v_fy and org_unit_id is null
   returning current_value into v_n;
  return v_prefix || '/' || v_fy || '/' || case when length(v_n::text) >= v_pad then v_n::text else lpad(v_n::text, v_pad, '0') end;
end $$;

/** What the series is, and the number the next invoice dated p_date would get. Uses nothing up. */
create or replace function public.invoice_series_info(p_date date default current_date)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare v_company uuid; v_fy text; v_prefix text; v_pad int; v_n bigint;
begin
  if not (can_manage_invoices() or has_permission('settings', 'view')) then
    raise exception 'You do not have permission to see the invoice series.' using errcode = '42501';
  end if;
  select id into v_company from companies where deleted_at is null order by created_at limit 1;
  v_fy := invoice_financial_year(coalesce(p_date, current_date));
  select regexp_replace(prefix, '/+$', ''), padding into v_prefix, v_pad
    from number_series
   where company_id = v_company and series_type = 'invoice' and financial_year is null and org_unit_id is null and is_active;
  v_prefix := coalesce(nullif(v_prefix, ''), 'BFS');
  v_pad := coalesce(v_pad, 4);
  select current_value into v_n from number_series
   where company_id = v_company and series_type = 'invoice' and financial_year = v_fy and org_unit_id is null;
  v_n := coalesce(v_n, 0) + 1;
  return jsonb_build_object('series', v_prefix, 'financial_year', v_fy,
    'next_number', v_prefix || '/' || v_fy || '/' || case when length(v_n::text) >= v_pad then v_n::text else lpad(v_n::text, v_pad, '0') end);
end $$;

/** Billing details → Series. */
create or replace function public.set_invoice_series(p_series text)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare v_company uuid; v_series text;
begin
  if not (is_super_admin() or has_permission('settings', 'configure')) then
    raise exception 'Only an administrator can change the invoice series.' using errcode = '42501';
  end if;
  v_series := upper(trim(coalesce(p_series, '')));
  if v_series !~ '^[A-Z0-9-]{1,6}$' then
    raise exception 'The series can be 1 to 6 letters, digits or hyphens, like BFS. (A GST invoice number can be at most 16 characters.)';
  end if;
  select id into v_company from companies where deleted_at is null order by created_at limit 1;
  update number_series set prefix = v_series, updated_at = now()
   where company_id = v_company and series_type = 'invoice' and financial_year is null and org_unit_id is null;
  if not found then
    insert into number_series (company_id, series_type, prefix, padding) values (v_company, 'invoice', v_series, 4);
  end if;
  return invoice_series_info(current_date);
end $$;

revoke execute on function public.invoice_financial_year(date) from public, anon;
revoke execute on function public.next_invoice_number(uuid, date) from public, anon, authenticated;
revoke execute on function public.invoice_series_info(date) from public, anon;
revoke execute on function public.set_invoice_series(text) from public, anon;
grant execute on function public.invoice_financial_year(date) to authenticated, service_role;
grant execute on function public.next_invoice_number(uuid, date) to service_role;
grant execute on function public.invoice_series_info(date) to authenticated, service_role;
grant execute on function public.set_invoice_series(text) to authenticated, service_role;

-- Approving an invoice takes the next number of its financial year.
/** Approve: give the invoice its permanent number and book it. */
create or replace function public.raise_invoice(p_invoice_id uuid)
returns text language plpgsql security definer set search_path = pg_catalog, public as $$
declare v invoices%rowtype; v_number text; v_lines jsonb;
begin
  if not can_manage_invoices() then
    raise exception 'You do not have permission to approve invoices.' using errcode = '42501';
  end if;
  select * into v from invoices where id = p_invoice_id and deleted_at is null for update;
  if not found then raise exception 'That invoice no longer exists.'; end if;
  if v.status <> 'draft' then raise exception 'Only a draft invoice can be approved.'; end if;
  if v.total_amount <= 0 then raise exception 'This invoice has no amount.'; end if;

  v_number := next_invoice_number(v.company_id, v.invoice_date);
  update invoices set invoice_number = v_number, status = 'raised', updated_by = auth_user_id() where id = v.id;

  v_lines := jsonb_build_array(
    jsonb_build_object('account', '1100', 'type', 'debit', 'amount', v.total_amount, 'lender_id', v.lender_id,
                       'narration', 'Invoice ' || v_number),
    jsonb_build_object('account', '4000', 'type', 'credit', 'amount', v.taxable_amount, 'lender_id', v.lender_id,
                       'narration', 'Commission ' || v_number));
  if v.total_amount > v.taxable_amount then
    v_lines := v_lines || jsonb_build_array(jsonb_build_object('account', '2200', 'type', 'credit',
      'amount', v.total_amount - v.taxable_amount, 'lender_id', v.lender_id, 'narration', 'GST ' || v_number));
  end if;
  perform post_journal_entry('Invoice ' || v_number, v_lines, 'invoice', v.id, v.invoice_date);
  return v_number;
end $$;

notify pgrst, 'reload schema';
