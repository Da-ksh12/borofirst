-- ═══════════════════════════════════════════════════════════════════════════
-- 0064 — REPLACE THE STALE application_stage_changed() TRIGGER
-- ═══════════════════════════════════════════════════════════════════════════
-- Found live while validating 0063: production was still running an older,
-- broken, single-trigger version of the stage-derivation logic —
-- application_stage_changed(), wired as one BEFORE INSERT OR UPDATE OF stage
-- trigger that ALSO tries to write application_stage_history from inside
-- itself. That fails on every INSERT with a foreign-key violation (the new
-- application row does not exist in the table yet inside a BEFORE trigger,
-- so application_stage_history can't reference its id) — a bug invisible
-- until now purely because nothing had ever inserted into `applications`
-- before 0063.
--
-- 0019 (as this repo currently has it) already carries the fix: the same
-- logic split into a BEFORE trigger that only derives status_group/
-- milestones on NEW (application_stage_derive), and an AFTER trigger that
-- does the actual history write once the row is real
-- (application_stage_history_write). That split was never re-applied to
-- production after 0019 was refactored locally. This migration brings
-- production's trigger wiring in line with what a fresh `apply.ps1` run
-- already produces — no behavioural change from what 0019 documents as
-- correct, just catching production up to it.
-- ═══════════════════════════════════════════════════════════════════════════

\set ON_ERROR_STOP on
begin;

create or replace function application_stage_derive()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if tg_op = 'UPDATE' and new.stage is not distinct from old.stage then
    return new;
  end if;

  new.status_group := case new.stage
    when 'draft' then 'lead'
    when 'customer_registered' then 'lead'
    when 'documents_pending' then 'processing'
    when 'documents_received' then 'processing'
    when 'credit_review' then 'processing'
    when 'credit_approved' then 'processing'
    when 'operations_review' then 'processing'
    when 'legal_review' then 'processing'
    when 'technical_review' then 'processing'
    when 'login_ready' then 'processing'
    when 'logged_in' then 'lender'
    when 'query_raised' then 'lender'
    when 'query_resolved' then 'lender'
    when 'under_lender_credit' then 'lender'
    when 'sanctioned' then 'lender'
    when 'sanction_accepted' then 'disbursement'
    when 'documentation_pending' then 'disbursement'
    when 'documentation_complete' then 'disbursement'
    when 'disbursement_initiated' then 'disbursement'
    when 'partially_disbursed' then 'disbursement'
    when 'fully_disbursed' then 'disbursement'
    when 'commission_processed' then 'closure'
    when 'customer_handover' then 'closure'
    when 'closed' then 'closure'
    else 'terminated'
  end;

  if new.stage = 'credit_approved'  and new.credit_approved_at is null then
    new.credit_approved_at := now();
  end if;
  if new.stage = 'logged_in'        and new.logged_in_at is null then
    new.logged_in_at := now();
  end if;
  if new.stage = 'sanctioned'       and new.sanctioned_at is null then
    new.sanctioned_at := now();
  end if;
  if new.stage = 'fully_disbursed'  and new.fully_disbursed_at is null then
    new.fully_disbursed_at := now();
  end if;
  if new.stage = 'rejected'         and new.rejected_at is null then
    new.rejected_at := now();
  end if;
  if new.stage = 'closed'           and new.closed_at is null then
    new.closed_at := now();
  end if;

  return new;
end;
$$;

create or replace function application_stage_history_write()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_actor uuid := nullif(current_setting('app.current_user_id', true), '')::uuid;
  v_last  timestamptz;
begin
  if tg_op = 'UPDATE' and new.stage is not distinct from old.stage then
    return null;
  end if;

  select max(entered_at) into v_last
  from application_stage_history where application_id = new.id;

  insert into application_stage_history (
    application_id, from_stage, to_stage,
    from_department_id, to_department_id,
    changed_by, entered_at, duration_seconds
  ) values (
    new.id,
    case when tg_op = 'UPDATE' then old.stage else null end,
    new.stage,
    case when tg_op = 'UPDATE' then old.current_department_id else null end,
    new.current_department_id,
    coalesce(v_actor, new.updated_by, new.created_by),
    now(),
    case when v_last is not null
         then greatest(0, extract(epoch from (now() - v_last))::integer)
         else null end
  );

  return null;
end;
$$;

drop trigger if exists trg_applications_stage on applications;
drop function if exists application_stage_changed();

drop trigger if exists trg_applications_stage_derive on applications;
create trigger trg_applications_stage_derive
  before insert or update of stage on applications
  for each row execute function application_stage_derive();

drop trigger if exists trg_applications_stage_history on applications;
create trigger trg_applications_stage_history
  after insert or update of stage on applications
  for each row execute function application_stage_history_write();

commit;
