-- ═══════════════════════════════════════════════════════════════════════════
-- 0055 — LEAD ASSIGNMENT: CLOSE THE leads.assign ENFORCEMENT GAP
-- ═══════════════════════════════════════════════════════════════════════════
-- The permission catalog already defines `leads.assign` as distinct from
-- `leads.edit`, and deliberately withholds it from individual-contributor
-- roles: rm, srm, sales_executive and telecaller all hold `leads.edit` but
-- NOT `leads.assign` (0022 seed, verified live). Every role from team_leader
-- upward holds both. That split is real business intent, not an oversight —
-- but nothing in the database currently enforces it for leads specifically:
--
--   1. `leads_update` (0021) checks only `has_permission('leads','edit')`.
--      It does not distinguish which columns changed, so any caller with
--      `leads.edit` could already PATCH `assigned_to_id` directly and
--      reassign a lead without ever holding `leads.assign`.
--   2. `assign_entity()` (0028), the generic multi-entity assignment engine,
--      performs no `has_permission()` check of any kind — grep of its whole
--      defining file confirms zero calls to has_permission — so calling it
--      via RPC bypasses the permission catalog entirely, for anyone
--      authenticated.
--   3. `assign_entity()` also never updates `leads.assigned_to_id` /
--      `org_unit_id`. It only writes to the generic `assignments` table.
--      `can_access_case()` — the predicate every leads RLS policy is built
--      on — reads `leads.assigned_to_id` / `leads.org_unit_id` directly, not
--      `assignments`. So even a permission-checked call to `assign_entity()`
--      would not actually change who can see or act on the lead: the two
--      halves of "assignment" (the history engine and the row that RLS
--      reads) were never wired together for this entity type.
--
-- Fix, using only primitives that already exist elsewhere in this schema:
--
--   - `reassign_lead()`: a dedicated, `leads`-specific function (not a change
--     to the shared `assign_entity()` engine, which Tasks and Applications
--     already depend on — touching it risks exactly the cross-module
--     regression this sprint is required to avoid). It checks
--     `has_permission('leads','assign')` and `can_access_case()` — the same
--     two checks `leads_update` already performs for edits — closes the open
--     `lead_assignments` history row and opens a new one (the lead-specific
--     history table from 0007, already correctly RLS-gated on
--     `leads.assign`; it was simply never written to), updates
--     `leads.assigned_to_id` / `org_unit_id` / `assigned_at` so RLS
--     immediately reflects the new owner, and emits `lead.assigned` or
--     `lead.reassigned` (both already registered in `event_types` with zero
--     rows ever emitted against them) via the existing `emit_event()`.
--     `trg_leads_audit` (0049) already fires on any `leads` UPDATE, so the
--     before/after values are captured without any new audit code.
--
--   - A `BEFORE UPDATE` trigger on `leads` that rejects any direct change to
--     `assigned_to_id` or `org_unit_id` unless the caller holds
--     `leads.assign`. This closes bypass #1. It does not conflict with
--     `reassign_lead()`: `has_permission()` reads the real caller's JWT
--     (`auth.uid()`), which is unaffected by SECURITY DEFINER's role switch,
--     so a caller who has already passed the check inside `reassign_lead()`
--     passes the identical check in the trigger it then fires — no bypass
--     flag or special-cased exemption needed.
-- ═══════════════════════════════════════════════════════════════════════════

\set ON_ERROR_STOP on
begin;

-- ── Guard: block direct assigned_to_id / org_unit_id writes without leads.assign ──
create or replace function enforce_lead_assignment_permission()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if (new.assigned_to_id is distinct from old.assigned_to_id
      or new.org_unit_id is distinct from old.org_unit_id)
     and not (select has_permission('leads', 'assign'))
     and not (select is_super_admin())
  then
    raise exception 'Reassigning a lead requires the leads.assign permission'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

comment on function enforce_lead_assignment_permission is
  'Closes the leads.edit-only bypass on leads_update: a plain field edit '
  'must not be able to change ownership. See 0055.';

drop trigger if exists trg_leads_enforce_assignment on leads;
create trigger trg_leads_enforce_assignment
  before update on leads
  for each row execute function enforce_lead_assignment_permission();

-- ── The one real path for reassignment ────────────────────────────────────
create or replace function reassign_lead(
  p_lead_id      uuid,
  p_assignee_id  uuid,
  p_reason       text default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_lead   leads%rowtype;
  v_new_ou uuid;
  v_prev   uuid;
  v_now    timestamptz := now();
  v_hist   uuid;
begin
  select * into v_lead from leads where id = p_lead_id and deleted_at is null
  for update;

  if not found then
    raise exception 'Lead not found: %', p_lead_id using errcode = 'P0002';
  end if;

  -- Same two checks leads_update already applies to a plain edit: the caller
  -- must hold the permission AND be able to reach the lead as it exists now.
  if not (select has_permission('leads', 'assign')) and not (select is_super_admin()) then
    raise exception 'Missing leads.assign permission' using errcode = '42501';
  end if;
  if not (select can_access_case(v_lead.assigned_to_id, v_lead.org_unit_id,
                                  v_lead.partner_id, v_lead.customer_id)) then
    raise exception 'Lead is out of your scope' using errcode = '42501';
  end if;

  select e.org_unit_id into v_new_ou
  from employees e
  where e.id = p_assignee_id and e.deleted_at is null
    and e.status not in ('exited','terminated','absconded');
  if v_new_ou is null then
    raise exception 'Assignee is not an active employee: %', p_assignee_id
      using errcode = '22023';
  end if;

  -- Re-saving the same assignee is a no-op, not an error — forms re-submit.
  if v_lead.assigned_to_id is not distinct from p_assignee_id then
    return v_lead.id;
  end if;

  v_prev := v_lead.assigned_to_id;

  update lead_assignments
     set released_at = v_now
   where lead_id = p_lead_id and released_at is null;

  insert into lead_assignments (
    lead_id, assigned_to_id, assigned_from_id, assigned_by_id,
    assignment_type, reason, assigned_at
  ) values (
    p_lead_id, p_assignee_id, v_prev, auth_user_id(),
    case when v_prev is null then 'manual' else 'reassignment' end,
    p_reason, v_now
  )
  returning id into v_hist;

  update leads
     set assigned_to_id = p_assignee_id,
         org_unit_id    = v_new_ou,
         assigned_at    = v_now
   where id = p_lead_id;

  perform emit_event(
    case when v_prev is null then 'lead.assigned' else 'lead.reassigned' end,
    'lead', p_lead_id,
    jsonb_build_object(
      'assignment_id', v_hist,
      'assigned_to_id', p_assignee_id,
      'previous_assigned_to_id', v_prev,
      'reason', p_reason),
    case when v_prev is null then null
         else jsonb_build_object('assigned_to_id', v_prev) end
  );

  return v_lead.id;
end;
$$;

comment on function reassign_lead is
  'The only sanctioned path for changing leads.assigned_to_id. Enforces '
  'leads.assign + can_access_case, records lead_assignments history, syncs '
  'the denormalised leads.assigned_to_id/org_unit_id that RLS actually '
  'reads, and emits lead.assigned/lead.reassigned. See 0055.';

grant execute on function reassign_lead(uuid, uuid, text) to authenticated;

commit;
