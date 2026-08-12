-- ═══════════════════════════════════════════════════════════════════════════
-- 0048 — LEAD CREATION DEFAULTS  (Functional Stabilization diagnostic)
-- ═══════════════════════════════════════════════════════════════════════════
-- `src/data/leads.ts` has carried this comment since it was written:
--
--   "`lead_number` is allocated by a database default/trigger, not by the
--    client — two browsers submitting at once must not mint the same
--    reference."
--
-- No such trigger existed. `lead_number`, `company_id` and `lead_source_id`
-- are all NOT NULL with no default, and nothing on the database side ever
-- filled them in. Every lead insert — staff-created or customer
-- self-onboarding — was doomed before RLS or the UI even entered the
-- picture. This migration builds the thing the comment already assumed was
-- there.
--
-- ── Why this also fixes a second, separate failure ──────────────────────────
-- `leads_read`'s RLS policy is `can_access_case(assigned_to_id, org_unit_id,
-- partner_id, customer_id)` — true only if the row is visibly owned by
-- someone. A freshly inserted lead with all four columns NULL satisfies
-- nobody's ownership, including its own creator's. Since `.insert().select()`
-- performs an implicit RETURNING, and RETURNING re-checks the SELECT policy,
-- an otherwise-permitted insert (has_permission('leads','create') = true)
-- still fails with "new row violates row-level security policy" — the exact
-- same error text as an INSERT check failure, which is what made this so hard
-- to diagnose the first time: two different Postgres RLS failure modes share
-- one error message. Reproduced and confirmed live before writing this fix.
--
-- Defaulting the row to be owned by whoever created it (employee → self;
-- customer → self; partner → self) is not a new business rule — it is the
-- ordinary "I logged this lead myself" case. Nothing here reroutes,
-- reassigns, or auto-allocates; the Auto Allocation Engine described in the
-- client's Lead Assignment Workflow section remains unbuilt, out of scope
-- for a diagnostic sprint, and is not being simulated or faked here.
-- ═══════════════════════════════════════════════════════════════════════════

\set ON_ERROR_STOP on
begin;

-- ── Numbering ───────────────────────────────────────────────────────────────
-- A real sequence, not the `lpad((count(*)+1)::text, …)` pattern already
-- used elsewhere in this schema (0044) — that pattern is a known, documented
-- race (two concurrent inserts can both compute the same count before either
-- commits). Replicating a known-bad pattern into new code would be the wrong
-- lesson to take from the existing one; a sequence is the correct fix, not a
-- scope expansion.
create sequence if not exists lead_number_seq;

create or replace function generate_lead_number()
returns text
language sql
as $$
  select 'LEAD-' || to_char(now(), 'YYYY') || '-' ||
         lpad(nextval('lead_number_seq')::text, 6, '0');
$$;

comment on function generate_lead_number is
  'LEAD-{year}-{6-digit sequence}. Backs leads.lead_number; see 0048.';

-- ── Defaults ────────────────────────────────────────────────────────────────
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
begin
  if new.lead_number is null or btrim(new.lead_number) = '' then
    new.lead_number := generate_lead_number();
  end if;

  -- Resolved from the caller's own record, never invented and never taken
  -- from client input — company_id is not a field the browser gets to assert.
  if new.company_id is null then
    if v_employee_id is not null then
      select company_id into new.company_id from employees where id = v_employee_id;
    elsif v_customer_id is not null then
      select company_id into new.company_id from customers where id = v_customer_id;
    elsif v_partner_id is not null then
      select company_id into new.company_id from partners where id = v_partner_id;
    end if;
  end if;

  -- Staff member logging a lead they sourced themselves: owns it until
  -- reassigned. Does nothing if the caller already set an explicit assignee.
  if new.assigned_to_id is null and new.org_unit_id is null and v_employee_id is not null then
    new.assigned_to_id := v_employee_id;
    new.assigned_at := now();
    select org_unit_id into new.org_unit_id from employees where id = v_employee_id;
  end if;

  -- Customer submitting their own enquiry: the lead is theirs.
  if new.customer_id is null and v_customer_id is not null then
    new.customer_id := v_customer_id;
  end if;

  -- Partner submitting on a customer's behalf via the partner channel.
  if new.partner_id is null and v_partner_id is not null then
    new.partner_id := v_partner_id;
  end if;

  -- The self-onboarding wizard collects no source field — it IS the source.
  -- Staff and partner submissions still require an explicit, meaningful pick
  -- (a telecaller's outbound call is not the same source as a walk-in, and
  -- the document distinguishes them); only the customer's own unattended
  -- self-service path gets this default, and only when nothing else applies.
  if new.lead_source_id is null and v_customer_id is not null
     and v_employee_id is null and v_partner_id is null then
    select id into v_source_website from lead_sources where code = 'WEBSITE';
    new.lead_source_id := v_source_website;
  end if;

  return new;
end;
$$;

comment on function leads_before_insert is
  'Fills lead_number, company_id, and self-ownership defaults so a fresh row '
  'satisfies both leads_insert and leads_read RLS. See 0048.';

drop trigger if exists trg_leads_before_insert on leads;
create trigger trg_leads_before_insert
  before insert on leads
  for each row execute function leads_before_insert();

commit;
