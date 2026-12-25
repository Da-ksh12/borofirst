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
