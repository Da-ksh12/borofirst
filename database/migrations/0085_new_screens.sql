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
