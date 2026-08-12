-- ═══════════════════════════════════════════════════════════════════════════
-- 0053 — SET documents.uploaded_by ON INSERT
-- ═══════════════════════════════════════════════════════════════════════════
-- `useUploadDocument()` never sets `uploaded_by`, and nothing else did either
-- — confirmed live: a real insert through the fixed path (0051, 0052)
-- returned `"uploaded_by": null`. Found only because `useDocsSubmittedToday()`
-- (this Stabilization Sprint, wiring EmployeeDashboard's "Docs Submitted"
-- tile to a real count) filters on this exact column — a tile that would
-- have shown an honest-looking "0" forever, for a reason having nothing to do
-- with whether anyone had actually uploaded anything.
--
-- `auth_user_id()` resolves to `public.users.id` (documents.uploaded_by's
-- actual foreign key target, confirmed via a live PostgREST embed test — not
-- `auth.uid()`, which is the auth.users identity, a different id entirely).
-- ═══════════════════════════════════════════════════════════════════════════

\set ON_ERROR_STOP on
begin;

create or replace function documents_before_insert()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_employee_id uuid := auth_employee_id();
  v_customer_id uuid := auth_customer_id();
  v_partner_id  uuid := auth_partner_id();
begin
  if new.company_id is null then
    if v_employee_id is not null then
      select company_id into new.company_id from employees where id = v_employee_id;
    elsif v_customer_id is not null then
      select company_id into new.company_id from customers where id = v_customer_id;
    elsif v_partner_id is not null then
      select company_id into new.company_id from partners where id = v_partner_id;
    end if;
  end if;

  if new.customer_id is null and new.partner_id is null and new.employee_id is null then
    if v_employee_id is not null then
      new.employee_id := v_employee_id;
    elsif v_customer_id is not null then
      new.customer_id := v_customer_id;
    elsif v_partner_id is not null then
      new.partner_id := v_partner_id;
    end if;
  end if;

  if new.uploaded_by is null then
    new.uploaded_by := auth_user_id();
  end if;

  return new;
end;
$$;

commit;
