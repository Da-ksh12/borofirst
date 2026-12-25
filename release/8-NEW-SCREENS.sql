-- BOROFIRST: run this whole file once in Supabase → SQL Editor.
-- New screens, invoicing, and a security fix. Safe to run again.

-- ═══════════════════════════════════════════════════════════════════════════
-- 0085 — three small registers the new screens need
--   expenses            Expense Management and Employee Claims
--   customer_feedback   Customer Feedback & Satisfaction
--   lender_documents    Bank Legal Documents (DSA agreement, rate sheets …)
-- Everything else the new screens use already existed. Safe to run twice.
-- ═══════════════════════════════════════════════════════════════════════════
begin;

create table if not exists expenses (
  id                    uuid primary key default gen_random_uuid(),
  company_id            uuid not null references companies (id),
  org_unit_id           uuid references org_units (id) on delete set null,
  category              text not null,
  description           text not null,
  amount                numeric(14,2) not null check (amount > 0),
  expense_date          date not null,
  vendor_name           text,
  reference             text,
  is_claim              boolean not null default false,
  claimant_employee_id  uuid references employees (id) on delete set null,
  status                text not null default 'submitted' check (status in ('submitted','approved','rejected','paid')),
  approved_by           uuid references users (id) on delete set null,
  approved_at           timestamptz,
  paid_on               date,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create table if not exists customer_feedback (
  id                 uuid primary key default gen_random_uuid(),
  company_id         uuid not null references companies (id),
  customer_id        uuid not null references customers (id) on delete cascade,
  application_id     uuid references applications (id) on delete set null,
  rating             int not null check (rating between 1 and 5),
  comment            text,
  channel            text,
  allow_testimonial  boolean not null default false,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create table if not exists lender_documents (
  id           uuid primary key default gen_random_uuid(),
  lender_id    uuid not null references lenders (id) on delete cascade,
  doc_type     text not null,
  title        text not null,
  reference    text,
  link_url     text,
  signed_on    date,
  valid_until  date,
  notes        text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['expenses','customer_feedback','lender_documents'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from anon', t);
    execute format('grant select, insert, update, delete on %I to authenticated', t);
    execute format('drop trigger if exists trg_%s_updated_at on %I', t, t);
    execute format('create trigger trg_%s_updated_at before update on %I for each row execute function app_set_updated_at()', t, t);
  end loop;
end $$;

-- Expenses: finance sees and manages all; an employee sees and files their own claims.
drop policy if exists expenses_read on expenses;
create policy expenses_read on expenses for select to authenticated
  using ((select is_super_admin()) or (select has_permission('financials','view')) or claimant_employee_id = (select auth_employee_id()));
drop policy if exists expenses_insert on expenses;
create policy expenses_insert on expenses for insert to authenticated
  with check ((select is_super_admin()) or (select has_permission('financials','edit'))
    or (is_claim and claimant_employee_id = (select auth_employee_id()) and status = 'submitted'));
drop policy if exists expenses_manage on expenses;
create policy expenses_manage on expenses for update to authenticated
  using ((select is_super_admin()) or (select has_permission('financials','edit')))
  with check ((select is_super_admin()) or (select has_permission('financials','edit')));
drop policy if exists expenses_delete on expenses;
create policy expenses_delete on expenses for delete to authenticated using ((select is_super_admin()));

drop policy if exists customer_feedback_all on customer_feedback;
create policy customer_feedback_all on customer_feedback for all to authenticated
  using ((select is_super_admin()) or (select has_permission('customers','view')))
  with check ((select is_super_admin()) or (select has_permission('customers','view')));

drop policy if exists lender_documents_read on lender_documents;
create policy lender_documents_read on lender_documents for select to authenticated using (true);
drop policy if exists lender_documents_write on lender_documents;
create policy lender_documents_write on lender_documents for all to authenticated
  using ((select is_super_admin()) or (select has_permission('settings','configure')) or (select has_permission('banking','edit')))
  with check ((select is_super_admin()) or (select has_permission('settings','configure')) or (select has_permission('banking','edit')));

commit;

-- 0086 — Invoicing to banks, credit notes, safe numbering, product approval,
--        and closing database functions to people who are not signed in.
-- Safe to run more than once.

-- ── 1. Running numbers for ordinary staff ───────────────────────────────────
-- next_business_number() runs with the caller's rights, and number_series can
-- only be touched by administrators, so staff could not create a customer or a
-- ticket. This wrapper allows only the series the screens use.

insert into number_series (company_id, series_type, prefix, padding)
select c.id, 'credit_note', 'BF/CN/', 5 from companies c
 where c.deleted_at is null
   and not exists (select 1 from number_series n where n.company_id = c.id and n.series_type = 'credit_note');

create or replace function public.app_next_number(p_series text)
returns text language plpgsql security definer set search_path = pg_catalog, public as $$
declare v_company uuid;
begin
  if auth_user_id() is null then
    raise exception 'Please sign in again.' using errcode = '42501';
  end if;
  if p_series not in ('customer', 'ticket', 'query', 'property') then
    raise exception 'That number series is not available here.';
  end if;
  select id into v_company from companies where deleted_at is null order by created_at limit 1;
  return next_business_number(v_company, p_series);
end $$;

-- ── 2. Product approval by the Head of Credit ───────────────────────────────

create or replace function public.approve_product(p_product_id uuid)
returns void language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  if not (is_super_admin() or has_permission('settings', 'configure') or has_permission('credit', 'approve')) then
    raise exception 'Only the Head of Credit or an administrator can approve a product.' using errcode = '42501';
  end if;
  update products
     set is_approved = true, approved_by = auth_user_id(), approved_at = now()
   where id = p_product_id and deleted_at is null;
  if not found then
    raise exception 'That product no longer exists.';
  end if;
end $$;

-- ── 3. Invoices ─────────────────────────────────────────────────────────────

-- The ledger accepts a fixed list of entry sources; add the invoice ones.
alter table journal_entries drop constraint if exists journal_entries_source_type;
alter table journal_entries add constraint journal_entries_source_type check (
  source_type is null or source_type in ('invoice', 'receipt', 'payout', 'commission', 'payroll', 'vendor_payment',
                                         'manual', 'adjustment', 'invoice_tds', 'invoice_cancel', 'credit_note'));

-- The bank's tax details as they were on the day the invoice was made.
alter table invoices add column if not exists bill_to_gstin text;
alter table invoices add column if not exists bill_to_address text;

-- Billing staff need the invoice defaults (GST rate, SAC, footer) to print.
drop policy if exists settings_invoice_read on settings;
create policy settings_invoice_read on settings for select to authenticated
  using (category = 'invoice' and (select has_permission('financials', 'view')));

alter table invoice_lines add column if not exists disbursement_id uuid references disbursements(id) on delete restrict;
create index if not exists idx_invoice_lines_disbursement on invoice_lines (disbursement_id) where disbursement_id is not null;

create table if not exists public.credit_notes (
  id                 uuid primary key default gen_random_uuid(),
  company_id         uuid not null references companies(id),
  credit_note_number text not null,
  invoice_id         uuid not null references invoices(id) on delete restrict,
  lender_id          uuid not null references lenders(id),
  note_date          date not null default current_date,
  taxable_amount     numeric(18,2) not null check (taxable_amount > 0),
  cgst_amount        numeric(18,2) not null default 0,
  sgst_amount        numeric(18,2) not null default 0,
  igst_amount        numeric(18,2) not null default 0,
  total_amount       numeric(18,2) not null check (total_amount > 0),
  reason             text not null,
  created_by         uuid references users(id) on delete set null,
  created_at         timestamptz not null default now(),
  unique (company_id, credit_note_number)
);
create index if not exists idx_credit_notes_invoice on credit_notes (invoice_id);
alter table credit_notes enable row level security;
alter table credit_notes force row level security;
drop policy if exists credit_notes_read on credit_notes;
create policy credit_notes_read on credit_notes for select to authenticated
  using ((select is_super_admin()) or (select has_permission('financials', 'view')));
-- No write policy on purpose: credit notes are only created by issue_credit_note().
revoke all on credit_notes from anon;
revoke insert, update, delete, truncate on credit_notes from authenticated;
grant select on credit_notes to authenticated;

create or replace function public.can_manage_invoices()
returns boolean language sql stable security definer set search_path = pg_catalog, public as
$$ select is_super_admin() or has_permission('financials', 'edit') $$;

/** Disbursed files of one bank that are not yet on an invoice. */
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
         r.rate_percent, r.fixed_amount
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
   where d.lender_id = p_lender_id and d.deleted_at is null
     and d.disbursed_on between p_from and p_to
     and not exists (
       select 1 from invoice_lines l join invoices i on i.id = l.invoice_id
        where l.disbursement_id = d.id and i.status <> 'cancelled' and i.deleted_at is null)
   order by d.disbursed_on, a.application_number;
end $$;

/** A draft invoice. Tax is worked out here so it cannot disagree with the lines. */
create or replace function public.create_invoice(
  p_lender_id uuid, p_invoice_date date, p_due_date date, p_period_from date, p_period_to date,
  p_place_of_supply text, p_interstate boolean, p_gst_rate numeric, p_sac text, p_notes text, p_lines jsonb,
  p_bill_gstin text default null, p_bill_address text default null
) returns uuid language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_company uuid; v_id uuid; v_line jsonb; v_taxable numeric := 0; v_amount numeric;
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
                        place_of_supply, notes, status, created_by, bill_to_gstin, bill_to_address)
  values (v_company, 'DRAFT-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)), p_lender_id,
          p_invoice_date, p_due_date, p_period_from, p_period_to, p_place_of_supply, nullif(trim(p_notes), ''),
          'draft', auth_user_id(), nullif(upper(trim(p_bill_gstin)), ''), nullif(trim(p_bill_address), ''))
  returning id into v_id;

  for v_line in select * from jsonb_array_elements(p_lines) loop
    v_amount := round((v_line ->> 'amount')::numeric, 2);
    if v_amount is null or v_amount <= 0 then
      raise exception 'Every line needs an amount above zero.';
    end if;
    if coalesce(trim(v_line ->> 'description'), '') = '' then
      raise exception 'Every line needs a description.';
    end if;
    v_dis := nullif(v_line ->> 'disbursement_id', '')::uuid;
    v_app := nullif(v_line ->> 'application_id', '')::uuid;
    if v_dis is not null and exists (
         select 1 from invoice_lines l join invoices i on i.id = l.invoice_id
          where l.disbursement_id = v_dis and i.status <> 'cancelled' and i.deleted_at is null) then
      raise exception 'One of these disbursements is already on another invoice. Refresh and try again.';
    end if;
    insert into invoice_lines (invoice_id, application_id, disbursement_id, description, amount, hsn_sac_code)
    values (v_id, v_app, v_dis, trim(v_line ->> 'description'), v_amount, nullif(trim(p_sac), ''));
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

  v_number := next_business_number(v.company_id, 'invoice');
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

/** Money received from the bank, plus the TDS it deducted. */
create or replace function public.record_invoice_payment(
  p_invoice_id uuid, p_amount numeric, p_tds numeric, p_received_on date, p_reference text,
  p_method payment_method default 'neft'
) returns void language plpgsql security definer set search_path = pg_catalog, public as $$
declare v invoices%rowtype; v_credit numeric; v_due numeric; v_amount numeric; v_tds numeric;
begin
  if not can_manage_invoices() then
    raise exception 'You do not have permission to record payments.' using errcode = '42501';
  end if;
  v_amount := round(coalesce(p_amount, 0), 2);
  v_tds := round(coalesce(p_tds, 0), 2);
  if v_amount < 0 or v_tds < 0 or v_amount + v_tds <= 0 then
    raise exception 'Enter the amount received, the TDS deducted, or both.';
  end if;
  if coalesce(trim(p_reference), '') = '' then
    raise exception 'Enter the bank reference (UTR) for this payment.';
  end if;
  select * into v from invoices where id = p_invoice_id and deleted_at is null for update;
  if not found then raise exception 'That invoice no longer exists.'; end if;
  if v.status not in ('raised', 'sent', 'partially_paid') then
    raise exception 'Payments can only be recorded on an approved, unpaid invoice.';
  end if;
  select coalesce(sum(total_amount), 0) into v_credit from credit_notes where invoice_id = v.id;
  v_due := v.total_amount - v.received_amount - v_credit;
  if v_amount + v_tds > v_due then
    raise exception 'That is more than the amount still due (%).', v_due;
  end if;

  if v_amount > 0 then
    perform record_lender_receipt(v.lender_id, v_amount, p_received_on, trim(p_reference),
      jsonb_build_array(jsonb_build_object('invoice_id', v.id, 'amount', v_amount)), p_method);
  end if;
  if v_tds > 0 then
    perform post_journal_entry(format('TDS on invoice %s (%s)', v.invoice_number, trim(p_reference)),
      jsonb_build_array(
        jsonb_build_object('account', '1200', 'type', 'debit', 'amount', v_tds, 'lender_id', v.lender_id),
        jsonb_build_object('account', '1100', 'type', 'credit', 'amount', v_tds, 'lender_id', v.lender_id)),
      'invoice_tds', v.id, p_received_on);
  end if;

  update invoices
     set received_amount = received_amount + v_amount + v_tds,
         status = case when v_due - v_amount - v_tds <= 0 then 'paid'::invoice_status else 'partially_paid'::invoice_status end,
         updated_by = auth_user_id()
   where id = v.id;
end $$;

/** A loan reversed by the bank: reduce what was billed, with a reason. */
create or replace function public.issue_credit_note(
  p_invoice_id uuid, p_taxable numeric, p_reason text, p_date date default current_date
) returns text language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v invoices%rowtype; v_taxable numeric; v_prior numeric; v_ratio numeric;
  v_cgst numeric; v_sgst numeric; v_igst numeric; v_total numeric; v_number text; v_id uuid; v_lines jsonb; v_all numeric;
begin
  if not can_manage_invoices() then
    raise exception 'You do not have permission to issue credit notes.' using errcode = '42501';
  end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Say why the credit note is being issued.'; end if;
  select * into v from invoices where id = p_invoice_id and deleted_at is null for update;
  if not found then raise exception 'That invoice no longer exists.'; end if;
  if v.status not in ('raised', 'sent', 'partially_paid', 'paid') then
    raise exception 'A credit note needs an approved invoice.';
  end if;
  v_taxable := round(coalesce(p_taxable, 0), 2);
  select coalesce(sum(taxable_amount), 0) into v_prior from credit_notes where invoice_id = v.id;
  if v_taxable <= 0 or v_taxable > v.taxable_amount - v_prior then
    raise exception 'The credit amount (before GST) must be between 1 and %.', v.taxable_amount - v_prior;
  end if;

  v_ratio := v_taxable / v.taxable_amount;
  v_cgst := round(v.cgst_amount * v_ratio, 2);
  v_sgst := round(v.sgst_amount * v_ratio, 2);
  v_igst := round(v.igst_amount * v_ratio, 2);
  v_total := v_taxable + v_cgst + v_sgst + v_igst;
  v_number := next_business_number(v.company_id, 'credit_note');

  insert into credit_notes (company_id, credit_note_number, invoice_id, lender_id, note_date,
    taxable_amount, cgst_amount, sgst_amount, igst_amount, total_amount, reason, created_by)
  values (v.company_id, v_number, v.id, v.lender_id, p_date, v_taxable, v_cgst, v_sgst, v_igst, v_total, trim(p_reason), auth_user_id())
  returning id into v_id;

  v_lines := jsonb_build_array(
    jsonb_build_object('account', '4000', 'type', 'debit', 'amount', v_taxable, 'lender_id', v.lender_id),
    jsonb_build_object('account', '1100', 'type', 'credit', 'amount', v_total, 'lender_id', v.lender_id));
  if v_total > v_taxable then
    v_lines := v_lines || jsonb_build_array(jsonb_build_object('account', '2200', 'type', 'debit',
      'amount', v_total - v_taxable, 'lender_id', v.lender_id));
  end if;
  perform post_journal_entry(format('Credit note %s against %s', v_number, v.invoice_number), v_lines, 'credit_note', v_id, p_date);

  select coalesce(sum(total_amount), 0) into v_all from credit_notes where invoice_id = v.id;
  if v.received_amount + v_all >= v.total_amount then
    update invoices set status = 'paid', updated_by = auth_user_id() where id = v.id;
  end if;
  return v_number;
end $$;

/** Cancel a draft, or an approved invoice that has had no money against it. */
create or replace function public.cancel_invoice(p_invoice_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = pg_catalog, public as $$
declare v invoices%rowtype; v_lines jsonb;
begin
  if not can_manage_invoices() then
    raise exception 'You do not have permission to cancel invoices.' using errcode = '42501';
  end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Say why the invoice is being cancelled.'; end if;
  select * into v from invoices where id = p_invoice_id and deleted_at is null for update;
  if not found then raise exception 'That invoice no longer exists.'; end if;
  if v.status = 'cancelled' then raise exception 'This invoice is already cancelled.'; end if;
  if v.received_amount > 0 or exists (select 1 from credit_notes where invoice_id = v.id) then
    raise exception 'Money or a credit note is recorded against this invoice. Issue a credit note instead.';
  end if;

  if v.status <> 'draft' then
    v_lines := jsonb_build_array(
      jsonb_build_object('account', '4000', 'type', 'debit', 'amount', v.taxable_amount, 'lender_id', v.lender_id),
      jsonb_build_object('account', '1100', 'type', 'credit', 'amount', v.total_amount, 'lender_id', v.lender_id));
    if v.total_amount > v.taxable_amount then
      v_lines := v_lines || jsonb_build_array(jsonb_build_object('account', '2200', 'type', 'debit',
        'amount', v.total_amount - v.taxable_amount, 'lender_id', v.lender_id));
    end if;
    perform post_journal_entry('Cancelled invoice ' || v.invoice_number, v_lines, 'invoice_cancel', v.id, current_date);
  end if;

  update invoices
     set status = 'cancelled', updated_by = auth_user_id(),
         notes = concat_ws(E'\n', notes, 'Cancelled: ' || trim(p_reason))
   where id = v.id;
end $$;

-- ── 4. Close database functions to people who are not signed in ─────────────
-- Postgres lets anyone call a new function by default. Several SECURITY DEFINER
-- functions (including the ledger posting one) did not check who was calling,
-- so a request with only the public site key could write to them. Only the two
-- functions the sign-in screen needs, and the helpers used by row security, stay
-- open to signed-out visitors.
do $$
declare f record; had_auth boolean;
begin
  for f in
    select p.oid, p.proname, p.oid::regprocedure::text as sig
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prokind = 'f' and p.prosecdef
       and p.prorettype <> 'trigger'::regtype
       and p.proname not in ('check_rate_limit', 'log_login_attempt')
       and p.proname !~ '^(auth_|can_|has_permission|is_super_admin|hr_can_|hr_is_|onb_can_)'
  loop
    had_auth := has_function_privilege('authenticated', f.oid, 'execute');
    execute format('revoke execute on function %s from public, anon', f.sig);
    if had_auth then
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

-- These are only ever called by other database functions.
revoke execute on function public.post_journal_entry(text, jsonb, text, uuid, date) from authenticated;
do $$
declare f record;
begin
  for f in select oid::regprocedure::text as sig from pg_proc
            where proname = 'record_commission_earning' and pronamespace = 'public'::regnamespace loop
    execute format('revoke execute on function %s from authenticated', f.sig);
  end loop;
end $$;

-- can_manage_invoices() matches the pattern above that stays open; close it too.
revoke execute on function public.can_manage_invoices() from public, anon;
grant execute on function public.can_manage_invoices() to authenticated, service_role;

notify pgrst, 'reload schema';
