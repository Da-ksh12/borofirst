-- ═══════════════════════════════════════════════════════════════════════════
-- 0065 — RESTORE THE workflow_instances → applications SYNC TRIGGERS
-- ═══════════════════════════════════════════════════════════════════════════
-- Found live immediately after 0064: production has auto_assign_on_stage_
-- entry() and its trigger (0036) wired correctly, but is missing the TWO
-- triggers that are supposed to feed it — sync_application_on_workflow_start
-- (fires when start_workflow() creates the instance) and
-- sync_application_from_workflow (fires on every later stage advance).
-- Neither function nor trigger existed in production at all, even though
-- both are defined in this repo's 0036. Same class of drift as 0064: a
-- migration file that was expanded locally after its original run against
-- production, never re-applied.
--
-- Impact, confirmed live: calling start_workflow() from
-- convert_lead_to_application() (0063) created a real workflow_instances
-- row, but the application it belonged to was never moved off its
-- placeholder stage/department, and never got routed onto a department
-- queue — the file was created but silently stuck. This restores the exact
-- logic 0036 already specifies.
-- ═══════════════════════════════════════════════════════════════════════════

\set ON_ERROR_STOP on
begin;

create or replace function sync_application_from_workflow()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_stage workflow_stages%rowtype;
begin
  if new.entity_type <> 'application' then
    return null;
  end if;
  if new.current_stage_id is not distinct from old.current_stage_id then
    return null;
  end if;

  select * into v_stage from workflow_stages where id = new.current_stage_id;
  if not found or v_stage.application_stage is null then
    return null;
  end if;

  update applications
     set stage = v_stage.application_stage,
         current_department_id = v_stage.department_id
   where id = new.entity_id
     and stage is distinct from v_stage.application_stage;

  return null;
end;
$$;

drop trigger if exists trg_workflow_sync_application on workflow_instances;
create trigger trg_workflow_sync_application
  after update of current_stage_id on workflow_instances
  for each row execute function sync_application_from_workflow();

create or replace function sync_application_on_workflow_start()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare v_stage workflow_stages%rowtype;
begin
  if new.entity_type <> 'application' or new.current_stage_id is null then
    return null;
  end if;

  select * into v_stage from workflow_stages where id = new.current_stage_id;
  if not found or v_stage.application_stage is null then return null; end if;

  update applications
     set stage = v_stage.application_stage,
         current_department_id = v_stage.department_id
   where id = new.entity_id
     and stage is distinct from v_stage.application_stage;

  return null;
end;
$$;

drop trigger if exists trg_workflow_start_sync_application on workflow_instances;
create trigger trg_workflow_start_sync_application
  after insert on workflow_instances
  for each row execute function sync_application_on_workflow_start();

commit;
