-- ═══════════════════════════════════════════════════════════════════════════
-- 0077 — LEADS: EXPLICIT BRANCH/ASSIGNEE AT CREATION
-- ═══════════════════════════════════════════════════════════════════════════
-- Until now `leads.org_unit_id` could only ever come from
-- `leads_before_insert()` (0048) defaulting it to the CALLER's own branch —
-- the client-side `NewLead` type deliberately omitted the field so the UI
-- could never even try to assert a different one. That was a client-side
-- discipline, not a server-side boundary: `leads_insert` RLS (0021) never
-- actually checked org_unit_id, so nothing stopped a direct request from
-- claiming an arbitrary branch.
--
-- A manager/admin creating a lead ON BEHALF OF a specific branch (or
-- assigning it to a specific employee at creation, rather than via a
-- separate reassign step) is a real, requested workflow. Rather than
-- opening a raw "pick any org_unit_id" hole, this mirrors the existing,
-- already-correct `reassign_lead()` (0055) philosophy: the branch is
-- DERIVED from who owns the lead, not asserted independently of them.
--
--   • Caller sends neither  → unchanged: defaults to the caller's own
--     branch/self-assignment (0048's original behaviour, untouched).
--   • Caller sends assigned_to_id only → org_unit_id is derived from that
--     employee's own branch, exactly like reassign_lead.
--   • Caller sends org_unit_id only (no assignee yet — a branch queue)  →
--     permitted ONLY if that branch is within the caller's own org-unit
--     scope, or the caller is super_admin. Anyone else gets a clear error
--     instead of a silent RLS "row violates policy".
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function leads_before_insert()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_employee_id uuid := auth_employee_id();
  v_customer_id uuid := auth_customer_id();
  v_partner_id  uuid := auth_partner_id();
  v_source_website uuid;
  v_assignee_ou uuid;
begin
  if new.lead_number is null or btrim(new.lead_number) = '' then
    new.lead_number := generate_lead_number();
  end if;

  if new.company_id is null then
    if v_employee_id is not null then
      select company_id into new.company_id from employees where id = v_employee_id;
    elsif v_customer_id is not null then
      select company_id into new.company_id from customers where id = v_customer_id;
    elsif v_partner_id is not null then
      select company_id into new.company_id from partners where id = v_partner_id;
    end if;
  end if;

  -- An explicit assignee at creation time: the branch follows them, exactly
  -- like reassign_lead() — a lead can never end up "assigned to Ravi at
  -- Indore" but filed under Bhopal.
  if new.assigned_to_id is not null then
    select org_unit_id into v_assignee_ou
    from employees where id = new.assigned_to_id and deleted_at is null;
    if v_assignee_ou is null then
      perform raise_business_error('INVALID_ASSIGNMENT','Assignee is not an active employee');
    end if;
    new.org_unit_id := v_assignee_ou;

  -- An explicit branch with no assignee yet (an unassigned branch queue):
  -- only within the caller's own org-unit scope, or super_admin.
  elsif new.org_unit_id is not null then
    if not (
      new.org_unit_id in (select unnest(auth_org_unit_scope()))
      or (select is_super_admin())
    ) then
      perform raise_business_error('PERMISSION_DENIED',
        'You can only create leads for branches within your own scope');
    end if;

  -- Neither given: the original 0048 default — staff member logging a lead
  -- they sourced themselves owns it until reassigned.
  elsif v_employee_id is not null then
    new.assigned_to_id := v_employee_id;
    new.assigned_at := now();
    select org_unit_id into new.org_unit_id from employees where id = v_employee_id;
  end if;

  if new.assigned_to_id is not null and new.assigned_at is null then
    new.assigned_at := now();
  end if;

  if new.customer_id is null and v_customer_id is not null then
    new.customer_id := v_customer_id;
  end if;

  if new.partner_id is null and v_partner_id is not null then
    new.partner_id := v_partner_id;
  end if;

  if new.lead_source_id is null and v_customer_id is not null
     and v_employee_id is null and v_partner_id is null then
    select id into v_source_website from lead_sources where code = 'WEBSITE';
    new.lead_source_id := v_source_website;
  end if;

  return new;
end;
$$;

comment on function leads_before_insert is
  'Fills lead_number, company_id, and ownership (assignee + branch) so a '
  'fresh row satisfies both leads_insert and leads_read RLS. An explicit '
  'assignee derives the branch from them; an explicit branch alone is '
  'checked against the caller''s own org-unit scope. See 0048, 0077.';

-- Defense in depth: the trigger above is the primary, friendly-error gate
-- (it runs first and raises a clear message), but the INSERT policy itself
-- is strengthened too rather than relying solely on trigger discipline.
drop policy if exists leads_insert on public.leads;
create policy leads_insert on public.leads
  for insert to authenticated
  with check (
    (select has_permission('leads','create'))
    and (
      org_unit_id is null
      or org_unit_id in (select unnest(auth_org_unit_scope()))
      or (select is_super_admin())
    )
  );
