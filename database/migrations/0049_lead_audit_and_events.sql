-- ═══════════════════════════════════════════════════════════════════════════
-- 0049 — LEAD AUDIT TRAIL AND EVENT EMISSION
-- ═══════════════════════════════════════════════════════════════════════════
-- `data/leads.ts` has said this since before this sprint touched the file:
--
--   "inserting a lead fires the audit and event triggers, `emit_event`
--    writes to the `domain_events` outbox, and the `event-worker` Edge
--    Function delivers notifications."
--
-- Verified live: `leads` had no audit trigger at all (`applications` does —
-- `trg_applications_audit`), and `domain_events` held zero rows with
-- entity_type='lead' despite `lead.created`, `lead.assigned` and five other
-- lead event types already being registered in `event_types`. The comment
-- described the intended architecture; this migration is the part of it that
-- was never built.
--
-- ── Scope discipline ─────────────────────────────────────────────────────────
-- This is not new business logic. `audit_record_change()` is the same
-- generic, table-agnostic function `applications` already uses — attaching it
-- here is one CREATE TRIGGER statement, not new code. The event trigger below
-- calls the existing `emit_event()` directly with the event code the schema
-- already declared as valid; it does not touch `record_status_change()` or
-- the workflow engine, and it does not change what "created" or "updated"
-- means for a lead.
-- ═══════════════════════════════════════════════════════════════════════════

\set ON_ERROR_STOP on
begin;

-- ── Audit trail ─────────────────────────────────────────────────────────────
drop trigger if exists trg_leads_audit on leads;
create trigger trg_leads_audit
  after insert or update or delete on leads
  for each row execute function audit_record_change();

-- ── Domain event on creation ─────────────────────────────────────────────────
create or replace function leads_after_insert()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform emit_event(
    'lead.created',
    'lead',
    new.id,
    jsonb_build_object(
      'lead_number', new.lead_number,
      'first_name', new.first_name,
      'last_name', new.last_name,
      'status', new.status,
      'priority', new.priority,
      'assigned_to_id', new.assigned_to_id,
      'lead_source_id', new.lead_source_id
    )
  );
  return new;
end;
$$;

comment on function leads_after_insert is
  'Emits lead.created via the event bus so notification_rules and any '
  'downstream subscription react to a new lead. See 0049.';

drop trigger if exists trg_leads_after_insert on leads;
create trigger trg_leads_after_insert
  after insert on leads
  for each row execute function leads_after_insert();

commit;
